import type { Tile, World } from '../types/simulation'
import { cellAt, isFlooded } from './disasterTerrain'

type SurfaceWater = 'sea' | 'wave' | 'pool' | NonNullable<Tile['freshwater']>

/** Water in contact with the surface. The outlet of a spring alone does not immerse a body. */
export function surfaceWaterAt(world: World, cell: number): SurfaceWater | undefined {
  const tile = world.tiles[cell]
  if (!tile) return
  if (isFlooded(world, cell)) return 'wave'
  if (tile.biome === 'deep_water' || tile.biome === 'shallow_water') return 'sea'
  if (world.brinePools?.some(pool => pool.waterKg > 0 && cellAt(world, pool) === cell)) return 'pool'
  return tile.freshwater
}

export function isImmersedGround(world: World, cell: number): boolean {
  const water = surfaceWaterAt(world, cell)
  return water !== undefined && water !== 'spring'
}

export function isExposedGround(world: World, cell: number): boolean {
  return !!world.tiles[cell]?.island && surfaceWaterAt(world, cell) === undefined
}
