import { releaseCanoe } from './illumination/canoes'
import type { Animal, Human, Remains, World } from '../types/simulation'
import { BONES_DECAY_START, RESOURCES } from './constants'
import type { VisibleHide } from './brain/AgentBrain'
import { availableCarryMass, dropMaterialsAtDeath, hideMassKg, materialMass, materialReach, wearableSpecies, type MaterialVicinity } from './materials'
import { traversableFraction } from './terrainMovement'
import { reserveSerial } from './entityIds'
import { archiveDeath, individualLabel } from './family'
import { logHuman, recordIslandEvent } from './islandJournal'
import { completedAgeMonths, completedAgeYears, formatAgeYears } from './time'

import { advanceDecay, decayStep, FRESH_DECAY_LIMIT } from './organicDecay'

export { FRESH_DECAY_LIMIT }
export { BONES_DECAY_START } from './constants'

export function decayStage(decay: number): 'fresh' | 'decaying' | 'bones' {
  if (decay < FRESH_DECAY_LIMIT) return 'fresh'
  if (decay < BONES_DECAY_START) return 'decaying'
  return 'bones'
}

export function hasAvailableHide(body: Remains): body is Remains & { species: Animal['species'] } {
  return body.species !== 'human' && !body.hideTaken && body.decay < BONES_DECAY_START
}

// Bodies arrive in death order. The settled prefix never decays again and is
// skipped by both the fixed tick and everyday searches for local materials.
const settledThrough = new WeakMap<Remains[], number>()
export function settledAnimalCount(bodies: Remains[]): number {
  const cached = settledThrough.get(bodies) ?? 0
  let first = Math.min(cached, bodies.length)
  while (first < bodies.length && bodies[first].species !== 'human' && bodies[first].decay === 1) first++
  if (first !== cached) settledThrough.set(bodies, first)
  return first
}

function nearestHarvestableHide(world: World, human: Human, radius: number, free: number, sourceId?: string) {
  const bodies = world.remains
  if (human.hide || !bodies?.length || free <= 0) return
  let best: (Remains & { species: Animal['species'] }) | undefined
  let distance = radius ** 2
  for (let i = settledAnimalCount(bodies); i < bodies.length; i++) {
    const body = bodies[i]
    if (!hasAvailableHide(body) || (sourceId !== undefined && body.sourceId !== sourceId)) continue
    const squared = (body.x - human.x) ** 2 + (body.y - human.y) ** 2
    if (squared > distance || hideMassKg[body.species] > free || traversableFraction(world, human, body) !== 1) continue
    best = body
    distance = squared
  }
  return best
}

export function hideWithinReach(world: World, human: Human, sourceId?: string) {
  return nearestHarvestableHide(world, human, RESOURCES.eatRadius, availableCarryMass(world, human), sourceId)
}

/** Perceive only a real, reachable source. Handling range depends on the next physical gesture. */
export function visibleHide(world: World, human: Human, sight: number, vicinity: MaterialVicinity, targetId?: string): VisibleHide | undefined {
  if (human.hide) return
  const held = vicinity.held.find(object => wearableSpecies(object) && (!targetId || object.id === targetId))
  if (held) return { id: held.id, kind: 'held', x: human.x, y: human.y, inReach: true }
  const free = availableCarryMass(world, human, vicinity.held, vicinity.equipped)
  let best: VisibleHide | undefined
  let range = sight
  const body = nearestHarvestableHide(world, human, sight, free, targetId)
  if (body) {
    range = Math.hypot(body.x - human.x, body.y - human.y)
    best = { id: body.sourceId, kind: 'remains', x: body.x, y: body.y, inReach: range <= RESOURCES.eatRadius }
  }
  for (const object of vicinity.looseHides) {
    const spot = object.location
    if (spot.kind !== 'ground' || (targetId && object.id !== targetId) || materialMass(object) > free) continue
    const distance = Math.hypot(spot.x - human.x, spot.y - human.y)
    if (distance > range || traversableFraction(world, human, spot) !== 1) continue
    best = { id: object.id, kind: 'ground', x: spot.x, y: spot.y, inReach: distance <= materialReach }
    range = distance
  }
  return best
}

/** Finalize the individual's history before the body begins to decompose. */
export function leaveRemains(world: World, entity: Animal | Human, cause?: string, at = world.elapsedSeconds): void {
  if (entity.kind === 'human') {
    releaseCanoe(world, entity.id)
    for (const hut of world.huts ?? []) {
      const index = hut.residents.indexOf(entity.id)
      if (index >= 0) hut.residents.splice(index, 1)
    }
  }
  const remains = world.remains ??= []
  const atDeath = { sourceId: entity.id, x: entity.x, y: entity.y, decay: 0 }
  if (entity.kind === 'human') {
    const reason = cause ?? entity.fatalInjury ?? 'pour une cause indéterminée'
    const years = completedAgeYears(entity.age)
    const age = years ? formatAgeYears(years) : `${completedAgeMonths(entity.age)} mois`
    const outcome = `succombé ${reason} à ${age}.`
    logHuman(entity, `A ${outcome}`)
    const history = entity.illuminationMind?.history
    archiveDeath(world, entity, {
      cause: reason, at, age: entity.age, logs: [...entity.logs],
      ...(history?.length && { decisions: history.slice(-6) }),
    })
    recordIslandEvent(world, 'human', `${entity.name} a ${outcome}`, entity.id, at)
    dropMaterialsAtDeath(world, entity)
    remains.push({ ...atDeath, species: 'human', name: entity.name })
  } else {
    if (cause) {
      const ending = `a succombé ${cause}.`
      const logs = [...(entity.logs ?? []).slice(-5), `A succombé ${cause}.`]
      archiveDeath(world, entity, { cause, at, age: entity.age, logs })
      recordIslandEvent(world, 'nature', `${individualLabel(entity)} ${ending}`, undefined, at)
    } else {
      archiveDeath(world, entity)
    }
    remains.push({ ...atDeath, species: entity.species })
    world.nextAnimalId = reserveSerial(world.nextAnimalId ?? 1, entity.id, 'animal-')
  }
}

/** Advance existing bodies once per simulated tick, before any new deaths in that tick. */
export function updateRemains(world: World, seconds: number, temperature: number): void {
  const remains = world.remains
  if (!remains?.length || !Number.isFinite(seconds) || seconds <= 0) return
  const progress = decayStep(seconds, temperature)
  const first = settledAnimalCount(remains)
  let kept = first
  for (let i = first; i < remains.length; i++) {
    const body = remains[i]
    body.decay = advanceDecay(body.decay, progress)
    if (body.decay < 1 || body.species !== 'human') remains[kept++] = body
  }
  remains.length = kept
}
