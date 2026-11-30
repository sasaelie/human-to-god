import type { Animal, Human, World } from '../types/simulation'
import { reserveSerial } from './entityIds'

export const FRESH_DECAY_LIMIT = 0.32
export const BONES_DECAY_START = 0.74
const temperateLifetimeSeconds = 120

export function decayStage(decay: number): 'fresh' | 'decaying' | 'bones' {
  if (decay < FRESH_DECAY_LIMIT) return 'fresh'
  if (decay < BONES_DECAY_START) return 'decaying'
  return 'bones'
}

/** Called when a living entity leaves its collection. Keep only the identity and final position. */
export function leaveRemains(world: World, entity: Animal | Human): void {
  const remains = world.remains ??= []
  const atDeath = { sourceId: entity.id, x: entity.x, y: entity.y, decay: 0 }
  if (entity.kind === 'human') {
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
  let kept = 0
  for (const body of remains) {
    body.decay += progress
    // At a constant 15 °C, 2,400 fixed ticks sum to slightly below 1 in binary floating point.
    if (body.decay >= 1 - 1e-12) body.decay = 1
    else remains[kept++] = body
  }
  remains.length = kept
}
