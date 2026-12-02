import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { markBurned } from '../src/engine/burnScars'
import { addSpring } from '../src/engine/hydrology'
import { islandResources } from '../src/engine/islandResources'
import { depositMaterial } from '../src/engine/materials'
import type { MaterialKind } from '../src/types/materials'
import type { BerryKind, Resource, Tile, World } from '../src/types/simulation'

function archipelago(): World {
  return {
    seed: 1, randomState: 1, elapsedSeconds: 10, width: 15, height: 1, nextHumanId: 1, maxGeneration: 1,
    humans: [], animals: [], resources: [],
    islands: [{ id: 'main', name: 'Grand rivage', x: 2, y: 0 }, { id: 'northwest', name: 'Les Pins', x: 11, y: 0 },
      { id: 'southeast', name: 'Le Rocher', x: 14, y: 0 }],
    tiles: Array.from({ length: 15 }, (_, x): Tile => x === 9 ? { island: null, biome: 'deep_water', elevation: -1 }
      : { island: x < 9 ? 'main' : x < 14 ? 'northwest' : 'southeast', biome: 'grass', elevation: .4 }),
  }
}

function flood(world: World, cells: number[]) {
  world.tsunamis = [{ x: 9, y: 0, charge: 1, startedAt: 0, step: 1, front: cells, visited: cells }]
}

test('sources, baies mûres et sols submergés sont distingués île par île', () => {
  const world = archipelago()
  world.tiles[2].freshwater = 'river'
  world.tiles[3].freshwater = 'lake'
  assert.ok(addSpring(world, { x: 1, y: 0 }))
  assert.ok(addSpring(world, { x: 10, y: 0 }))
  function plant(x: number, kind: BerryKind, extra: Partial<Resource> = {}) {
    world.resources.push({ id: String(world.resources.length), x: x + .5, y: .5, kind, regrowthRemaining: 0, ...extra })
  }
  plant(0, 'berry_safe')
  plant(1, 'berry_safe') // source
  plant(2, 'berry_toxic') // rivière
  plant(3, 'berry_safe') // lac
  plant(4, 'berry_safe', { germinatesAt: 20 })
  plant(5, 'berry_toxic', { regrowthRemaining: 5 })
  plant(6, 'berry_toxic', { germinatesAt: 0 }) // plantule
  plant(7, 'berry_safe')
  markBurned(world, 7)
  plant(8, 'berry_toxic')
  plant(9, 'berry_toxic') // mer
  plant(11, 'berry_toxic')
  flood(world, [8, 10])
  const empty = { springs: 0, safeBerries: 0, toxicBerries: 0, branches: 0, fibres: 0, fireStones: 0 }
  assert.deepEqual(islandResources(world), [
    { ...empty, id: 'main', name: 'Grand rivage', springs: 1, safeBerries: 1 },
    { ...empty, id: 'northwest', name: 'Les Pins', toxicBerries: 1 },
    { ...empty, id: 'southeast', name: 'Le Rocher' },
  ])
  world.tsunamis = []
  assert.equal(islandResources(world)[0].toxicBerries, 1)
  assert.equal(islandResources(world)[1].springs, 1)
  assert.ok(addSpring(world, { x: 0, y: 0 }))
  assert.equal(islandResources(world)[0].springs, 2)
  assert.equal(islandResources(world)[0].safeBerries, 0)
  world.tiles = world.tiles.map(tile => ({ ...tile, freshwater: undefined }))
  assert.equal(islandResources(world)[0].springs, 0)
})

test('le stock au sol suit le déplacement des pièces libres et entières', () => {
  const world = archipelago()
  function drop(kind: MaterialKind, x: number) {
    const object = depositMaterial(world, kind, { x: x + .5, y: .5 })
    assert.ok(object)
    return object
  }
  const whole = drop('branch', 0)
  whole.wetness = 1
  drop('fiber', 0)
  drop('stone', 0)
  drop('stone', 11).parts[0].fireStone = true
  drop('branch', 1).parts[0].lit = true
  drop('fiber', 1).parts[0].fragmentOf = 'longer-stem'
  drop('branch', 2).location = { kind: 'carried', humanId: 'hunter' }
  drop('fiber', 2).location = { kind: 'carried', humanId: 'hunter', tool: 'basket' }
  drop('branch', 3).location = { kind: 'ground', x: 3.5, y: .5, tool: 'barkGuard' }
  const assembly = drop('fiber', 4)
  assembly.parts.push({ id: 'shaft', kind: 'branch', mass: .2 })
  drop('fiber', 8)
  drop('stone', 9).parts[0].fireStone = true
  flood(world, [8])
  const [main, northwest] = islandResources(world)
  assert.deepEqual([main.branches, main.fibres, main.fireStones], [1, 1, 0])
  assert.deepEqual([northwest.branches, northwest.fibres, northwest.fireStones], [0, 0, 1])
  whole.location = { kind: 'ground', x: 12.5, y: .5 }
  assert.equal(islandResources(world)[0].branches, 0)
  assert.equal(islandResources(world)[1].branches, 1)
  world.brinePools = [{ id: 'brine-1', x: 12.5, y: .5, waterKg: 4, dissolvedSaltKg: .1, capacityKg: 6 }]
  assert.equal(islandResources(world)[1].branches, 0)
  world.brinePools[0].waterKg = 0
  assert.equal(islandResources(world)[1].branches, 1)
})
