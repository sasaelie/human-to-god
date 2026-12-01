import { isFlooded } from './disasterTerrain'
import type { ForagePatch, Position, World } from '../types/simulation'
import { isBurned } from './burnScars'
import { snowDepthAt } from './climate'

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

function edibleCell(world: World, spot: Position): number {
  if (spot.x < 0 || spot.y < 0 || spot.x >= world.width || spot.y >= world.height) return -1
  const cell = Math.floor(spot.y) * world.width + Math.floor(spot.x)
  const tile = world.tiles[cell]
  return tile.island && tile.freshwater !== 'lake' && (tile.biome === 'grass' || tile.biome === 'forest') && !isBurned(world, cell) && !isFlooded(world, cell) ? cell : -1
}

function grown(patch: ForagePatch, at: number): number {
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
  return reachableForage(world, cell, patch ? grown(patch, at) : 1)
}

export function takeForage(world: World, spot: Position, requested: number): number {
  if (!Number.isFinite(requested) || requested <= 0) return 0
  const cell = edibleCell(world, spot)
  if (cell < 0) return 0
  const index = indexOf(world), prior = index.byCell.get(cell), now = world.elapsedSeconds
  const stock = prior ? grown(prior, now) : 1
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

/** Drop fully regrown records occasionally; no growth loop for every tile or tick. */
export function pruneForage(world: World): void {
  if (!world.foragePatches?.length) return
  const index = indexOf(world)
  let keep = 0
  for (const patch of index.patches) {
    if (grown(patch, world.elapsedSeconds) === 1) index.byCell.delete(patch.cell)
    else index.patches[keep++] = patch
  }
  index.patches.length = keep
}
