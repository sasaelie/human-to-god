import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { updateBodyExposure } from '../src/engine/exposure'
import { updateFire } from '../src/engine/fireSystem'
import { nearHearth, torchHeatAt, updateHearths } from '../src/engine/hearth'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { applyMaterialAction, depositMaterial, initializeFireStones, moveGroundObject } from '../src/engine/materials'
import type { World } from '../src/types/simulation'

const spot = { x: 2.5, y: 1.5 }
const neighbor = { x: 3.5, y: 1.5 }
const nobodyMoves = () => { throw new Error('Un feu de camp ne se propage pas comme un incendie.') }

function clearing(): World {
  return { width: 10, height: 3, seed: 33, randomState: 33, elapsedSeconds: 0,
    tiles: Array.from({ length: 30 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Prairie', ...spot }], animals: [], resources: [], objects: [],
    humans: [createFounder('human-1', 'Ayla', spot, () => 0.5)], nextHumanId: 2, maxGeneration: 1,
    weatherControl: 'dry' }
}

function stone(world: World, point = spot) {
  const piece = depositMaterial(world, 'stone', point)!
  piece.parts[0].fireStone = true
  return piece
}

test('deux pierres à feu distinctes au sol et une branche sèche donnent un foyer à combustible fini', () => {
  const world = clearing()
  const a = stone(world), b = stone(world, neighbor)
  const plain = depositMaterial(world, 'stone', spot)!
  const branch = depositMaterial(world, 'branch', spot, 0.45)!
  updateHearths(world, 1)
  assert.equal(world.fires?.length ?? 0, 0)
  moveGroundObject(world, b, spot)
  branch.wetness = 1
  updateHearths(world, 1)
  assert.equal(world.fires?.length ?? 0, 0)
  branch.wetness = 0
  b.location = { kind: 'carried', humanId: world.humans[0].id }
  updateHearths(world, 1)
  assert.equal(world.fires?.length ?? 0, 0)
  applyMaterialAction(world, world.humans[0], { gesture: 'drop', targetId: b.id })
  updateHearths(world, 0)
  assert.equal(world.fires?.length ?? 0, 0)
  updateHearths(world, 1)
  const fire = world.fires?.[0]
  assert.ok(fire?.hearth)
  assert.equal(fire.fuel, 0.45)
  assert.deepEqual(world.objects, [a, b, plain])
  assert.equal(nearHearth(world, neighbor), true)
  assert.equal(nearHearth(world, { x: 6.5, y: 1.5 }), false)
  const person = world.humans[0], oldHealth = person.health
  updateFire(world, 1, nobodyMoves)
  assert.ok(person.health < oldHealth)
  assert.deepEqual(world.burnScars ?? [], [])
  Object.assign(person, neighbor)
  const after = person.health
  updateFire(world, 60, nobodyMoves)
  assert.equal(person.health, after)
  assert.ok((world.fires?.[0].fuel ?? 0) > 0)
  updateFire(world, 16, nobodyMoves)
  updateHearths(world, 1)
  assert.deepEqual(world.fires, [])
  assert.ok(Math.abs((world.emittedMatterKg ?? 0) - 0.45) < 1e-8)
})

test('la branche sur le foyer alimente le feu puis conserve sa flamme en main et au sol', () => {
  const world = clearing(), human = world.humans[0]
  stone(world)
  stone(world)
  depositMaterial(world, 'branch', spot, 0.45)
  updateHearths(world, 1)
  const branch = depositMaterial(world, 'branch', spot, 0.45)!
  updateHearths(world, 1)
  assert.equal(branch.parts[0].lit, true)
  assert.ok(world.fires && world.fires[0].fuel > 0.45)
  const mass = branch.parts[0].mass
  assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: branch.id })?.success)
  human.x = 7.5
  assert.equal(torchHeatAt(world, human), 1)
  assert.equal(torchHeatAt(world, spot), 0)
  const resumed = structuredClone(world)
  for (const copy of [world, resumed]) {
    const object = copy.objects!.find(item => item.id === branch.id)!
    const wearer = copy.humans[0]
    updateHearths(copy, 2)
    assert.ok(object.parts[0].mass < mass)
    assert.ok(applyMaterialAction(copy, wearer, { gesture: 'drop', targetId: object.id })?.success)
    wearer.x = 4.5
    assert.equal(torchHeatAt(copy, { x: 7.5, y: 1.5 }), 1)
    assert.equal(torchHeatAt(copy, wearer), 0)
  }
  assert.deepEqual(resumed, world)
  world.tiles[17].freshwater = 'river'
  updateHearths(world, 1)
  assert.equal(branch.parts[0].lit, undefined)
  assert.equal(torchHeatAt(world, { x: 7.5, y: 1.5 }), 0)
  updateHearths(resumed, 250)
  const ember = resumed.objects!.find(item => item.id === branch.id)!
  assert.equal(ember.parts[0].lit, undefined)
  assert.equal(ember.parts[0].kind, 'charcoal')
})

test('les pierres à feu utilisent le stock de pierres de chaque île et persistent sans multiplier les objets', () => {
  const world = generateWorld(43)
  const numberOfObjects = world.objects!.length
  const islands = new Set(world.objects!.filter(object => object.parts[0].fireStone).map(object =>
    world.tiles[Number(object.parts[0].sourceId!.slice(8))].island))
  assert.equal(islands.size, 3)
  delete world.fireStonesSeeded
  for (const object of world.objects!) for (const part of object.parts) delete part.fireStone
  initializeFireStones(world)
  const migrated = structuredClone(world)
  initializeFireStones(world)
  assert.deepEqual(world, migrated)
  assert.equal(world.objects!.length, numberOfObjects)
})

test('un même corps se réchauffe à côté du foyer et recommence à refroidir quand le bois est épuisé', () => {
  const world = clearing(), person = world.humans[0]
  Object.assign(person, neighbor)
  const weather = { season: 'winter', weather: 'snow', temperature: -30, windKph: 35 } as const
  const fire = { cell: Math.floor(spot.y) * world.width + Math.floor(spot.x), fuel: 0.3, intensity: 1, hearth: true } as const
  const sample = (burning: boolean) => {
    world.fires = burning ? [{ ...fire }] : []
    person.thermalLoad = -28
    person.wetness = 35
    updateBodyExposure(world, person, weather, 4)
    return person.thermalLoad
  }
  assert.ok(sample(true) > -28)
  assert.ok(sample(false) < -28)
})
