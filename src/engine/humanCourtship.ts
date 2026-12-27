import type { Human, Position, World } from '../types/simulation'
import { dangerPressure, impactRecency, minimumDangerPressure } from './brain/perceivedDanger'
import { recent, SIGHTING_SECONDS, WARNING_SECONDS } from './brain/collectiveChoice'
import { frightLevel } from './apparitionExperience'
import { canEnterCave, caveAt, hasRoomForNewborn, shelteredCave } from './caves'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY } from './constants'
import { cellAt } from './disasterTerrain'
import { isImmersedGround } from './groundSurface'
import { biologicalAge } from './humanLife'
import { logHuman } from './islandJournal'
import { canSeeAcrossRelief } from './sight'
import { SIGHT_RADIUS } from './systems/perceptionIndex'
import { traversableFraction } from './terrainMovement'
import { hasReachedAge } from './time'
import { humanSex } from './humanSex'
import { archivedIndividual } from './family'
import { canEnterHut, hasHutSpaceForNewborn } from './hutStructure'
import { aboardCanoe } from './illumination/canoes'
import type { KnownRoute } from './illumination/routes'
export { humanSex } from './humanSex'

export interface MeetingOpportunity {
  targetId: string
  distance: number
  invited: boolean
  /** Both gestures are current. Proximity alone never sets this. */
  reciprocal?: true
  route?: KnownRoute
  requiresDetour?: true
}

const isAdult = (human: Human): boolean => hasReachedAge(biologicalAge(human), PHYSIOLOGY.adultAge)

function ready(human: Human, at: number): boolean {
  return isAdult(human) && human.activity !== 'sleeping' && human.reproductionCooldown === 0 &&
    human.health > PHYSIOLOGY.reproductionMinHealth && human.energy > PHYSIOLOGY.reproductionMinEnergy &&
    human.hunger < PHYSIOLOGY.reproductionMaxHunger && (human.thirst ?? HYDRATION.initialThirst) < PHYSIOLOGY.reproductionMaxThirst &&
    human.slowRemaining <= 0 && Math.abs(human.thermalLoad ?? 0) < 18 && (human.smokeLoad ?? 0) < 0.16 &&
    frightLevel(human, at) < 0.2
}

function related(world: World, a: Human, b: Human): boolean {
  if (!a.parentIds && !b.parentIds) return false
  function family(person: Human): Set<string> {
    const ids = new Set([person.id, ...(person.parentIds ?? [])])
    for (const id of person.parentIds ?? []) {
      const parent = world.humans.find(candidate => candidate.id === id) ?? archivedIndividual(world, id)
      for (const ancestor of parent?.parentIds ?? []) ids.add(ancestor)
    }
    return ids
  }
  const first = family(a)
  for (const relative of family(b)) if (first.has(relative)) return true
  return false
}

function signalled(human: Human, targetId: string, at: number): boolean {
  const signal = human.courtship
  return !!signal && signal.targetId === targetId && at >= signal.at &&
    at - signal.at <= DECISION_SECONDS + 1e-8 && human.health >= signal.healthAtChoice
}

function safeLocation(world: World, human: Human): boolean {
  const cell = cellAt(world, human)
  return !aboardCanoe(world, human.id) && !isImmersedGround(world, cell) &&
    !world.fires?.some(fire => fire.cell === cell && fire.intensity > 0 && fire.fuel > 0)
}

function landPath(world: World, observer: Human, target: Position, avoidHazards = false): boolean {
  const island = world.tiles[cellAt(world, observer)]?.island
  return !!island && traversableFraction(world, observer, target, (tile, cell) => tile.island === island &&
    tile.biome !== 'deep_water' && tile.biome !== 'shallow_water' &&
    (!avoidHazards || !isImmersedGround(world, cell) &&
      !world.fires?.some(fire => fire.cell === cell && fire.fuel > 0 && fire.intensity > 0))) === 1
}

function noticesDanger(world: World, human: Human, at: number): boolean {
  // A painful encounter or a neighbour's warning identifies a place. A species name alone conveys no danger.
  const sight = human.cooperation?.sighting, warning = human.cooperation?.warning
  for (const [cue, lifetime] of [[sight, SIGHTING_SECONDS], [warning, WARNING_SECONDS]] as const) {
    if (cue && recent(cue.at, at, lifetime) && cue.strength > 0 &&
        Math.hypot(cue.x - human.x, cue.y - human.y) <= 2 + 5 * cue.strength && landPath(world, human, cue)) return true
  }
  const known = human.knowledge.predator
  const evidence = -known.value * known.confidence
  if (evidence <= 0 && !impactRecency(human, at)) return false
  return world.animals.some(animal => {
    if (animal.kind !== 'predator' || (animal.health ?? 100) <= 0 ||
        (human.illuminatedAtAge !== undefined && animal.species === 'fox')) return false
    const distance = Math.hypot(animal.x - human.x, animal.y - human.y)
    const risk = Math.max(evidence, impactRecency(human, at, animal.id))
    return distance <= SIGHT_RADIUS && dangerPressure(risk, human.dna.caution, human.health, distance) > minimumDangerPressure &&
      canSeeAcrossRelief(world, human, animal) && landPath(world, human, animal)
  })
}

export function readyToMeet(world: World, person: Human): boolean {
  return ready(person, world.elapsedSeconds) && safeLocation(world, person) && !noticesDanger(world, person, world.elapsedSeconds)
}

function compatiblePeer(world: World, human: Human, peer: Human, distance: number): boolean {
  if (peer === human || !isAdult(peer) || peer.activity === 'sleeping' || peer.health <= 0 ||
      humanSex(human) === humanSex(peer) || distance > SIGHT_RADIUS || related(world, human, peer)) return false
  if (!safeLocation(world, peer) || !canEnterCave(world, human, peer) || !canEnterHut(world, human, peer)) return false
  const shelter = shelteredCave(world, human)
  if (distance > PHYSIOLOGY.reproductionRadius && shelter && caveAt(world, peer.x, peer.y)?.id !== shelter.id) return false
  return true
}

function possibleApproach(world: World, human: Human, peer: Human, distance: number): boolean {
  return compatiblePeer(world, human, peer, distance) && landPath(world, human, peer, true)
}

/** The observer knows their own needs and can see a gesture, not a neighbour's private gauges. */
export function meetingOpportunity(world: World, human: Human, visiblePeers: readonly Human[],
  routeToPeer?: (peer: Human) => KnownRoute | undefined): MeetingOpportunity | undefined {
  if (!visiblePeers.length || !readyToMeet(world, human)) return
  let best: MeetingOpportunity | undefined
  let bestCost = Infinity
  let bestInterest = -1
  for (const peer of visiblePeers) {
    const distance = Math.hypot(peer.x - human.x, peer.y - human.y)
    const invited = signalled(peer, human.id, world.elapsedSeconds)
    const stillApproaching = signalled(human, peer.id, world.elapsedSeconds)
    const reciprocal = stillApproaching && invited
    const interest = reciprocal ? 2 : invited ? 1 : 0
    const attempt = human.courtshipAttempt
    if (!invited && attempt?.targetId === peer.id && (attempt.retryAt ?? 0) > world.elapsedSeconds) continue
    if (interest < bestInterest || !routeToPeer && interest === bestInterest && distance >= bestCost ||
      !compatiblePeer(world, human, peer, distance)) continue
    const immediatePath = landPath(world, human, peer, true)
    const route = routeToPeer?.(peer)
    if (routeToPeer ? !route?.complete : !immediatePath) continue
    const remaining = route ? route.seconds + (route.dangerSeconds ?? 0) : distance
    const cost = Math.max(0, remaining - (stillApproaching && route ? DECISION_SECONDS : 0))
    if (interest === bestInterest && cost >= bestCost) continue
    best = { targetId: peer.id, distance, invited, ...(reciprocal && { reciprocal: true }),
      ...(route && { route }), ...(!immediatePath && { requiresDetour: true }) }
    bestCost = cost
    bestInterest = interest
  }
  return best
}

export function approachPartner(world: World, human: Human, peer: Human | undefined, at: number): boolean {
  const distance = peer ? Math.hypot(peer.x - human.x, peer.y - human.y) : Infinity
  if (!peer || !signalled(human, peer.id, at) || !ready(human, at) || !safeLocation(world, human) ||
      !possibleApproach(world, human, peer, distance) || !canSeeAcrossRelief(world, human, peer) || noticesDanger(world, human, at)) {
    cancelCourtship(human)
    return false
  }
  if (distance > PHYSIOLOGY.reproductionRadius) {
    human.activity = 'acting'
    human.moveDirection = { x: (peer.x - human.x) / distance, y: (peer.y - human.y) / distance }
  } else {
    human.activity = 'idle'
    delete human.moveDirection
  }
  return true
}

export function beginCourtship(world: World, human: Human, targetId: string): void {
  const peer = world.humans.find(candidate => candidate.id === targetId)
  if (peer) {
    const now = world.elapsedSeconds
    const old = human.courtshipAttempt
    const answered = signalled(peer, human.id, now)
    const distance = Math.hypot(peer.x - human.x, peer.y - human.y)
    if (old?.targetId === targetId && !answered && (old.retryAt ?? 0) > now) {
      cancelCourtship(human)
      return
    }
    if (distance <= PHYSIOLOGY.reproductionRadius && readyToMeet(world, human) && possibleApproach(world, human, peer, distance)) {
      if (!old || old.targetId !== targetId || answered || old.retryAt !== undefined || !signalled(human, targetId, now)) {
        human.courtshipAttempt = { targetId, startedAt: now }
      } else if (now - old.startedAt >= 3 * DECISION_SECONDS) {
        old.retryAt = now + 18 * DECISION_SECONDS
        cancelCourtship(human)
        logHuman(human, `Laisse de l’espace à ${peer.name} après une invitation sans réponse.`, world)
        return
      }
    }
  }
  const previous = human.courtship?.targetId
  human.courtship = { targetId, at: world.elapsedSeconds, healthAtChoice: human.health }
  if (approachPartner(world, human, peer, world.elapsedSeconds) && previous !== targetId && peer) {
    logHuman(human, `Manifeste à ${peer.name} son envie de se rapprocher.`, world)
  }
}

export function cancelCourtship(human: Human): void {
  delete human.courtship
  delete human.moveDirection
  if (human.activity === 'acting') human.activity = 'idle'
}

export function canHaveChildHere(world: World, first: Human, second: Human, at: number): boolean {
  if (!signalled(first, second.id, at) || !signalled(second, first.id, at) ||
      !ready(first, at) || !ready(second, at)) return false
  const distance = Math.hypot(first.x - second.x, first.y - second.y)
  if (distance > PHYSIOLOGY.reproductionRadius || !possibleApproach(world, first, second, distance) ||
      !canSeeAcrossRelief(world, first, second) || !canSeeAcrossRelief(world, second, first) ||
      !safeLocation(world, first) || !safeLocation(world, second) || noticesDanger(world, first, at) || noticesDanger(world, second, at)) return false
  return hasRoomForNewborn(world, first) && hasHutSpaceForNewborn(world, first)
}
