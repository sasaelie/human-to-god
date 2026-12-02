import type { IslandResourceStats, Tile, World } from '../types/simulation'
import { cellAt, isFlooded, seaCell } from './disasterTerrain'
import { isDryIslandTile } from './hydrology'
import { canHarvestBerry } from './systems/resourceSystem'

const springIndex = new WeakMap<Tile[], { version?: number; cells: number[] }>()

function springCells(world: World): readonly number[] {
  const cached = springIndex.get(world.tiles)
  if (cached && cached.version === world.hydrologyVersion) return cached.cells
  const cells: number[] = []
  for (let cell = 0; cell < world.tiles.length; cell++) {
    if (world.tiles[cell].freshwater === 'spring' && !seaCell(world, cell)) cells.push(cell)
  }
  springIndex.set(world.tiles, { version: world.hydrologyVersion, cells })
  return cells
}

/** Inventory of the island under each resource's current position. */
export function islandResources(world: World): IslandResourceStats[] {
  const rows = world.islands.map<IslandResourceStats>(({ id, name }) => ({
    id, name, springs: 0, safeBerries: 0, toxicBerries: 0, branches: 0, fibres: 0, fireStones: 0,
  }))
  const byIsland = new Map(rows.map(row => [row.id, row]))
  for (const cell of springCells(world)) {
    const island = world.tiles[cell].island
    const row = island && byIsland.get(island)
    if (row && !isFlooded(world, cell)) row.springs++
  }
  for (const bush of world.resources) {
    const island = world.tiles[cellAt(world, bush)]?.island
    const row = island && byIsland.get(island)
    if (row && canHarvestBerry(world, bush)) {
      if (bush.kind === 'berry_safe') row.safeBerries++
      else row.toxicBerries++
    }
  }
  for (const object of world.objects ?? []) {
    const { location, parts } = object
    if (location.kind !== 'ground' || location.tool || parts.length !== 1) continue
    const part = parts[0]
    if (part.fragmentOf) continue
    const cell = cellAt(world, location)
    const tile = world.tiles[cell]
    const row = tile?.island && byIsland.get(tile.island)
    if (!row || !isDryIslandTile(tile) || isFlooded(world, cell)) continue
    if (part.kind === 'branch' && !part.lit) row.branches++
    else if (part.kind === 'fiber') row.fibres++
    else if (part.kind === 'stone' && part.fireStone) row.fireStones++
  }
  return rows
}
