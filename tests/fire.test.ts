import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { climateOf, SEASON_SECONDS } from '../src/engine/climate'
import { TICK_SECONDS } from '../src/engine/constants'
import { isBurned, updateFire } from '../src/engine/fireSystem'
import { applyGodPower } from '../src/engine/godPowers'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import type { Tile, World } from '../src/types/simulation'

function clearing(side = 9): World {
  const world = generateWorld(42)
  world.width = world.height = side
  world.tiles = Array.from({ length: side * side }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 }))
  world.humans.length = 1
  Object.assign(world.humans[0], { x: 2.5, y: 1.5 })
  world.animals = []
  world.resources = []
  world.weatherControl = 'dry'
  return world
}

function strike(world: World, x: number, y: number) {
  return applyGodPower(world, { power: 'smite', point: { x, y }, radius: 0, terrainOnly: true }, () => 0)
}

function advanceFire(world: World, seconds: number, random: () => number) {
  for (let tick = 0; tick < Math.round(seconds / TICK_SECONDS); tick++) {
    updateFire(world, TICK_SECONDS, random)
    world.elapsedSeconds += TICK_SECONDS
  }
}

const noRoll = () => { throw new Error('Un tirage aléatoire inattendu a été effectué.') }

test('la foudre touche la surface visée sans enflammer les eaux ni le sol minéral nu', () => {
  const world = clearing()
  const tiles: Tile[] = [
    { biome: 'deep_water', island: null, elevation: -1 }, { biome: 'shallow_water', island: null, elevation: -0.1 },
    { biome: 'rock', island: 'northwest', elevation: 0.8 }, { biome: 'sand', island: 'main', elevation: 0.05 },
    ...(['spring', 'lake', 'river'] as const).map(freshwater => ({ biome: 'grass' as const, island: 'main' as const, elevation: 0.3, freshwater })),
  ]
  for (const [i, tile] of tiles.entries()) {
    world.tiles[i] = tile
    const point = { x: i + 0.5, y: 0.5 }
    assert.deepEqual(strike(world, point.x, point.y).event, { kind: 'lightning', from: point })
  }
  const offshore = { x: -0.4, y: 1.5 }
  const hit = applyGodPower(world, { power: 'smite', point: offshore, radius: 100 }, noRoll)
  assert.deepEqual(hit.event, { kind: 'lightning', from: offshore })
  assert.equal(world.humans.length, 1)
  assert.equal(strike(world, Infinity, 1).ok, false)
  assert.equal(world.fires?.length ?? 0, 0)
  updateFire(world, 10, noRoll)
  world.tiles[world.width] = { biome: 'forest', island: 'southeast', elevation: 0.4 }
  assert.ok(strike(world, 0.5, 1.5).ok)
  assert.ok(isBurned(world, world.width))
})

test('le feu sec se propage de proche en proche, consume les plantes et s’arrête devant une trouée', () => {
  const world = clearing()
  world.humans = []
  const soil: Tile = { biome: 'rock', island: 'main', elevation: 0.8 }
  world.tiles.fill(soil)
  const row = 2 * world.width
  for (const x of [1, 2, 3, 5]) world.tiles[row + x] = { biome: 'forest', island: 'main', elevation: 0.4 }
  world.resources.push({ kind: 'berry_safe', x: 2.5, y: 2.5, id: 'resource-29', regrowthRemaining: 3 })
  strike(world, 1.5, 2.5)
  assert.ok(isBurned(world, row + 1))
  assert.equal(isBurned(world, row + 2), false)
  advanceFire(world, 30, () => 0)
  assert.deepEqual(world.burnScars, [row + 1, row + 2, row + 3])
  assert.equal(world.burnRevision, 3)
  assert.deepEqual(world.fires, [])
  assert.deepEqual(world.resources, [])
  assert.ok(world.journal?.some(e => e.category === 'nature' && e.message.includes('propagé')))
  assert.ok(world.journal?.some(e => e.category === 'nature' && e.message.includes('éteint')))
  strike(world, 1.5, 2.5)
  assert.deepEqual(world.fires, [], 'la végétation brûlée ne fournit pas un nouveau combustible')
})

test('viser le sol épargne les silhouettes au moment du coup mais le feu peut blesser leurs occupants', () => {
  const world = clearing()
  const human = world.humans[0]
  world.animals.push({ kind: 'prey', species: 'deer', x: human.x, y: human.y, id: 'animal-12' })
  world.resources.push({ kind: 'berry_safe', x: human.x, y: human.y, id: 'resource-22', regrowthRemaining: 0 })
  strike(world, human.x, human.y)
  assert.equal(human.health, 100)
  assert.equal(world.animals.length, 1)
  advanceFire(world, 2, () => 0.99)
  assert.ok(human.health > 0 && human.health < 100)
  assert.equal(world.animals.length, 1)
  assert.equal(world.animals[0].health, human.health, 'un seuil de propagation ne tue pas un animal sain')
  assert.equal(world.resources.length, 0)
  assert.ok(human.spatialMemory.some(memory => memory.kind === 'danger'))
  assert.equal(human.logs.filter(message => message.includes('flammes')).length, 1)
  assert.equal(world.journal?.filter(entry => entry.humanId === human.id && entry.message.includes('flammes')).length, 1)
})

test('la pluie et la neige étouffent les foyers sans propagation, une source les éteint aussi en pause', () => {
  for (const [at, weather] of [[1.5 * SEASON_SECONDS, 'rain'], [3.5 * SEASON_SECONDS, 'snow']] as const) {
    const world = clearing()
    world.elapsedSeconds = at
    const engine = new SimulationEngine(world)
    engine.setSpeed(0)
    strike(world, 5.5, 5.5)
    const intensity = world.fires![0].intensity
    assert.ok(engine.usePower({ power: 'weather', mode: 'wet' }).ok)
    assert.equal(climateOf(world).weather, weather)
    updateFire(world, TICK_SECONDS, noRoll)
    assert.ok(world.fires![0].intensity < intensity)
    advanceFire(world, 2, noRoll)
    assert.equal(world.fires!.length, 0)
    assert.equal(world.burnScars!.length, 1)
    engine.usePower({ power: 'weather', mode: 'dry' })
    strike(world, 6.5, 5.5)
    assert.equal(world.fires!.length, 1)
    assert.ok(engine.usePower({ power: 'spawn_spring', point: { x: 6.5, y: 5.5 }, radius: 0 }).ok)
    assert.equal(world.fires!.length, 0)
    assert.equal(engine.speed, 0)
    assert.ok(engine.usePower({ power: 'weather', mode: 'natural' }).ok)
    assert.equal(world.weatherControl, 'natural')
  }
})

test('un feu actif repris depuis un instantané retrouve les mêmes flammes, cicatrices et tirages', () => {
  const world = clearing()
  const live = new SimulationEngine(world)
  live.setSpeed(3)
  strike(world, 5.5, 5.5)
  live.advance(0.137)
  const replay = new SimulationEngine(structuredClone(world), undefined, live.clock)
  for (const seconds of [0.07, 0.61, 1.93]) {
    assert.equal(live.advance(seconds), replay.advance(seconds))
    assert.deepEqual(live.clock, replay.clock)
    assert.deepEqual(world, replay.world)
  }
})
