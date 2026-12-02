import type { Animal, IslandId, Position, World } from '../types/simulation'
import { applyInjury } from './bodyHealth'
import { caveClimateTemperature, shelteredCave } from './caves'
import { localAirTemperature, snowDepthAt, type WeatherConditions } from './climate'
import { canopyCoverAt, flameWarmthAt } from './exposure'
import { nearbyDrinkSites } from './hydrology'
import { SECONDS_PER_DAY } from './worldUnits'

// Daily game budgets and operative comfort limits. These are comparative traits, not clinical thresholds.
const profiles = {
  rabbit: { food: 60, water: 34, cold: 1, warm: 27 },
  deer: { food: 54, water: 30, cold: -6, warm: 26 },
  ibex: { food: 48, water: 23, cold: -13, warm: 21 },
  beaver: { food: 54, water: 38, cold: -7, warm: 26 },
  fox: { food: 52.8, water: 24, cold: -9, warm: 29 },
  wolf: { food: 52.8, water: 26, cold: -15, warm: 26 },
} as const satisfies Record<Animal['species'], { food: number; water: number; cold: number; warm: number }>
const thermalRate = 190 / SECONDS_PER_DAY
const limit = (value: number, low = 0, high = 100) => Math.max(low, Math.min(high, value))

export function animalThirst(animal: Animal): number { return animal.thirst ?? 20 }
export function animalEnergy(animal: Animal): number { return animal.energy ?? 90 }

export function animalThermalTarget(world: World, animal: Animal, climate: WeatherConditions, point: Position = animal): number {
  const cell = Math.floor(point.y) * world.width + Math.floor(point.x)
  const outside = localAirTemperature(world, cell, climate.temperature)
  const cave = shelteredCave(world, { id: animal.id, x: point.x, y: point.y })
  let operative = outside
  if (cave) operative = caveClimateTemperature(outside)
  else {
    const shade = canopyCoverAt(world, point.x, point.y)
    const exposure = 1 - shade
    const sun = climate.weather === 'clear' ? limit((outside - 10) / 4, 0, 6) : 0
    const chill = (outside < 10 ? (climate.windKph ?? 0) * 0.1 : 0) + (climate.weather === 'rain' ? 3 : 0)
    operative += (sun - chill) * exposure - Math.min(4, snowDepthAt(world, cell) / 8)
  }
  operative += flameWarmthAt(world, point)
  const p = profiles[animal.species]
  return limit(6 * (Math.max(0, operative - p.warm) - Math.max(0, p.cold - operative)), -100, 100)
}

// Duration spent on the damaging side of the threshold while load moves towards a local equilibrium.
function severeSeconds(initial: number, target: number, dt: number): number {
  if (initial > 55) return target > 55 ? dt : Math.min(dt, (initial - 55) / thermalRate)
  return target <= 55 ? 0 : Math.max(0, dt - (55 - initial) / thermalRate)
}

export interface AnimalBodyStep { lived: number; cause?: string }

/** Integrate simultaneous needs up to the first lethal instant, including when a caller passes a long interval. */
export function advanceAnimalBody(world: World, animal: Animal, hunger: number, dt: number, weather: WeatherConditions): AnimalBodyStep {
  const profile = profiles[animal.species]
  const heat = animalThermalTarget(world, animal, weather)
  const before = animal.thermalLoad ?? 0
  const thirst = animalThirst(animal)
  const foodRate = profile.food / SECONDS_PER_DAY
  const waterRate = profile.water * (1 + Math.max(0, heat) / 100) / SECONDS_PER_DAY
  const emptyAt = (100 - hunger) / foodRate, dryAt = (100 - thirst) / waterRate
  const starvation = (t: number) => 32 * Math.max(0, t - emptyAt) / SECONDS_PER_DAY
  const dehydration = (t: number) => 75 * Math.max(0, t - dryAt) / SECONDS_PER_DAY
  const hyperthermia = (t: number) => 90 * severeSeconds(before, heat, t) / SECONDS_PER_DAY
  const hypothermia = (t: number) => 90 * severeSeconds(-before, -heat, t) / SECONDS_PER_DAY
  const damage = (t: number) => starvation(t) + dehydration(t) + hyperthermia(t) + hypothermia(t)
  const health = animal.health ?? 100
  let lived = dt
  let loss = damage(lived)
  let cause: string | undefined
  if (loss > 0 && loss >= health) {
    // All four doses are monotone. Locate death only once, on the lethal step.
    let low = 0
    for (let i = 0; i < 36; i++) {
      const mid = (low + lived) / 2
      if (damage(mid) >= health) lived = mid
      else low = mid
    }
    // Attribute death to an active source at the lethal instant, independently of call duration.
    const justBefore = Math.max(0, lived - Math.min(1e-5, lived * 0.01))
    const cold = hypothermia(lived) - hypothermia(justBefore), hot = hyperthermia(lived) - hyperthermia(justBefore)
    const dry = dehydration(lived) - dehydration(justBefore), starved = starvation(lived) - starvation(justBefore)
    const greatest = Math.max(cold, hot, dry, starved)
    cause = greatest === cold ? 'd’hypothermie' : greatest === hot ? 'd’hyperthermie' : greatest === dry ? 'de déshydratation' : 'de faim'
    loss = health
  }
  animal.hunger = Math.min(100, hunger + foodRate * lived)
  animal.thirst = Math.min(100, thirst + waterRate * lived)
  animal.thermalLoad = before + Math.sign(heat - before) * Math.min(Math.abs(heat - before), thermalRate * lived)
  animal.energy = Math.max(0, animalEnergy(animal) - 6 * lived / SECONDS_PER_DAY)
  if (loss > 0) applyInjury(animal, loss)
  return { lived, cause }
}

/** A water-site centre may be in a lake. Its near bank is the destination and must be reachable by this animal. */
export function freshBank(world: World, animal: Animal, island: IslandId): Position | undefined {
  const site = nearbyDrinkSites(world, animal, 6,
    tile => tile.island === island && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water' && tile.freshwater !== 'lake')
    .find(s => s.kind === 'fresh_water' && !s.directPathBlocked)
  if (!site) return
  const dx = site.x - animal.x, dy = site.y - animal.y
  const tile = world.tiles[Math.floor(site.y) * world.width + Math.floor(site.x)]
  if (tile.freshwater !== 'lake') return site
  const span = Math.max(Math.abs(dx), Math.abs(dy))
  const fraction = span > 0.5 ? 1 - 0.50001 / span : 0
  return { x: animal.x + dx * fraction, y: animal.y + dy * fraction }
}
