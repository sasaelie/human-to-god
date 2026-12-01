import type { World } from '../types/simulation'

const scarCache = new WeakMap<World, { source?: number[]; revision?: number; cells: Set<number> }>()

function scarIndex(world: World) {
  let index = scarCache.get(world)
  if (!index || index.source !== world.burnScars || index.revision !== world.burnRevision) {
    index = { source: world.burnScars, revision: world.burnRevision, cells: new Set(world.burnScars) }
    scarCache.set(world, index)
  }
  return index
}

export function isBurned(world: World, cell: number): boolean {
  return !!world.burnScars?.length && scarIndex(world).cells.has(cell)
}

export function markBurned(world: World, cell: number): boolean {
  const index = scarIndex(world)
  if (index.cells.has(cell)) return false
  const scars = world.burnScars ??= []
  scars.push(cell)
  world.burnRevision = (world.burnRevision ?? 0) + 1
  index.cells.add(cell)
  index.source = scars
  index.revision = world.burnRevision
  return true
}
