import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { initializeIslandPlants } from '../src/engine/islandPlants'
import { generateWorld } from '../src/engine/mapGenerator'
import { canHarvestBerry, harvestBerry, updateResources } from '../src/engine/systems/resourceSystem'
import type { Position, World } from '../src/types/simulation'

function patchOn(world: World, island: string) {
  return world.resources.filter(plant => world.tiles[Math.floor(plant.y) * world.width + Math.floor(plant.x)].island === island)
}

test('sur chaque îlot fertile la génération ajoute une paire de même espèce qui échange du pollen', () => {
  for (const seed of [7, 42, 319]) {
    const world = generateWorld(seed)
    const main = patchOn(world, 'main')
    assert.deepEqual(main.map(bush => bush.id), Array.from({ length: 15 }, (_, i) => `resource-${i + 1}`))
    const pairs = ['northwest', 'southeast'].map(id => patchOn(world, id))
    for (const pair of pairs) {
      assert.equal(pair.length, 2)
      const [a, b] = pair
      assert.equal(a.kind, b.kind)
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= 4 && (a.x !== b.x || a.y !== b.y))
      assert.ok(pair.every(bush => !world.tiles[Math.floor(bush.y) * world.width + Math.floor(bush.x)].freshwater))
    }
    const ids = world.resources.map(bush => bush.id), state = world.randomState
    assert.equal(new Set(ids).size, ids.length)
    initializeIslandPlants(world, 'landscape')
    assert.deepEqual(world.resources.map(plant => plant.id), ids)
    assert.equal(world.randomState, state)
    updateResources(world, 12)
    for (const [a, b] of pairs) assert.equal(a.pollination?.partnerId, b.id)
  }
})

test('le portrait transpose les emplacements des plantes fondatrices sans déplacer le stock historique', () => {
  const horizontal = generateWorld(42), vertical = generateWorld(42, 'portrait')
  assert.deepEqual(vertical.resources, horizontal.resources.map(plant => ({ ...plant, x: plant.y, y: plant.x })))
  assert.equal(horizontal.randomState, vertical.randomState)
  assert.equal(horizontal.nextResourceId, 20)
})

test('des surfaces isolées par de l’eau ou sans terre fertile ne reçoivent aucun buisson', () => {
  const h = 24, w = 24
  const isolated = Array.from({ length: 25 }, (_, i): Position => ({ x: (i % 5) * 4 + 0.5, y: Math.floor(i / 5) * 4 + 0.5 }))
  const world: World = { width: w, height: h, seed: 319, randomState: 47, islands: [], humans: [], animals: [],
    resources: [], nextHumanId: 1, maxGeneration: 1, elapsedSeconds: 0,
    tiles: Array.from({ length: w*h }, () => ({ island: null, biome: 'deep_water', elevation: -1 })) }
  for (const point of isolated) world.tiles[Math.floor(point.y) * w + Math.floor(point.x)] =
    { island: 'southeast', biome: 'grass', elevation: 0.2 }
  world.tiles[2] = { island: 'northwest', biome: 'rock', elevation: 0.7 }
  initializeIslandPlants(world, 'landscape')
  assert.equal(world.resources.length, 0)
  assert.equal(world.randomState, 47)
})

test('la rivière de la graine 42091 laisse chaque arbuste fondateur distinct et réellement récoltable dans les deux orientations', () => {
  const horizontal = generateWorld(42091), vertical = generateWorld(42091, 'portrait')
  assert.deepEqual(vertical.resources, horizontal.resources.map(plant => ({ ...plant, x: plant.y, y: plant.x })))
  for (const world of [horizontal, vertical]) {
    const occupied = new Set<number>()
    for (const plant of world.resources) {
      const cell = Math.floor(plant.y) * world.width + Math.floor(plant.x), tile = world.tiles[cell]
      assert.equal(tile.freshwater, undefined)
      assert.ok(tile.biome === 'grass' || tile.biome === 'forest')
      assert.equal(occupied.has(cell), false)
      occupied.add(cell)
      assert.ok(canHarvestBerry(world, plant), plant.id)
      const human = world.humans[0]
      Object.assign(human, { x: plant.x, y: plant.y })
      assert.equal(harvestBerry(world, human, plant.id), plant.kind)
    }
  }
})
