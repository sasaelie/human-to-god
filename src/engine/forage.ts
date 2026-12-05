import { isFlooded } from './disasterTerrain'
import type { ForagePatch, Position, World } from '../types/simulation'
import { isBurned } from './burnScars'
import { snowDepthAt, soilMoistureAt } from './climate'

const growthPerSecond = 0.003
interface ForageIndex { patches: ForagePatch[]; byCell: Map<number, ForagePatch> }
const indexes = new WeakMap<World, ForageIndex>()

function indexOf(world: World): ForageIndex {
  const prior = indexes.get(world)
  if (prior && prior.patches === world.foragePatches) return prior
  const patches = world.foragePatches ??= []
  const index = { patches, byCell: new Map(patches.map(patch => [patch.cell, patch])) }
  indexes.set(world, index)
  return index
}

function supportsForage(world: World, cell: number): boolean {
  const tile = world.tiles[cell]
  return !!tile.island && tile.freshwater !== 'lake' && (tile.biome === 'grass' || tile.biome === 'forest') && !isBurned(world, cell) && !isFlooded(world, cell)
}

function edibleCell(world: World, spot: Position): number {
  if (spot.x < 0 || spot.y < 0 || spot.x >= world.width || spot.y >= world.height) return -1
  const cell = Math.floor(spot.y) * world.width + Math.floor(spot.x)
  return supportsForage(world, cell) ? cell : -1
}

// Earlier saves only recorded the last harvest. Settle their accrued stock under
// the old rule up to the saved clock; subsequent ticks account for moisture explicitly.
function savedStock(patch: ForagePatch, at: number): number {
  return Math.min(1, patch.remaining + Math.max(0, at - patch.at) * growthPerSecond)
}

// Snow hides the lower stems without consuming them. The stock resurfaces as it melts.
function reachableForage(world: World, cell: number, stock: number): number {
  const buried = Math.min(1, snowDepthAt(world, cell) / 18)
  return Math.max(0, stock - buried)
}

/** The unstored state is one full patch. A reading never changes the world. */
export function availableForage(world: World, spot: Position, at = world.elapsedSeconds): number {
  const cell = edibleCell(world, spot)
  if (cell < 0) return 0
  const patch = world.foragePatches && indexOf(world).byCell.get(cell)
  return reachableForage(world, cell, patch ? savedStock(patch, Math.min(at, world.elapsedSeconds)) : 1)
}

export function takeForage(world: World, spot: Position, requested: number): number {
  if (!Number.isFinite(requested) || requested <= 0) return 0
  const cell = edibleCell(world, spot)
  if (cell < 0) return 0
  const index = indexOf(world), prior = index.byCell.get(cell), now = world.elapsedSeconds
  const stock = prior ? savedStock(prior, now) : 1
  const taken = Math.min(requested, reachableForage(world, cell, stock))
  if (!taken) return 0
  if (prior) {
    prior.remaining = stock - taken
    prior.at = now
  } else {
    const patch = { cell, remaining: 1 - taken, at: now }
    index.patches.push(patch)
    index.byCell.set(cell, patch)
  }
  return taken
}

/** Integrate just this interval and only on previously grazed patches. Snow hides stock separately. */
export function advanceForage(world: World, until: number): void {
  const now = world.elapsedSeconds
  if (!world.foragePatches?.length || !Number.isFinite(until) || until < now) return
  const index = indexOf(world)
  let keep = 0
  for (const patch of index.patches) {
    const stock = savedStock(patch, now)
    const duration = Math.max(0, until - Math.max(now, patch.at))
    const growth = duration > 0 && supportsForage(world, patch.cell)
      ? duration * growthPerSecond * soilMoistureAt(world, patch.cell) : 0
    patch.remaining = Math.min(1, stock + growth)
    patch.at = Math.max(patch.at, until)
    if (patch.remaining === 1) index.byCell.delete(patch.cell)
    else index.patches[keep++] = patch
  }
  index.patches.length = keep
}

export function pruneForage(world: World): void {
  advanceForage(world, world.elapsedSeconds)
}
