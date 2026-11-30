import type { BerryKind, Human, World } from '../../types/simulation'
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

/** Remove one ripe portion, whether it will be eaten here or carried away. */
export function harvestBerry(world: World, human: Human, resourceId: string): BerryKind | undefined {
  const plant = world.resources.find(candidate => candidate.id === resourceId)
  if (human.health <= 0 || !plant || plant.regrowthRemaining > 0) return
  if (Math.hypot(human.x - plant.x, human.y - plant.y) > RESOURCES.eatRadius ||
      traversableFraction(world, human, plant) < 1) return
  plant.regrowthRemaining = RESOURCES.regrowthSeconds
  return plant.kind
}

export function eatBerryPortion(human: Human, kind: BerryKind): void {
  if (kind === 'berry_safe') {
    human.hunger = Math.max(0, human.hunger - RESOURCES.safeHungerRelief)
    human.energy = Math.min(100, human.energy + RESOURCES.safeEnergyGain)
  } else {
    human.health = Math.max(0, human.health - RESOURCES.toxicDamage)
    human.slowRemaining = Math.max(human.slowRemaining, RESOURCES.toxicSlowSeconds)
  }
}

export function consumeBerry(world: World, humanId: string, resourceId: string): boolean {
  const human = world.humans.find(candidate => candidate.id === humanId)
  if (!human) return false
  const portion = harvestBerry(world, human, resourceId)
  if (!portion) return false
  eatBerryPortion(human, portion)
  return true
}
