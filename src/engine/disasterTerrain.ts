import type { ImpactCrater, Position, TsunamiWave, World } from '../types/simulation'

export const MAX_ASTEROIDS = 8
export const MAX_TSUNAMIS = 4
export const MAX_WAVE_RANGE = 40
export const MIN_CRATER_RADIUS = 2
export const MAX_CRATER_RADIUS = 6
export const MIN_CRATER_DEPTH = 0.12
export const MAX_CRATER_DEPTH = 0.36
export const ASTEROID_FALL_SECONDS = 1.2
export const WAVE_STEP_SECONDS = 0.25

export function cellAt(world: World, spot: Position): number {
  return spot.x >= 0 && spot.x < world.width && spot.y >= 0 && spot.y < world.height
    ? Math.floor(spot.y) * world.width + Math.floor(spot.x) : -1
}

export function seaCell(world: World, cell: number): boolean {
  const biome = world.tiles[cell]?.biome
  return biome === 'deep_water' || biome === 'shallow_water'
}

export function waveRange(charge: number): number { return 12 + Math.round((MAX_WAVE_RANGE - 12) * charge) }

const depressions = new WeakMap<ImpactCrater[], Map<number, number>>()
export function terrainElevationAt(world: World, cell: number): number {
  const land = world.tiles[cell]?.elevation ?? 1
  const craters = world.craters
  if (!craters?.length) return land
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
  return land - (depths.get(cell) ?? 0)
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
