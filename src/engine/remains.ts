import type { Animal, Human, Remains, World } from '../types/simulation'
import { BONES_DECAY_START, RESOURCES } from './constants'
import { canLiftHide, dropMaterialsAtDeath } from './materials'
import { traversableFraction } from './terrainMovement'
import { reserveSerial } from './entityIds'
import { archiveDeath } from './family'

export const FRESH_DECAY_LIMIT = 0.32
export { BONES_DECAY_START } from './constants'
const temperateLifetimeSeconds = 120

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

export function hideWithinReach(world: World, human: Human, sourceId?: string) {
  const bodies = world.remains
  if (human.hide || !bodies?.length) return
  let best: (Remains & { species: Animal['species'] }) | undefined
  let distance = RESOURCES.eatRadius ** 2
  for (let i = settledAnimalCount(bodies); i < bodies.length; i++) {
    const body = bodies[i]
    if (!hasAvailableHide(body) || (sourceId !== undefined && body.sourceId !== sourceId)) continue
    const squared = (body.x - human.x) ** 2 + (body.y - human.y) ** 2
    if (squared > distance || traversableFraction(world, human, body) !== 1 || !canLiftHide(world, human, body.species)) continue
    best = body
    distance = squared
  }
  return best
}

/** Called when a living entity leaves its collection. Keep only the identity and final position. */
export function leaveRemains(world: World, entity: Animal | Human): void {
  archiveDeath(world, entity)
  const remains = world.remains ??= []
  const atDeath = { sourceId: entity.id, x: entity.x, y: entity.y, decay: 0 }
  if (entity.kind === 'human') {
    dropMaterialsAtDeath(world, entity)
    remains.push({ ...atDeath, species: 'human', name: entity.name })
  } else {
    remains.push({ ...atDeath, species: entity.species })
    world.nextAnimalId = reserveSerial(world.nextAnimalId ?? 1, entity.id, 'animal-')
  }
}

/** Advance existing bodies once per simulated tick, before any new deaths in that tick. */
export function updateRemains(world: World, seconds: number, temperature: number): void {
  const remains = world.remains
  if (!remains?.length || !Number.isFinite(seconds) || seconds <= 0) return
  const temperatureFactor = Math.max(0.3, Math.min(1.55, 1 + (temperature - 15) * 0.03))
  const progress = seconds * temperatureFactor / temperateLifetimeSeconds
  const first = settledAnimalCount(remains)
  let kept = first
  for (let i = first; i < remains.length; i++) {
    const body = remains[i]
    body.decay = Math.min(1, body.decay + progress)
    // At a constant 15 °C, 2,400 fixed ticks sum to slightly below 1 in binary floating point.
    if (body.decay >= 1 - 1e-12) body.decay = 1
    if (body.decay < 1 || body.species !== 'human') remains[kept++] = body
  }
  remains.length = kept
}
