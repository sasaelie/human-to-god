import { releaseCanoe } from './illumination/canoes'
import type { Animal, Human, Position, Remains, World } from '../types/simulation'
import { BONES_DECAY_START, RESOURCES } from './constants'
import type { VisibleHide } from './brain/AgentBrain'
import { availableCarryMass, dropMaterialsAtDeath, hideMassKg, materialMass, materialReach, wearableSpecies, type MaterialVicinity } from './materials'
import { canSeeAcrossRelief } from './sight'
import { traversableFraction } from './terrainMovement'
import { canEnterCave } from './caves'
import { cellAt } from './disasterTerrain'
import { isExposedGround } from './groundSurface'
import { canEnterHut } from './hutStructure'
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

function* visibleHideBodies(world: World, human: Human, radius: number, targetId?: string) {
  const bodies = world.remains
  if (!bodies?.length) return
  const limit = radius * radius
  for (let i = settledAnimalCount(bodies); i < bodies.length; i++) {
    const body = bodies[i]
    if (!hasAvailableHide(body) || (targetId !== undefined && body.sourceId !== targetId)) continue
    const squared = (body.x - human.x) ** 2 + (body.y - human.y) ** 2
    if (squared <= limit && isExposedGround(world, cellAt(world, body)) && canSeeAcrossRelief(world, human, body)) yield body
  }
}

export function hideWithinReach(world: World, human: Human, sourceId?: string) {
  if (human.hide) return
  const free = availableCarryMass(world, human)
  if (free <= 0) return
  let nearest: (Remains & { species: Animal['species'] }) | undefined
  let range = Infinity
  for (const body of visibleHideBodies(world, human, RESOURCES.eatRadius, sourceId)) {
    const distance = Math.hypot(body.x - human.x, body.y - human.y)
    if (hideMassKg[body.species] <= free && distance <= range && traversableFraction(world, human, body) === 1) {
      nearest = body
      range = distance
    }
  }
  return nearest
}

/** A bank can interrupt contact with a hide while leaving it in plain sight. */
export function visibleHides(world: World, human: Human, sight: number, vicinity: MaterialVicinity, targetId?: string): VisibleHide[] {
  const free = availableCarryMass(world, human, vicinity.held, vicinity.equipped)
  const candidates: VisibleHide[] = []
  for (const object of vicinity.held) {
    if (wearableSpecies(object) && (!targetId || object.id === targetId)) {
      candidates.push({ id: object.id, kind: 'held', x: human.x, y: human.y, inReach: true })
    }
  }
  function add(id: string, kind: 'ground' | 'remains', spot: Position, reach: number, mass: number) {
    const dx = spot.x - human.x, dy = spot.y - human.y
    const range = Math.hypot(dx, dy)
    let direct = traversableFraction(world, human, spot) === 1
    if (direct && range > reach) {
      const step = (range - reach + 0.01) / range
      const contact = { x: human.x + dx * step, y: human.y + dy * step }
      direct = canEnterCave(world, human, contact) && canEnterHut(world, human, contact)
    }
    candidates.push({ id, kind, x: spot.x, y: spot.y,
      inReach: direct && range <= reach,
      ...(mass > free && { carryBlocked: true as const }),
      ...(!direct && { directPathBlocked: true as const }) })
  }
  for (const body of visibleHideBodies(world, human, sight, targetId)) {
    add(body.sourceId, 'remains', body, RESOURCES.eatRadius, hideMassKg[body.species])
  }
  for (const object of vicinity.looseHides) {
    const spot = object.location
    if (spot.kind !== 'ground' || (targetId && object.id !== targetId) || !isExposedGround(world, cellAt(world, spot)) ||
        !canSeeAcrossRelief(world, human, spot)) continue
    add(object.id, 'ground', spot, materialReach, materialMass(object))
  }
  return candidates.sort((a, b) => Number(b.kind === 'held') - Number(a.kind === 'held') ||
    Number(!!a.carryBlocked) - Number(!!b.carryBlocked) || Number(b.inReach) - Number(a.inReach) ||
    Number(!!a.directPathBlocked) - Number(!!b.directPathBlocked) ||
    Math.hypot(a.x - human.x, a.y - human.y) - Math.hypot(b.x - human.x, b.y - human.y))
}

export function visibleHide(world: World, human: Human, sight: number, vicinity: MaterialVicinity, targetId?: string): VisibleHide | undefined {
  return visibleHides(world, human, sight, vicinity, targetId)[0]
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
      ...(entity.healthHistory && { healthHistory: { ...entity.healthHistory, losses: { ...entity.healthHistory.losses } } }),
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
