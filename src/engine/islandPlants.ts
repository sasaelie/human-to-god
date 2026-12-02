import type { BerryKind, IslandId, Position, World } from '../types/simulation'
import { isBurned } from './burnScars'
import { nextSerial } from './entityIds'
import { isDryIslandTile } from './hydrology'
import { SeededRandom } from './random'
import { traversableFraction } from './terrainMovement'

const offsets = [[3, 0], [0, 3], [2, 2], [-2, 2], [-3, 0], [0, -3], [-2, -2], [2, -2]] as const
const islets = ['northwest', 'southeast'] as const
type Islet = typeof islets[number]
type Pair = [Position, Position]

/** New-world founders only. A compatible pair can exchange pollen on the same dry bank. */
export function initializeIslandPlants(world: World, layout: 'landscape' | 'portrait'): void {
  const present = new Set(world.resources.map(plant => world.tiles[Math.floor(plant.y) * world.width + Math.floor(plant.x)].island))
  const random = new SeededRandom(world.seed ^ 0x4ea92d11).next
  const portrait = layout === 'portrait'
  const columns = portrait ? world.height : world.width, rows = portrait ? world.width : world.height
  const index = (col: number, row: number) => portrait ? col * world.width + row : row * world.width + col
  const position = (col: number, row: number): Position => portrait ? { x: row + 0.5, y: col + 0.5 } : { x: col + 0.5, y: row + 0.5 }
  const suitable = (cell: number, island: IslandId) => {
    const tile = world.tiles[cell]
    return tile?.island === island && (tile.biome === 'grass' || tile.biome === 'forest') && !tile.freshwater && !isBurned(world, cell)
  }
  const cellOf = (point: Position) => Math.floor(point.y) * world.width + Math.floor(point.x)
  // The main founders predate the watershed. Move only those whose original ground was flooded.
  const flooded = world.resources.filter(plant => !isDryIslandTile(world.tiles[cellOf(plant)]))
  if (flooded.length) {
    const occupied = new Set([...world.humans, ...world.animals, ...world.resources].map(cellOf))
    for (const plant of flooded) {
      const island = world.tiles[cellOf(plant)]?.island
      if (!island) continue
      let nearest: Position | undefined, best = Infinity
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < columns; col++) {
          const cell = index(col, row)
          if (occupied.has(cell) || !suitable(cell, island)) continue
          const point = position(col, row), distance = (point.x - plant.x) ** 2 + (point.y - plant.y) ** 2
          if (distance < best) { best = distance; nearest = point }
        }
      }
      if (!nearest) continue
      Object.assign(plant, nearest)
      occupied.add(cellOf(nearest))
    }
  }
  const pairs = new Map<Islet, Pair>()
  const area = { northwest: 0, southeast: 0 }, viable = { northwest: 0, southeast: 0 }
  // Sample complete pairs in the same geographic order in both map orientations.
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const cell = index(col, row), island = world.tiles[cell].island
      if (!island || island === 'main' || present.has(island) || !suitable(cell, island)) continue
      area[island]++
      const from = position(col, row), phase = Math.floor(random() * offsets.length)
      for (let i = 0; i < offsets.length; i++) {
        const [dx, dy] = offsets[(phase + i) % offsets.length], x = col + dx, y = row + dy
        if (x < 0 || y < 0 || x >= columns || y >= rows || !suitable(index(x, y), island)) continue
        const to = position(x, y)
        if (traversableFraction(world, from, to, tile => tile.island === island && isDryIslandTile(tile)) !== 1) continue
        if (random() * ++viable[island] < 1) pairs.set(island, [from, to])
        break
      }
    }
  }
  let serial = nextSerial(world.resources, 'resource-', world.nextResourceId)
  for (const id of islets) {
    const pair = pairs.get(id)
    // The existing wild shrub population limit is one shrub per ten suitable cells (rounded up).
    if (!pair || area[id] <= 20) continue
    const kind: BerryKind = random() < 2 / 3 ? 'berry_safe' : 'berry_toxic'
    for (const point of pair) world.resources.push({ id: `resource-${serial++}`, kind, ...point, regrowthRemaining: 0 })
    world.nextResourceId = serial
  }
}
