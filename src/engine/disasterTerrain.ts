import type { ImpactCrater, Position, Tile, TsunamiWave, World } from '../types/simulation'

export const MAX_ASTEROIDS = 8
export const MAX_TSUNAMIS = 4
export const ASTEROID_FALL_SECONDS = 1.2
export const WAVE_STEP_SECONDS = 0.25

/** Reaching the end of the charge meter grants a 50% bonus to destructive effects. */
export function cataclysmEffect(charge: number, minimum: number, peak: number): number {
  return charge === 1 ? peak * 1.5 : minimum + (peak - minimum) * charge
}

export function waveRange(charge: number): number { return Math.round(cataclysmEffect(charge, 12, 40)) }
export function craterRadius(charge: number): number { return cataclysmEffect(charge, 2, 6) }
export function craterDepth(charge: number): number { return cataclysmEffect(charge, 0.12, 0.36) }

export function cellAt(world: World, spot: Position): number {
  return spot.x >= 0 && spot.x < world.width && spot.y >= 0 && spot.y < world.height
    ? Math.floor(spot.y) * world.width + Math.floor(spot.x) : -1
}

export function seaCell(world: World, cell: number): boolean {
  return isSeaTile(world.tiles[cell])
}

export function isSeaTile(tile: Tile | undefined): boolean {
  return tile?.biome === 'deep_water' || tile?.biome === 'shallow_water'
}

// An impact that changes the relief replaces the crater array in addCrater.
const depressions = new WeakMap<ImpactCrater[], Map<number, number>>()
export function craterDepressions(world: World): ReadonlyMap<number, number> | undefined {
  const craters = world.craters
  if (!craters?.length) return undefined
  let depths = depressions.get(craters)
  if (!depths) {
    depths = new Map()
    for (const crater of craters) {
      for (let y = Math.max(0, Math.floor(crater.y - crater.radius)); y <= Math.min(world.height - 1, Math.floor(crater.y + crater.radius)); y++) {
        for (let x = Math.max(0, Math.floor(crater.x - crater.radius)); x <= Math.min(world.width - 1, Math.floor(crater.x + crater.radius)); x++) {
          const slope = 1 - ((x + 0.5 - crater.x) ** 2 + (y + 0.5 - crater.y) ** 2) / crater.radius ** 2
          const index = y * world.width + x
          if (slope > 0) depths.set(index, Math.max(depths.get(index) ?? 0, slope * crater.depth))
        }
      }
    }
    depressions.set(craters, depths)
  }
  return depths
}

export function terrainElevationAt(world: World, cell: number): number {
  return (world.tiles[cell]?.elevation ?? 1) - (craterDepressions(world)?.get(cell) ?? 0)
}

const activeFronts = new WeakMap<number[], Set<number>>()
export function isFlooded(world: World, cell: number): boolean {
  if (!world.tsunamis?.length) return false
  for (const wave of world.tsunamis) {
    let cells = activeFronts.get(wave.front)
    if (!cells) { cells = new Set(wave.front); activeFronts.set(wave.front, cells) }
    if (cells.has(cell)) return true
  }
  return false
}

export function waveHeight(wave: TsunamiWave, step: number): number {
  return (0.18 + 0.48 * wave.charge) * (1 - 0.65 * step / waveRange(wave.charge))
}
