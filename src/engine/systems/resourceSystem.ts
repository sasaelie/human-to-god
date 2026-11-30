import type { World } from '../../types/simulation'
import { RESOURCES } from '../constants'
import { remainingSeconds } from '../time'
import { traversableFraction } from '../terrainMovement'

export function updateResources(world: World, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0) return
  for (const resource of world.resources) {
    if (resource.regrowthRemaining > 0) {
      resource.regrowthRemaining = remainingSeconds(resource.regrowthRemaining, dt)
    }
  }
}

/** Resolve a single requested harvest. Only a ripe plant within reach can be used. */
export function consumeBerry(world: World, humanId: string, resourceId: string): boolean {
  const human = world.humans.find((candidate) => candidate.id === humanId)
  const plant = world.resources.find((candidate) => candidate.id === resourceId)
  if (!human || human.health <= 0 || !plant || plant.regrowthRemaining > 0) return false
  if (Math.hypot(human.x - plant.x, human.y - plant.y) > RESOURCES.eatRadius) return false

  if (traversableFraction(world, human, plant) < 1) return false

  if (plant.kind === 'berry_safe') {
    human.hunger = Math.max(0, human.hunger - RESOURCES.safeHungerRelief)
    human.energy = Math.min(100, human.energy + RESOURCES.safeEnergyGain)
  } else {
    human.health = Math.max(0, human.health - RESOURCES.toxicDamage)
    human.slowRemaining = Math.max(human.slowRemaining, RESOURCES.toxicSlowSeconds)
  }
  plant.regrowthRemaining = RESOURCES.regrowthSeconds
  return true
}
