import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { worldCaves } from '../src/engine/caves'
import { initializeHydrology, initializeIsletStreams, nearbyDrinkSites } from '../src/engine/hydrology'
import { generateWorld } from '../src/engine/mapGenerator'
import type { Tile, World } from '../src/types/simulation'

function neighbours(world: World, cell: number): number[] {
  const x = cell % world.width, y = Math.floor(cell / world.width)
  const result: number[] = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= world.width || y + dy < 0 || y + dy >= world.height) continue
      result.push((y + dy) * world.width + x + dx)
    }
  }
  return result
}

test('sur chaque îlot favorable, une source accessible descend sans interruption jusqu’à la mer dans les deux orientations', () => {
  for (const seed of [7, 33, 42091]) {
    const world = generateWorld(seed)
    const portrait = generateWorld(seed, 'portrait')
    for (const island of ['northwest', 'southeast'] as const) {
      const course = world.tiles.flatMap((tile, cell) => tile.island === island && tile.freshwater ? [cell] : [])
      const springs = course.filter(cell => world.tiles[cell].freshwater === 'spring')
      assert.equal(springs.length, 1)
      assert.ok(course.length >= 5)
      const seen = new Set(springs), queue = [...springs]
      let coast = false
      for (const cell of queue) {
        const tile = world.tiles[cell]
        for (const next of neighbours(world, cell)) {
          const down = world.tiles[next]
          if (down.island === null && down.elevation < tile.elevation) coast = true
          if (down.island === island && down.freshwater === 'river' && down.elevation < tile.elevation && !seen.has(next)) {
            seen.add(next)
            queue.push(next)
          }
        }
      }
      assert.equal(seen.size, course.length)
      assert.ok(coast)
      const bank = neighbours(world, springs[0]).find(cell => world.tiles[cell].island === island && !world.tiles[cell].freshwater)
      assert.ok(bank !== undefined)
      const point = { x: bank % world.width + 0.5, y: Math.floor(bank / world.width) + 0.5 }
      assert.ok(nearbyDrinkSites(world, point, 2).some(site => site.kind === 'fresh_water'))
      for (const cell of course) {
        const x = cell % world.width, y = Math.floor(cell / world.width)
        assert.equal(portrait.tiles[x * portrait.width + y].freshwater, world.tiles[cell].freshwater)
      }
      assert.equal(portrait.tiles.filter(tile => tile.island === island && tile.freshwater).length, course.length)
    }
    for (const cave of worldCaves(world).filter(cave => cave.id !== 'main')) {
      for (let y = Math.floor(cave.y - cave.radius); y <= Math.floor(cave.y + cave.radius); y++) {
        for (let x = Math.floor(cave.x - cave.radius); x <= Math.floor(cave.x + cave.radius); x++) {
          if (Math.hypot(x + 0.5 - cave.x, y + 0.5 - cave.y) <= cave.radius) assert.equal(world.tiles[y * world.width + x].freshwater, undefined)
        }
      }
    }
    for (const object of world.objects ?? []) {
      if (object.location.kind !== 'ground') continue
      const { x, y } = object.location, tile = world.tiles[Math.floor(y) * world.width + Math.floor(x)]
      if (tile.island !== 'main') assert.equal(tile.freshwater, undefined)
    }
  }
})

test('un îlot plat reste sec et une ancienne sauvegarde conserve sa propre hydrologie', () => {
  const world = generateWorld(33)
  for (const tile of world.tiles) if (tile.island !== 'main') delete tile.freshwater
  delete world.hydrologyVersion
  initializeHydrology(world)
  assert.ok(world.tiles.every(tile => tile.island === 'main' || !tile.freshwater))
  const width = 13, height = 13
  const flat = { ...world, width, height, tiles: Array.from({ length: width * height }, (_, i): Tile => {
    const x = i % width, y = Math.floor(i / width)
    return x > 0 && x + 1 < width && y > 0 && y + 1 < height
      ? { biome: 'grass', island: 'northwest', elevation: 0.2 }
      : { biome: 'shallow_water', island: null, elevation: -0.1 }
  }) }
  const state = flat.randomState
  initializeIsletStreams(flat)
  assert.ok(flat.tiles.every(tile => !tile.freshwater))
  assert.equal(flat.randomState, state)
})
