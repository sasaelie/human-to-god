import type { Cooperation, WolfSighting } from '../types/cooperation'
import type { Animal, Human, Knowledge, Position, World, WorldEventSink } from '../types/simulation'
import type { AgentBrain, CollectiveDecision, SocialExperience } from './brain/AgentBrain'
import { logHuman, remember } from './brain/cognitiveMemory'
import type { WildlifeBite } from './systems/wildlifeSystem'
import { animalNames } from './family'
import { aboardCanoe } from './illumination/canoes'
import { isImmersedGround } from './groundSurface'
import { traversableFraction } from './terrainMovement'
import { canSeeAcrossRelief } from './sight'
import { SIGHT_RADIUS } from './systems/perceptionIndex'
import { positionAt, type BodyPath } from './bodyMotion'

import { CALL_RANGE, DISPLAY_RANGE, RALLY_SECONDS, SIGHTING_SECONDS, WARNING_SECONDS, recent, alreadyAlerted } from './brain/collectiveChoice'
export { SIGHTING_SECONDS, WARNING_SECONDS } from './brain/collectiveChoice'

const witnessRange = 7
const displayEffort = 2
const unknown = { value: 0, confidence: 0 }
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)

function inView(world: World, observer: Position, target: Position, range: number): boolean {
  return distance(observer, target) <= range && canSeeAcrossRelief(world, observer, target)
}

function canDisplayFrom(world: World, participant: Human, predator: Animal): boolean {
  return (predator.health ?? 100) > 0 && participant.health > 0 && participant.activity !== 'sleeping' && !aboardCanoe(world, participant.id) &&
    inView(world, participant, predator, DISPLAY_RANGE) &&
    traversableFraction(world, participant, predator, (_, cell) => !isImmersedGround(world, cell)) === 1
}

export function activeDisplaySupport(world: World, person: Human): { predatorId: string; leaderId: string } | undefined {
  const support = person.cooperation?.rally
  if (!support?.leaderId || !recent(support.at, world.elapsedSeconds, RALLY_SECONDS)) return
  const wolf = world.animals.find(animal => animal.id === support.predatorId && animal.kind === 'predator')
  if (!wolf || !canDisplayFrom(world, person, wolf)) return
  const leader = world.humans.find(candidate => candidate.id === support.leaderId)
  if (!leader || !canDisplayFrom(world, leader, wolf) || !inView(world, person, leader, CALL_RANGE)) return
  const offer = leader.cooperation?.rally
  if (offer?.predatorId !== wolf.id || offer.leaderId || !recent(offer.at, world.elapsedSeconds, RALLY_SECONDS)) return
  return { predatorId: wolf.id, leaderId: leader.id }
}

export function collectivePerception(human: Human): Cooperation | undefined {
  const state = human.cooperation
  if (!state) return
  return {
    ...state, sighting: state.sighting && { ...state.sighting }, warning: state.warning && { ...state.warning },
    witnesses: state.witnesses?.slice(),
    ties: state.ties?.map(tie => ({ ...tie })), rally: state.rally && { ...state.rally },
    lastFollow: state.lastFollow && { ...state.lastFollow },
    displayKnowledge: state.displayKnowledge && { ...state.displayKnowledge },
  }
}

function adjustTrust(human: Human, peerId: string, credit: number): void {
  const state = human.cooperation ??= {}
  const ties = state.ties ??= []
  const index = ties.findIndex(tie => tie.id === peerId)
  const prior = ties[index]?.trust ?? 0
  const trust = Math.min(1, Math.max(0, prior + credit * (credit < 0 ? prior : 1 - prior)))
  if (index >= 0) ties.splice(index, 1)
  if (trust > 0) ties.push({ id: peerId, trust })
  ties.sort((a, b) => b.trust - a.trust)
  if (ties.length > 4) ties.length = 4
}

/** Only a new observation can confirm a warning. A memory predating the
 * message must not be used to increase trust in the sender. */
function corroborate(world: World, human: Human): void {
  const sight = human.cooperation?.sighting, warning = human.cooperation?.warning
  if (!sight || !warning || warning.confirmed || sight.predatorId !== warning.predatorId ||
      !recent(warning.at, sight.at, WARNING_SECONDS) ||
      distance(sight, warning) > 4) return
  warning.confirmed = true
  adjustTrust(human, warning.fromId, 0.38 * warning.strength)
  const name = world.humans.find(peer => peer.id === warning.fromId)?.name ?? warning.fromId
  logHuman(human, `A vérifié l’alerte de ${name} en constatant la morsure.`, world, sight.at)
}

function socialLearning(brain: AgentBrain, previous: Knowledge, experience: SocialExperience, weight = 1): Knowledge {
  const proposal = brain.learn({ ...previous }, experience)
  if (!proposal || !Number.isFinite(proposal.value) || !Number.isFinite(proposal.confidence)) return { ...previous }
  return {
    value: previous.value + weight * (Math.max(-1, Math.min(1, proposal.value)) - previous.value),
    confidence: previous.confidence + weight * (Math.min(1, Math.max(0, proposal.confidence)) - previous.confidence),
  }
}

/** Test sight at contact, including when a witness crosses the boundary mid-step. */
export function observeWolfBites(world: World, bites: readonly WildlifeBite[], brain: AgentBrain, emit?: WorldEventSink,
  paths?: ReadonlyMap<Human, BodyPath>): void {
  for (const bite of bites) {
    if (bite.intercepted || !Number.isFinite(bite.damage) || bite.damage <= 0) continue
    const wolf = world.animals.find(animal => animal.id === bite.predatorId && animal.species === 'wolf')
    const victim = world.humans.find(human => human.id === bite.humanId)
    if (!wolf || !victim) continue
    const at = bite.at ?? world.elapsedSeconds
    const position = bite.predatorPosition ?? { x: wolf.x, y: wolf.y }
    const spot = bite.victimPosition ?? victim
    const witnesses: { human: Human; point: Position }[] = []
    for (const observer of world.humans) {
      if (observer.health <= 0) continue
      const direct = observer === victim
      const path = paths?.get(observer)
      const point = direct ? spot : path ? positionAt(path, at - world.elapsedSeconds) : observer
      if (!direct && (observer.activity === 'sleeping' || !inView(world, point, spot, witnessRange) ||
          !inView(world, point, position, witnessRange))) continue
      const weight = direct ? 1 : 0.74 - 0.22 * distance(point, position) / witnessRange
      const sighting: WolfSighting = {
        ...position, predatorId: wolf.id, at, strength: Math.min(1, bite.damage / 25) * weight,
      }
      const state = observer.cooperation ??= {}
      state.sighting = sighting
      // Remember the victim first even when there are more than eight bystanders.
      if (direct) witnesses.unshift({ human: observer, point })
      else witnesses.push({ human: observer, point })
      const follow = state.lastFollow
      if (direct && follow && !follow.hurt && follow.predatorId === wolf.id && recent(follow.at, at, 5)) {
        follow.hurt = true
        adjustTrust(observer, follow.leaderId, -0.5 * sighting.strength)
        const leader = world.humans.find(peer => peer.id === follow.leaderId)
        logHuman(observer, `A été mordu après avoir suivi ${leader?.name ?? follow.leaderId}.`, world, at)
      }
      if (!direct) {
        const previous = observer.knowledge.predator
        observer.knowledge.predator = socialLearning(brain, previous, {
          kind: 'predator', action: 'witnessBite', position, observedDamage: bite.damage, deltaHunger: 0, deltaHealth: 0,
        }, weight)
        remember(observer, { ...position, kind: 'danger', timestamp: sighting.at, strength: sighting.strength })
        observer.nextDecisionAt = at
        logHuman(observer, `A vu un loup mordre ${victim.name}${bite.fatal ? ' mortellement' : ''}.`, world, at)
        if (!previous.confidence && observer.knowledge.predator.confidence > 0) {
          emit?.({ kind: 'discovery', from: { x: point.x, y: point.y }, humanId: observer.id })
        }
      }
      corroborate(world, observer)
    }
    for (const { human: observer, point } of witnesses) {
      const state = observer.cooperation!
      delete state.witnesses
      for (const { human: peer, point: other } of witnesses) {
        if (observer === peer || !inView(world, point, other, witnessRange)) continue
        const present = state.witnesses ??= []
        present.push(peer.id)
        if (present.length === 8) break
      }
    }
  }
}

function warn(world: World, caller: Human, targetId: string, emit?: WorldEventSink, predatorId?: string): void {
  if ((caller.cooperation?.nextCallAt ?? 0) > world.elapsedSeconds) return
  const peer = world.humans.find(human => human.id === targetId)
  if (!peer || peer === caller || peer.health <= 0 || !inView(world, caller, peer, CALL_RANGE)) return
  let sight = caller.cooperation?.sighting
  if (predatorId !== undefined) {
    if (caller.illuminatedAtAge === undefined) return
    const wolf = world.animals.find(animal => animal.id === predatorId && animal.species === 'wolf' && (animal.health ?? 100) > 0)
    if (!wolf || !inView(world, caller, wolf, SIGHT_RADIUS) || distance(wolf, peer) > SIGHT_RADIUS) return
    // A warning identifies a visible hazard. It supplies neither a witnessed bite nor an episode of injury.
    sight = { x: wolf.x, y: wolf.y, at: world.elapsedSeconds, predatorId: wolf.id, strength: 0.9 }
  } else if (!sight || caller.knowledge.predator.value >= 0 || peer.activity === 'sleeping' ||
      !recent(sight.at, world.elapsedSeconds, SIGHTING_SECONDS)) return
  if (alreadyAlerted(caller.cooperation, targetId, sight.predatorId, world.elapsedSeconds)) return
  const state = caller.cooperation ??= {}
  const recipient = peer.cooperation ??= {}
  const trust = recipient.ties?.find(tie => tie.id === caller.id)?.trust ?? 0
  const strength = sight.strength * (0.65 + 0.25 * trust)
  recipient.warning = { ...sight, at: world.elapsedSeconds, fromId: caller.id, strength }
  remember(peer, { kind: 'danger', x: sight.x, y: sight.y, timestamp: sight.at, strength, source: 'reported' })
  peer.nextDecisionAt = world.elapsedSeconds
  state.nextCallAt = world.elapsedSeconds + SIGHTING_SECONDS
  caller.activity = 'acting'
  logHuman(caller, predatorId === undefined ? `A prévenu ${peer.name} en montrant le lieu de la morsure.` : `A appelé ${peer.name} en lui signalant un loup à proximité.`, world)
  logHuman(peer, `A reçu une alerte de ${caller.name}.`)
  emit?.({ kind: 'transmission', from: { x: caller.x, y: caller.y }, to: { x: peer.x, y: peer.y }, humanId: peer.id })
}

/** Only an actual, navigable change in the wolf's position supplies positive feedback. */
function resolveDisplay(world: World, wolf: Animal, group: Human[], random: () => number): number[] {
  const before = group.map(person => distance(person, wolf))
  const proximity = 1 - before.reduce((total, range) => total + range, 0) / (group.length * DISPLAY_RANGE)
  const chance = Math.min(0.85, 0.18 + 0.13 * Math.min(4, group.length) + 0.18 * proximity)
  if (random() < chance) {
    const centre = { x: 0, y: 0 }
    for (const person of group) { centre.x += person.x / group.length; centre.y += person.y / group.length }
    const dx = wolf.x - centre.x, dy = wolf.y - centre.y
    const heading = dx || dy ? Math.atan2(dy, dx) : wolf.motion?.heading ?? 0
    const stride = 2 + 0.35 * Math.min(group.length, 4)
    const next = { x: wolf.x + Math.cos(heading) * stride, y: wolf.y + Math.sin(heading) * stride }
    const island = world.tiles[Math.floor(wolf.y) * world.width + Math.floor(wolf.x)]?.island
    if (island) {
      const fraction = traversableFraction(world, wolf, next, tile =>
        tile.island === island && !tile.freshwater && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water')
      if (stride * fraction >= 0.5) {
        wolf.x += (next.x - wolf.x) * fraction
        wolf.y += (next.y - wolf.y) * fraction
      }
    }
  }
  return group.map((person, i) => distance(person, wolf) - before[i])
}

function offerDisplay(world: World, caller: Human, predatorId: string, leaderId?: string): void {
  if (caller.energy < displayEffort || (caller.cooperation?.nextDisplayAt ?? 0) > world.elapsedSeconds) return
  const wolf = world.animals.find(animal => animal.id === predatorId && animal.kind === 'predator')
  if (!wolf || !canDisplayFrom(world, caller, wolf)) return
  const peerAvailable = world.humans.some(peer => {
    if (peer === caller || !inView(world, peer, caller, CALL_RANGE) || !canDisplayFrom(world, peer, wolf)) return false
    if (!leaderId) return true
    const offer = peer.cooperation?.rally
    return peer.id === leaderId && offer?.predatorId === predatorId && !offer.leaderId && recent(offer.at, world.elapsedSeconds, RALLY_SECONDS)
  })
  if (!peerAvailable) return
  const state = caller.cooperation ??= {}
  state.rally = leaderId ? { predatorId, at: world.elapsedSeconds, leaderId } : { predatorId, at: world.elapsedSeconds }
  state.nextDisplayAt = world.elapsedSeconds + 6
  caller.energy -= displayEffort
  caller.activity = 'acting'
  if (!leaderId) logHuman(caller, `A proposé un geste commun face au ${animalNames[wolf.species].toLocaleLowerCase('fr-FR')}.`)
}

function settleGroup(world: World, wolf: Animal, group: Human[], brain: AgentBrain, random: () => number, emit?: WorldEventSink): void {
  const leader = group[0]
  const gains = resolveDisplay(world, wolf, group, random)
  for (let i = 0; i < group.length; i++) {
    const person = group[i], own = person.cooperation ??= {}
    delete own.rally
    own.displayKnowledge = socialLearning(brain, own.displayKnowledge ?? unknown, {
      kind: 'human', action: 'jointDisplay', position: { x: person.x, y: person.y },
      deltaHealth: 0, deltaHunger: 0, deltaEnergy: -displayEffort, distanceGained: gains[i],
    })
    if (person === leader) {
      const names = group.slice(1).map(peer => peer.name).join(', ')
      logHuman(leader, gains[i] > 0.5 ? `A pris l’initiative avec ${names} et vu le ${animalNames[wolf.species].toLocaleLowerCase('fr-FR')} reculer.` :
        `A pris l’initiative avec ${names} sans gagner de distance.`, world)
    } else {
      own.lastFollow = { leaderId: leader.id, predatorId: wolf.id, at: world.elapsedSeconds }
      const credit = Math.max(-0.45, Math.min(0.42, gains[i] / 5 - 0.2))
      adjustTrust(person, leader.id, credit)
      logHuman(person, gains[i] > 0.5 ? `A suivi ${leader.name} et vu le ${animalNames[wolf.species].toLocaleLowerCase('fr-FR')} reculer.` :
        `A suivi ${leader.name} sans gagner de distance.`, world)
    }
    if (person !== group[0]) emit?.({ kind: 'transmission', from: { x: group[0].x, y: group[0].y },
      to: { x: person.x, y: person.y }, humanId: person.id })
  }
}

/** Resolve after every human has had the opportunity to volunteer in this tick. */
export function resolveJointDisplays(world: World, brain: AgentBrain, random: () => number, emit?: WorldEventSink): void {
  const willing = world.humans.filter(person => person.health > 0 && person.activity !== 'sleeping' &&
    person.cooperation?.rally && recent(person.cooperation.rally.at, world.elapsedSeconds, RALLY_SECONDS))
  if (willing.length < 2) return
  willing.sort((a, b) => (a.cooperation?.rally?.at ?? 0) - (b.cooperation?.rally?.at ?? 0))
  const settledPredators = new Set<string>()
  for (const coordinator of willing) {
    const offer = coordinator.cooperation?.rally
    if (!offer || offer.leaderId || settledPredators.has(offer.predatorId)) continue
    const wolf = world.animals.find(animal => animal.id === offer.predatorId && animal.kind === 'predator')
    if (!wolf || !canDisplayFrom(world, coordinator, wolf)) continue
    const group = [coordinator]
    for (const person of willing) {
      const proposal = person.cooperation?.rally
      if (proposal?.predatorId !== wolf.id || proposal.leaderId !== coordinator.id ||
          !inView(world, person, coordinator, CALL_RANGE) || !canDisplayFrom(world, person, wolf)) continue
      group.push(person)
    }
    if (group.length > 1) {
      settleGroup(world, wolf, group, brain, random, emit)
      settledPredators.add(wolf.id)
    }
  }
}

export function applyCollectiveDecision(world: World, human: Human, decision: CollectiveDecision, emit?: WorldEventSink): void {
  if (human.health <= 0 || !world.humans.includes(human)) return
  if (decision.type === 'warnPeer') warn(world, human, decision.targetId, emit, decision.predatorId)
  else offerDisplay(world, human, decision.targetId, decision.leaderId)
}
