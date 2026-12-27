import { worldCaves } from './caves'
import { CONTACT_LIMIT, HYDRATION } from './constants'
import { isFlooded } from './disasterTerrain'
import type { IslandId, Position, Tile, WaterKind, World } from '../types/simulation'
import { approachContact, traversableFraction } from './terrainMovement'
import { canSeeAcrossRelief } from './sight'

const offsets = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const
const ocean = (tile: Tile) => tile.biome === 'shallow_water' || tile.biome === 'deep_water'
const mainLand = (tile: Tile) => tile.island === 'main' && !ocean(tile)
const walkable = (tile: Tile) => tile.biome !== 'deep_water' && tile.freshwater !== 'lake'

export function isDryIslandTile(tile: Tile | undefined): boolean {
  return tile !== undefined && tile.island !== null && !ocean(tile) && !tile.freshwater
}

export { isExposedGround } from './groundSurface'

function variation(index: number, seed: number): number {
  let value = Math.imul(index ^ seed, 0x85ebca6b)
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35)
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296
}

function growLake(world: World, courses: number[][], canonical: (index: number) => number, protectedGround?: ReadonlySet<number>): void {
  const { width, height, tiles, seed } = world
  const occupied = new Set(protectedGround)
  for (const group of [world.humans, world.animals, world.resources]) {
    for (const entity of group) occupied.add(Math.floor(entity.y) * width + Math.floor(entity.x))
  }
  // Widen a gently sloping reach of a stream. Prefer enough open ground on each bank.
  let best = -Infinity
  let centre = -1
  let downstream = -1
  for (const course of courses) {
    for (let i = 3; i < course.length - 4; i++) {
      const cell = course[i]
      if (occupied.has(cell) || tiles[cell].freshwater === 'spring') continue
      const slope = tiles[course[i - 1]].elevation - tiles[course[i + 1]].elevation
      let crowding = 0
      const x = cell % width, y = Math.floor(cell / width)
      for (let ny = Math.max(0, y - 3); ny <= Math.min(height - 1, y + 3); ny++) {
        for (let nx = Math.max(0, x - 3); nx <= Math.min(width - 1, x + 3); nx++) {
          if (occupied.has(ny * width + nx)) crowding += Math.max(0, 16 - ((nx - x) ** 2 + (ny - y) ** 2))
        }
      }
      const score = -Math.abs(i / course.length - 0.57) - slope * 4 - crowding * 0.06
      if (score > best) { best = score; centre = cell; downstream = course[i + 1] }
    }
  }
  if (centre < 0) return
  const cx = centre % width, cy = Math.floor(centre / width)
  const dx = downstream % width - cx, dy = Math.floor(downstream / width) - cy
  const length = Math.hypot(dx, dy)
  const ux = dx / length, uy = dy / length
  const phase = variation(canonical(centre), seed ^ 0x19bf3e21) * Math.PI * 2
  const waterline = tiles[centre].elevation + 0.052
  const queue = [centre]
  const visited = new Set(queue)
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i], x = cell % width, y = Math.floor(cell / width)
    if (!mainLand(tiles[cell]) || occupied.has(cell) || tiles[cell].freshwater === 'spring' ||
        tiles[cell].elevation > waterline) continue
    const along = ((x - cx) * ux + (y - cy) * uy) / 4.7
    const across = ((y - cy) * ux - (x - cx) * uy) * (width < height ? -1 : 1) / 2.8
    if (Math.hypot(along, across) > 1 + 0.13 * Math.sin(3 * Math.atan2(across, along) + phase)) continue
    tiles[cell] = { ...tiles[cell], freshwater: 'lake' }
    // Four-way flooding avoids isolated pools beyond an occupied cell or a ridge.
    for (let d = 0; d < offsets.length; d += 2) {
      const nx = x + offsets[d][0], ny = y + offsets[d][1], next = ny * width + nx
      if (nx < 0 || nx >= width || ny < 0 || ny >= height || visited.has(next)) continue
      visited.add(next)
      queue.push(next)
    }
  }
}

/** Generate a watershed without consuming simulation randomness or covering protected sites. */
export function initializeHydrology(world: World, protectedGround?: ReadonlySet<number>): void {
  if (world.hydrologyVersion !== undefined) return
  world.hydrologyVersion = 1
  const { tiles } = world
  const land: number[] = []
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].freshwater) return
    if (mainLand(tiles[i]) && !protectedGround?.has(i)) land.push(i)
  }
  if (land.length < 64) return

  carveCourses(world, land, 2, 9, true, protectedGround)
}

/** Called only when generating new terrain. A small islet needs a continuous streambed
 * with at least four downhill steps to a coastal cell to support an inland source. */
export function initializeIsletStreams(world: World): void {
  const { tiles, width } = world
  const caves = worldCaves(world)
  const islands = new Map<IslandId, number[]>()
  const wet = new Set<IslandId>()
  for (let cell = 0; cell < tiles.length; cell++) {
    const tile = tiles[cell], island = tile.island
    if (!island || island === 'main' || ocean(tile)) continue
    if (tile.freshwater) wet.add(island)
    const x = cell % width + 0.5, y = Math.floor(cell / width) + 0.5
    if (caves.some(cave => cave.id === island && (x - cave.x) ** 2 + (y - cave.y) ** 2 <= cave.radius ** 2)) continue
    const land = islands.get(island)
    if (land) land.push(cell)
    else islands.set(island, [cell])
  }
  for (const [island, land] of islands) {
    if (!wet.has(island)) carveCourses(world, land, 1, 5, false)
  }
  indexes.delete(world)
}

function carveCourses(world: World, land: number[], count: number, minRun: number, lake: boolean,
  protectedGround?: ReadonlySet<number>): void {
  const { width, height, tiles, seed } = world
  // Canonical axes give a portrait world the identical transposed watershed.
  const portrait = width < height
  const canonical = (cell: number) => portrait ? (cell % width) * height + Math.floor(cell / width) : cell
  land.sort((a, b) => tiles[a].elevation - tiles[b].elevation || canonical(a) - canonical(b))
  const outlet = -1, closed = -2
  const flow = new Int32Array(tiles.length).fill(closed)
  const run = new Uint32Array(tiles.length)
  // Only accept a downhill neighbour already proven to drain to the sea. This avoids
  // both cycles and channels that disappear into a noise-induced local minimum.
  for (const cell of land) {
    const x = cell % width, y = Math.floor(cell / width)
    let steepest = 0
    for (const [a, b] of offsets) {
      const nx = x + (portrait ? b : a), ny = y + (portrait ? a : b)
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
      const next = ny * width + nx
      if (ocean(tiles[next])) { flow[cell] = outlet; run[cell] = 1; break }
      if (flow[next] === closed) continue
      const slope = (tiles[cell].elevation - tiles[next].elevation) * (a && b ? Math.SQRT1_2 : 1)
      if (slope > steepest) {
        steepest = slope
        flow[cell] = next
        run[cell] = 1 + run[next]
      }
    }
  }

  const courses: number[][] = []
  for (let n = 0; n < count; n++) {
    let spring = -1, best = -Infinity
    const first = courses[0]?.[0]
    for (const cell of land) {
      if (run[cell] < minRun || tiles[cell].freshwater) continue
      const separation = first === undefined ? 0
        : Math.hypot(cell % width - first % width, Math.floor(cell / width) - Math.floor(first / width))
      if (first !== undefined && separation < 12) continue
      const score = Math.min(60, run[cell]) + 13 * tiles[cell].elevation + Math.min(50, separation) * 0.65
        + 7 * variation(canonical(cell), seed ^ 0xc41d70a1)
      if (score > best) { best = score; spring = cell }
    }
    if (spring < 0) break
    const course: number[] = []
    for (let cell = spring; cell !== outlet; cell = flow[cell]) {
      course.push(cell)
      if (!tiles[cell].freshwater) tiles[cell] = { ...tiles[cell], freshwater: cell === spring ? 'spring' : 'river' }
    }
    courses.push(course)
  }
  if (lake) growLake(world, courses, canonical, protectedGround)
}

export function addSpring(world: World, point: Position): boolean {
  const x = Math.floor(point.x), y = Math.floor(point.y)
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= world.width || y >= world.height) return false
  const index = y * world.width + x
  // A spring may feed a coastal pool at its outlet, but a passing wave obscures that site.
  if (!isDryIslandTile(world.tiles[index]) || isFlooded(world, index)) return false
  const previous = world.hydrologyVersion
  world.tiles[index] = { ...world.tiles[index], freshwater: 'spring' }
  world.hydrologyVersion = (previous ?? 0) + 1
  const cached = indexes.get(world)
  if (cached && cached.version === previous && cached.tiles === world.tiles) {
    cached.bins[binAt(cached.cols, x, y)].push({ kind: 'fresh_water', x: x + 0.5, y: y + 0.5 })
    cached.version = world.hydrologyVersion
  }
  return true
}

export interface DrinkSite extends Position {
  kind: WaterKind
  directPathBlocked?: true
  /** Accessible point on the visible approach from this observer, within reach of the water. */
  contact?: Position
}
const span = 8
const binAt = (cols: number, x: number, y: number) => Math.floor(y / span) * cols + Math.floor(x / span)
interface WaterIndex {
  tiles: Tile[]
  version: number | undefined
  cols: number
  rows: number
  bins: DrinkSite[][]
}
const indexes = new WeakMap<World, WaterIndex>()

function indexFor(world: World): WaterIndex {
  const known = indexes.get(world)
  if (known && known.tiles === world.tiles && known.version === world.hydrologyVersion) return known
  const { width, height, tiles } = world
  const cols = Math.ceil(width / span), rows = Math.ceil(height / span)
  const bins: DrinkSite[][] = Array.from({ length: cols * rows }, () => [])
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i], x = i % width, y = Math.floor(i / width)
    if (!tile.freshwater && !ocean(tile)) continue
    if (tile.biome === 'deep_water') {
      const hasBank = (x > 0 && walkable(tiles[i - 1])) || (x + 1 < width && walkable(tiles[i + 1])) ||
        (y > 0 && walkable(tiles[i - width])) || (y + 1 < height && walkable(tiles[i + width]))
      if (!hasBank) continue
    }
    bins[binAt(cols, x, y)].push({ kind: tile.freshwater ? 'fresh_water' : 'salt_water', x: x + 0.5, y: y + 0.5 })
  }
  const index = { tiles, version: world.hydrologyVersion, cols, rows, bins }
  indexes.set(world, index)
  return index
}

// The wave replaces its front on every advance. Index only the dry-land cells reached by that front.
const waveDrinkSites = new WeakMap<number[], Map<number, number[]>>()

function waveBins(world: World, front: number[], cols: number): Map<number, number[]> {
  const known = waveDrinkSites.get(front)
  if (known) return known
  const bins = new Map<number, number[]>()
  for (const cell of front) {
    if (ocean(world.tiles[cell])) continue
    const key = binAt(cols, cell % world.width, Math.floor(cell / world.width))
    const local = bins.get(key)
    if (local) local.push(cell)
    else bins.set(key, [cell])
  }
  waveDrinkSites.set(front, bins)
  return bins
}

interface RankedSite { site: DrinkSite; squared: number }

const bankSize = 4
const distantBankLimit = 12

// A lake's interior is visible, but has no shore from which to drink.
function besideLand(world: World, col: number, row: number): boolean {
  const cell = row * world.width + col
  return (col > 0 && walkable(world.tiles[cell - 1])) ||
    (col + 1 < world.width && walkable(world.tiles[cell + 1])) ||
    (row > 0 && walkable(world.tiles[cell - world.width])) ||
    (row + 1 < world.height && walkable(world.tiles[cell + world.width]))
}

/** Cover different directions before filling the remaining places with the nearest bank alternatives. */
function distantBanks(candidates: Map<number, RankedSite>, position: Position): DrinkSite[] {
  const ranked = [...candidates.values()].sort((a, b) => a.squared - b.squared ||
    a.site.y - b.site.y || a.site.x - b.site.x)
  if (ranked.length <= distantBankLimit) return ranked.map(entry => entry.site)
  const directions = new Set<number>()
  const picked = new Set<RankedSite>()
  for (const entry of ranked) {
    const angle = Math.atan2(entry.site.y - position.y, entry.site.x - position.x)
    const sector = (Math.round(angle / (Math.PI / 4)) + 8) % 8
    if (directions.has(sector)) continue
    directions.add(sector)
    picked.add(entry)
  }
  for (const entry of ranked) {
    if (picked.size >= distantBankLimit) break
    picked.add(entry)
  }
  return ranked.filter(entry => picked.has(entry)).map(entry => entry.site)
}

function observeDrinkSite(world: World, position: Position, site: DrinkSite, canApproach: (tile: Tile) => boolean): DrinkSite | undefined {
  if (!canSeeAcrossRelief(world, position, site)) return
  const dx = site.x - position.x, dy = site.y - position.y
  const tile = world.tiles[Math.floor(site.y) * world.width + Math.floor(site.x)]
  // The straight approach may end at the bank, even when the centre of the water is impassable.
  const edge = walkable(tile) ? 1 : Math.max(0, 1 - 0.500001 / Math.max(Math.abs(dx), Math.abs(dy)))
  const bank = { x: position.x + dx * edge, y: position.y + dy * edge }
  if (traversableFraction(world, position, bank, canApproach) !== 1) return { ...site, directPathBlocked: true }
  const range = Math.hypot(dx, dy)
  if (range <= CONTACT_LIMIT.water) return site
  return { ...site, contact: approachContact(position, site, HYDRATION.drinkRadius) }
}

/** Re-read exactly the chosen cell, independently of other, possibly nearer water. */
export function drinkSiteAt(world: World, position: Position, kind: WaterKind, x: number, y: number, radius: number): DrinkSite | undefined {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height || !Number.isInteger(x) || !Number.isInteger(y)) return
  const cell = y * world.width + x, flooded = isFlooded(world, cell)
  const source = { x: x + 0.5, y: y + 0.5, kind }
  if (Math.hypot(source.x - position.x, source.y - position.y) > radius) return
  // The same nearest-bank candidates as perception, with a special case for active seawater inland.
  if (flooded) {
    if (kind !== 'salt_water') return
  } else {
    const tile = world.tiles[cell]
    if (kind === 'fresh_water' ? !tile.freshwater : !ocean(tile) || tile.freshwater) return
    if (tile.biome === 'deep_water' && !besideLand(world, x, y)) return
  }
  return observeDrinkSite(world, position, source, walkable)
}

/** The usual perception reports the nearest accessible water of each kind. An illuminated observer
 * also compares distinct visible banks. All nearby contacts remain addressable by their cell ID. */
export function nearbyDrinkSites(world: World, position: Position, radius: number,
  canApproach: (tile: Tile) => boolean = walkable, allFresh = false): DrinkSite[] {
  if (!Number.isFinite(radius) || radius < 0 || !Number.isFinite(position.x) || !Number.isFinite(position.y) ||
      position.x < 0 || position.x >= world.width || position.y < 0 || position.y >= world.height) return []
  const index = indexFor(world)
  const minX = Math.max(0, Math.floor((position.x - radius) / span))
  const maxX = Math.min(index.cols - 1, Math.floor((position.x + radius) / span))
  const minY = Math.max(0, Math.floor((position.y - radius) / span))
  const maxY = Math.min(index.rows - 1, Math.floor((position.y + radius) / span))
  const sites: Partial<Record<WaterKind, RankedSite>> = {}
  const banks = allFresh ? new Map<number, RankedSite>() : undefined
  const contacts: DrinkSite[] = []
  const bankColumns = Math.ceil(world.width / bankSize)
  const drinkRangeSquared = CONTACT_LIMIT.water ** 2
  const limit = radius * radius
  const consider = (site: DrinkSite) => {
    const dx = site.x - position.x, dy = site.y - position.y, squared = dx * dx + dy * dy
    if (squared > limit) return
    const alternatives = site.kind === 'fresh_water' ? banks : undefined
    const prior = sites[site.kind]
    if (!alternatives && prior && !prior.site.directPathBlocked && squared > prior.squared) return
    const col = Math.floor(site.x), row = Math.floor(site.y)
    const cell = row * world.width + col
    const tile = world.tiles[cell]
    if (alternatives && tile.freshwater === 'lake' && !besideLand(world, col, row)) return
    // Springs are separate landmarks. Adjacent water tiles describe a stretch of bank.
    let key = 0
    if (alternatives && squared > drinkRangeSquared) {
      const area = tile.freshwater === 'spring' ? -cell - 1 : Math.floor(row / bankSize) * bankColumns + Math.floor(col / bankSize)
      key = 2 * area
      if ((alternatives.get(key)?.squared ?? Infinity) < squared && (alternatives.get(key + 1)?.squared ?? Infinity) < squared) return
    }
    const visible = observeDrinkSite(world, position, site, canApproach)
    if (!visible) return
    const direct = !visible.directPathBlocked
    if (alternatives) {
      if (squared <= drinkRangeSquared) contacts.push({ ...visible })
      else {
        const bankKey = direct ? key : key + 1
        if (squared < (alternatives.get(bankKey)?.squared ?? Infinity)) alternatives.set(bankKey, { site: { ...visible }, squared })
      }
    } else if (direct || !prior || (prior.site.directPathBlocked && squared <= prior.squared)) {
      sites[site.kind] = { site: visible, squared }
    }
  }
  for (let by = minY; by <= maxY; by++) {
    for (let bx = minX; bx <= maxX; bx++) {
      for (const site of index.bins[by * index.cols + bx]) {
        if (site.kind === 'fresh_water' && isFlooded(world, Math.floor(site.y) * world.width + Math.floor(site.x))) continue
        consider(site)
      }
    }
  }
  // Saline inundation temporarily masks springs and makes flooded low ground a water site.
  if (world.tsunamis?.length) {
    const candidates: number[] = []
    for (const wave of world.tsunamis) {
      const bins = waveBins(world, wave.front, index.cols)
      for (let by = minY; by <= maxY; by++) {
        for (let bx = minX; bx <= maxX; bx++) {
          const local = bins.get(by * index.cols + bx)
          if (local) candidates.push(...local)
        }
      }
    }
    // Preserve row-major tie order when different fronts or bins reach equally near sites.
    candidates.sort((a, b) => a - b)
    for (let i = 0; i < candidates.length; i++) {
      const cell = candidates[i]
      if (cell !== candidates[i - 1]) consider({ kind: 'salt_water', x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 })
    }
  }
  const result: DrinkSite[] = contacts
  if (banks) result.push(...distantBanks(banks, position))
  if (sites.fresh_water) result.push({ ...sites.fresh_water.site })
  if (sites.salt_water) result.push({ ...sites.salt_water.site })
  return result
}
