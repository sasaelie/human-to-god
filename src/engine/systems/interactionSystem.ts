import type { Animal, Human, Knowledge, KnowledgeKind, Position, Resource, World, WorldEventSink } from '../../types/simulation'
import type { AgentBrain, AgentDecision, AgentPerception, EntityExperience, Experience, PerceivedEntity } from '../brain/AgentBrain'
import { logHuman, remember, socialRadius } from '../brain/cognitiveMemory'
import { RESOURCES, WILDLIFE } from '../constants'
import { traversableFraction } from '../terrainMovement'
import { consumeBerry } from './resourceSystem'
import { tryHuntPrey, type WildlifeBite } from './wildlifeSystem'

const SIGHT_RADIUS = 12
const unknownRest = { value: 0, confidence: 0 } as const
const diagonal = Math.SQRT1_2
const directions: readonly Position[] = [
  { x: 1, y: 0 }, { x: diagonal, y: diagonal }, { x: 0, y: 1 }, { x: -diagonal, y: diagonal },
  { x: -1, y: 0 }, { x: -diagonal, y: -diagonal }, { x: 0, y: -1 }, { x: diagonal, y: -diagonal },
]
const moveReasons = new Set(['explore', 'approach', 'avoid', 'recall'])

type LocalEntity = Human | Animal | Resource

interface Observation { distance: number; percept: PerceivedEntity }

function observe(world: World, human: Human, target: LocalEntity): Observation | undefined {
  if (target.id === human.id || ('health' in target && target.health <= 0) ||
      ('regrowthRemaining' in target && target.regrowthRemaining > 0)) return
  const dx = target.x - human.x
  const dy = target.y - human.y
  if (Math.abs(dx) > SIGHT_RADIUS || Math.abs(dy) > SIGHT_RADIUS) return
  const distance = Math.hypot(dx, dy)
  if (distance > SIGHT_RADIUS || traversableFraction(world, human, target) < 1) return
  let inReach: boolean
  if (target.kind === 'prey' || target.kind === 'predator') {
    // Land animals can only make physical contact across dry land on their island.
    const island = world.tiles[Math.floor(target.y) * world.width + Math.floor(target.x)].island
    inReach = distance <= WILDLIFE.contactRange && island !== null &&
      traversableFraction(world, human, target, tile => tile.island === island &&
        tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') === 1
  } else {
    inReach = distance <= (target.kind === 'human' ? socialRadius : RESOURCES.eatRadius)
  }
  return { distance, percept: { id: target.id, kind: target.kind, x: target.x, y: target.y, inReach } }
}

function walkable(world: World, human: Human, direction: Position): boolean {
  const next = { x: human.x + direction.x, y: human.y + direction.y }
  return traversableFraction(world, human, next) === 1
}

/** Only sensory data and the observer's own memories cross the brain boundary. */
export function perceive(world: World, human: Human): AgentPerception {
  const observations: Observation[] = []
  for (const group of [world.resources, world.animals, world.humans]) {
    for (const entity of group) {
      const match = observe(world, human, entity)
      if (match) observations.push(match)
    }
  }
  observations.sort((a, b) => a.distance - b.distance)
  return {
    id: human.id, x: human.x, y: human.y, time: world.elapsedSeconds,
    hunger: human.hunger, energy: human.energy, health: human.health,
    dna: { ...human.dna },
    heading: human.moveDirection ? { ...human.moveDirection } : undefined,
    isSleeping: human.activity === 'sleeping',
    restKnowledge: { ...(human.restKnowledge ?? unknownRest) },
    knowledge: {
      berry_safe: { ...human.knowledge.berry_safe }, berry_toxic: { ...human.knowledge.berry_toxic },
      prey: { ...human.knowledge.prey }, predator: { ...human.knowledge.predator }, human: { ...human.knowledge.human },
    },
    spatialMemory: human.spatialMemory.map(memory => ({ ...memory })),
    nearby: observations.map(match => match.percept),
    walkableDirections: directions.filter(direction => walkable(world, human, direction)).map(direction => ({ ...direction })),
  }
}

function reinforced(brain: AgentBrain, previous: Knowledge, experience: Experience): Knowledge {
  const result = brain.learn({ ...previous }, experience)
  if (!result || !Number.isFinite(result.value) || !Number.isFinite(result.confidence)) return { ...previous }
  return {
    value: Math.max(-1, Math.min(1, result.value)),
    confidence: Math.max(0, Math.min(1, result.confidence)),
  }
}

function learn(world: World, human: Human, experience: EntityExperience, brain: AgentBrain, emit?: WorldEventSink): void {
  const { kind, deltaHealth, deltaHunger, position: { x, y } } = experience
  const previous = human.knowledge[kind]
  human.knowledge[kind] = reinforced(brain, previous, experience)
  if (previous.confidence === 0 && human.knowledge[kind].confidence > 0) {
    emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
  }
  if (deltaHealth < 0 || deltaHunger < 0) {
    const hurt = deltaHealth < 0
    remember(human, {
      x, y, timestamp: world.elapsedSeconds, kind: hurt ? 'danger' : 'food',
      strength: Math.min(1, (hurt ? -deltaHealth : -deltaHunger) / 35),
    })
    if (hurt) {
      human.nextDecisionAt = 0
      emit?.({ kind: 'danger', from: { x: human.x, y: human.y }, humanId: human.id })
    }
  }
}

const nouns: Record<KnowledgeKind, string> = {
  berry_safe: 'une baie ambrée', berry_toxic: 'une baie pourpre',
  prey: 'une proie', predator: 'un loup', human: 'un autre humain',
}

function amount(value: number): string {
  return Number(value.toFixed(1)).toLocaleString('fr-FR')
}

function findVisibleTarget(world: World, human: Human, targetId: string, mustReach = false): LocalEntity | undefined {
  const target = world.resources.find(entity => entity.id === targetId) ??
    world.animals.find(entity => entity.id === targetId) ?? world.humans.find(entity => entity.id === targetId)
  if (!target) return
  const percept = observe(world, human, target)?.percept
  return percept && (!mustReach || percept.inReach) ? target : undefined
}

/** Resolve immediate consequences against the current world, even if an intent has become stale. */
export function applyDecision(
  world: World, human: Human, decision: AgentDecision, brain: AgentBrain, random: () => number,
  bites: readonly WildlifeBite[] = [], emit?: WorldEventSink,
): void {
  if (human.health <= 0 || !world.humans.includes(human)) return
  delete human.restStartEnergy
  const wasSleeping = human.activity === 'sleeping'
  human.activity = 'idle'
  delete human.moveDirection
  if (decision?.type === 'sleep') {
    human.activity = 'sleeping'
    human.restStartEnergy = human.energy
    if (!wasSleeping) {
      logHuman(human, (human.restKnowledge?.value ?? 0) > 0 ? 'S’endort pour reprendre des forces.' : 'S’endort.')
    }
    return
  }

  if (decision?.type === 'move') {
    const direction = decision.direction
    if (!direction || !Number.isFinite(direction.x) || !Number.isFinite(direction.y) || !moveReasons.has(decision.reason)) return
    const magnitude = Math.hypot(direction.x, direction.y)
    if (!Number.isFinite(magnitude) || magnitude === 0) return
    const step = { x: direction.x / magnitude, y: direction.y / magnitude }
    if (!walkable(world, human, step)) return
    const target = decision.targetId === undefined ? undefined : findVisibleTarget(world, human, decision.targetId)
    if (decision.targetId !== undefined && !target) return
    human.activity = 'acting'
    human.moveDirection = step
    if (decision.reason === 'avoid') logHuman(human, target ? `Évite ${nouns[target.kind]}.` : 'S’éloigne d’un danger mémorisé.')
    if (decision.reason === 'recall') logHuman(human, 'Retourne vers un lieu mémorisé.')
    if (human.logs.length === 0) logHuman(human, 'Explore les environs.')
    return
  }

  if (decision?.type !== 'interact') return
  const target = findVisibleTarget(world, human, decision.targetId, true)
  if (!target) return
  const beforeHealth = human.health
  const beforeHunger = human.hunger
  const position = { x: target.x, y: target.y }
  if (target.kind === 'berry_safe' || target.kind === 'berry_toxic') {
    if (!consumeBerry(world, human.id, target.id)) return
    const deltaHealth = human.health - beforeHealth
    const deltaHunger = human.hunger - beforeHunger
    learn(world, human, { kind: target.kind, position, deltaHealth, deltaHunger, action: 'taste' }, brain, emit)
    const effect = deltaHealth < 0 ? ` et perdu ${amount(-deltaHealth)} points de santé`
      : deltaHunger < 0 ? ` et réduit sa faim de ${amount(-deltaHunger)}` : ''
    logHuman(human, `A goûté ${nouns[target.kind]}${effect}.`)
  } else if (target.kind === 'prey') {
    const caught = tryHuntPrey(world, human, target, random)
    const deltaHunger = human.hunger - beforeHunger
    learn(world, human, { kind: target.kind, position, deltaHealth: human.health - beforeHealth, deltaHunger, action: 'hunt' }, brain, emit)
    const effect = deltaHunger < 0 ? ` et réduit sa faim de ${amount(-deltaHunger)}` : ''
    logHuman(human, caught ? `A capturé une proie${effect}.` : 'A tenté de chasser une proie qui lui a échappé.')
  } else {
    // An actual bite already supplied the outcome for this pair during this tick.
    if (target.kind === 'predator' && bites.some(bite => bite.humanId === human.id && bite.predatorId === target.id && bite.damage > 0)) return
    const firstObservation = human.knowledge[target.kind].confidence === 0
    learn(world, human, {
      kind: target.kind, position, deltaHealth: human.health - beforeHealth,
      deltaHunger: human.hunger - beforeHunger, action: 'encounter',
    }, brain, emit)
    if (firstObservation) {
      const description = target.kind === 'human' ? `A rencontré ${target.name} sans incident.` : 'A approché un loup sans subir de morsure.'
      logHuman(human, description)
    }
  }
  human.activity = 'acting'
}

/** Wildlife already applied the damage. Attribute each landed bite exactly once at tick resolution. */
export function learnFromBites(world: World, bites: readonly WildlifeBite[], brain: AgentBrain, emit?: WorldEventSink): void {
  for (const bite of bites) {
    if (!Number.isFinite(bite.damage) || bite.damage <= 0) continue
    const human = world.humans.find(candidate => candidate.id === bite.humanId)
    const wolf = world.animals.find(candidate => candidate.id === bite.predatorId && candidate.kind === 'predator')
    if (!human || !wolf) continue
    learn(world, human, {
      kind: wolf.kind, position: { x: wolf.x, y: wolf.y },
      deltaHealth: -bite.damage, deltaHunger: 0, action: 'bite',
    }, brain, emit)
    logHuman(human, `A subi une morsure de loup et perdu ${amount(bite.damage)} points de santé.`)
  }
}

/** Settle a completed sleep interval once, before the brain selects its next action. */
export function learnFromRest(world: World, human: Human, brain: AgentBrain, emit?: WorldEventSink): void {
  const baseline = human.restStartEnergy
  delete human.restStartEnergy
  if (baseline === undefined || human.activity !== 'sleeping' || human.health <= 0 || !world.humans.includes(human)) return
  const deltaEnergy = human.energy - baseline
  if (!Number.isFinite(deltaEnergy)) return
  const previous = human.restKnowledge ?? unknownRest
  human.restKnowledge = reinforced(brain, previous, {
    kind: 'rest', action: 'rest', deltaHealth: 0, deltaHunger: 0, deltaEnergy,
    position: { x: human.x, y: human.y },
  })
  if (previous.confidence === 0 && human.restKnowledge.confidence > 0) {
    emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
  }
  if (previous.confidence === 0 && deltaEnergy > 0 && human.restKnowledge.value > 0 && human.restKnowledge.confidence > 0) {
    logHuman(human, 'A découvert que le sommeil lui rend de l’énergie.')
  }
}
