import type { IslandId, Position, Tile, World } from '../types/simulation'
import { isFlooded } from './disasterTerrain'

export const CAVE_CAPACITY = 20
const radius = 2.2
const islandIds: readonly IslandId[] = ['main', 'northwest', 'southeast']

export interface Cave extends Position {
  id: IslandId
  radius: number
  capacity: number
}

type Occupant = Position & { id: string }
type Residents = Partial<Record<IslandId, string[]>>
type Geology = { list: Cave[]; cells: Map<number, Cave> }
const maps = new WeakMap<Tile[], Geology>()

function land(tile: Tile | undefined): boolean {
  return !!tile?.island && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water'
}

// A rocky face overlooking a dry landing is preferred. The stable base terrain also works in old saves.
// Springs remain walkable. Later flooding affects the cave where it stands instead of relocating it.
function geology(world: World): Geology {
  const prior = maps.get(world.tiles)
  if (prior) return prior
  const { width, height, tiles } = world
  const best = new Map<IslandId, { cell: number; score: number }>()
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const cell = y * width + x, tile = tiles[cell]
      if (!tile.island || tile.elevation < 0.18 || !land(tile)) continue
      const below = Math.min(tiles[cell - 2].elevation, tiles[cell + 2].elevation,
        tiles[cell - 2 * width].elevation, tiles[cell + 2 * width].elevation)
      const relief = tile.elevation - below
      if (tile.biome !== 'rock' && relief < 0.055) continue
      const score = (tile.biome === 'rock' ? 1 : 0) + relief * 3 + tile.elevation
      if (score <= (best.get(tile.island)?.score ?? -Infinity)) continue
      let dry = true
      for (let dy = -2; dy <= 2 && dry; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const neighbour = tiles[cell + dy * width + dx]
          if (!land(neighbour) || neighbour.island !== tile.island) { dry = false; break }
        }
      }
      if (dry) best.set(tile.island, { cell, score })
    }
  }
  const map: Geology = { list: [], cells: new Map() }
  for (const id of islandIds) {
    const site = best.get(id)
    if (!site) continue
    const x = site.cell % width + 0.5, y = Math.floor(site.cell / width) + 0.5
    const cave = { id, x, y, radius, capacity: CAVE_CAPACITY }
    map.list.push(cave)
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) map.cells.set(site.cell + dy * width + dx, cave)
  }
  maps.set(tiles, map)
  return map
}

export function worldCaves(world: World): readonly Cave[] { return geology(world).list }

export function caveAt(world: World, x: number, y: number): Cave | undefined {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return
  const cell = Math.floor(y) * world.width + Math.floor(x)
  const cave = geology(world).cells.get(cell)
  if (cave && (x - cave.x) ** 2 + (y - cave.y) ** 2 <= radius ** 2 &&
      world.tiles[cell].freshwater !== 'river' && world.tiles[cell].freshwater !== 'lake' && !isFlooded(world, cell)) return cave
}

export function validCaveResidents(value: unknown): boolean {
  if (value === undefined) return true
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const seen = new Set<string>()
  for (const [key, ids] of Object.entries(value)) {
    if (!islandIds.some(island => island === key) || !Array.isArray(ids) || ids.length > CAVE_CAPACITY) return false
    for (const id of ids) {
      if (typeof id !== 'string' || !id || seen.has(id)) return false
      seen.add(id)
    }
  }
  return true
}

interface Census {
  at: number
  tiles: Tile[]
  assigned: Map<string, IslandId>
  residents: Residents
}
const census = new WeakMap<World, Census>()

/** Keep the places of living residents, then admit newcomers in stable world order across saves.
 * Ground objects and food share these coordinates and never occupy a living space. */
function readResidents(world: World): Census {
  const present = new Map<IslandId, Set<string>>()
  const assigned = new Map<string, IslandId>()
  const residentsByIsland: Residents = {}
  if (worldCaves(world).length) {
    const visit = (occupant: Occupant) => {
      const cave = caveAt(world, occupant.x, occupant.y)
      if (!cave) return
      let ids = present.get(cave.id)
      if (!ids) { ids = new Set(); present.set(cave.id, ids) }
      ids.add(occupant.id)
    }
    for (const human of world.humans) if (human.health > 0) visit(human)
    for (const animal of world.animals) visit(animal)
  }
  for (const id of islandIds) {
    const nearby = present.get(id)
    if (!nearby) continue
    const residents = (world.caveResidents?.[id] ?? []).filter(person => nearby.has(person))
    for (const person of residents) assigned.set(person, id)
    for (const person of nearby) {
      if (residents.length >= CAVE_CAPACITY) break
      if (assigned.has(person)) continue
      residents.push(person)
      assigned.set(person, id)
    }
    residentsByIsland[id] = residents
  }
  const result = { at: world.elapsedSeconds, tiles: world.tiles, assigned, residents: residentsByIsland }
  census.set(world, result)
  return result
}

function saveResidents(world: World, occupancy: Census): void {
  if (occupancy.assigned.size) world.caveResidents = occupancy.residents
  else delete world.caveResidents
}

export function refreshCaveResidents(world: World): void {
  saveResidents(world, readResidents(world))
}

function current(world: World): Census {
  const known = census.get(world)
  return known && known.at === world.elapsedSeconds && known.tiles === world.tiles ? known : readResidents(world)
}

export function caveOccupancy(world: World, cave: Cave): number {
  return current(world).residents[cave.id]?.length ?? 0
}

/** A newborn adds a living occupant at its actual birth site. Reading a site never reserves a place. */
export function hasRoomForNewborn(world: World, point: Position): boolean {
  const cave = caveAt(world, point.x, point.y)
  return !cave || caveOccupancy(world, cave) < cave.capacity
}

/** Read-only projection after the census. Evaluating a candidate action never claims its place. */
export function shelteredCave(world: World, being: Occupant): Cave | undefined {
  const cave = caveAt(world, being.x, being.y)
  if (!cave) return
  if (current(world).assigned.get(being.id) === cave.id || caveOccupancy(world, cave) < cave.capacity) return cave
}

export function canEnterCave(world: World, occupant: Occupant, point: Position): boolean {
  const next = caveAt(world, point.x, point.y)
  if (!next || caveAt(world, occupant.x, occupant.y)?.id === next.id) return true
  return current(world).assigned.get(occupant.id) === next.id || caveOccupancy(world, next) < next.capacity
}

/** Update only the mover, so later movements of the same tick see the last place being taken or freed. */
export function settleCaveOccupant(world: World, occupant: Occupant): void {
  const occupancy = current(world), { assigned, residents } = occupancy
  const previous = assigned.get(occupant.id)
  const next = caveAt(world, occupant.x, occupant.y)
  if (previous === next?.id) return
  if (previous) {
    const prior = residents[previous]
    const slot = prior?.indexOf(occupant.id) ?? -1
    if (prior && slot >= 0) prior.splice(slot, 1)
    assigned.delete(occupant.id)
  }
  if (next && caveOccupancy(world, next) < next.capacity) {
    const occupants = residents[next.id] ??= []
    occupants.push(occupant.id)
    assigned.set(occupant.id, next.id)
  }
  saveResidents(world, occupancy)
}

// A simplified rock interior exchanges heat slowly with outdoor air, with a temperate ground baseline.
export function caveClimateTemperature(outdoor: number): number { return 12 + 0.18 * (outdoor - 12) }
