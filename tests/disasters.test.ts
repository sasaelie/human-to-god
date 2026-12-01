import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World, WorldEvent } from '../src/types/simulation'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { ASTEROID_FALL_SECONDS, cellAt, isFlooded, terrainElevationAt, WAVE_STEP_SECONDS } from '../src/engine/disasterTerrain'
import { fuelWetnessAt, snowDepthAt, soilMoistureAt, updateSurfaceMoisture } from '../src/engine/climate'
import { updateDisasters } from '../src/engine/disasters'
import { nearbyDrinkSites } from '../src/engine/hydrology'
import { takeForage } from '../src/engine/forage'
import { igniteFromLightning } from '../src/engine/fireSystem'
import { depositMaterial } from '../src/engine/materials'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'

const still: AgentBrain = { decide: () => ({ type: 'idle' }), learn: previous => ({ ...previous }) }
const sea = { x: 1.5, y: 3.5 }, coast = { x: 2.5, y: 3.5 }
const upland = { x: 9.5, y: 3.5 }

function shore(width = 16, ridge = 7): World {
  const world = generateWorld(319)
  world.width = width
  world.height = 8
  world.tiles = Array.from({ length: width * world.height }, (_, i) => i % width < 2
    ? { biome: 'shallow_water', island: null, elevation: -0.1 }
    : { biome: 'grass', island: 'main', elevation: i % width === ridge ? 0.9 : 0.05 })
  world.resources = []
  world.objects = []
  world.brinePools = []
  world.nativePines = []
  world.humans = []
  world.animals = []
  return world
}

function step(world: World, seconds: number): void {
  updateDisasters(world, seconds)
  world.elapsedSeconds += seconds
}

test('la mer avance de proche en proche et se retire ; les crêtes séparent les basses terres', () => {
  const world = shore(), engine = new SimulationEngine(world, still)
  const cell = cellAt(world, coast)
  world.tiles[cell].freshwater = 'spring'
  const savedTerrain = structuredClone(world.tiles)
  const start = () => nearbyDrinkSites(world, coast, 0).map(site => site.kind)
  assert.deepEqual(start(), ['fresh_water'])
  assert.equal(engine.usePower({ power: 'tsunami', point: coast, radius: 0, charge: 1 }).ok, false)
  assert.equal(world.tsunamis?.length ?? 0, 0)
  assert.ok(engine.usePower({ power: 'tsunami', point: sea, radius: 0, charge: 1 }).ok)
  assert.equal(isFlooded(world, cell), false)
  step(world, WAVE_STEP_SECONDS)
  assert.ok(isFlooded(world, cell))
  assert.deepEqual(start(), ['salt_water'])
  const wave = world.tsunamis?.[0]
  assert.ok(wave)
  step(world, WAVE_STEP_SECONDS)
  assert.equal(isFlooded(world, cell), false)
  assert.deepEqual(start(), ['fresh_water'])
  step(world, 12)
  assert.equal(world.tsunamis, undefined)
  assert.ok(wave.visited.includes(cellAt(world, { x: 6.5, y: 3.5 })))
  assert.ok(wave.visited.every(i => i % world.width < 7))
  assert.deepEqual(world.tiles, savedTerrain)
})

test('le front éteint les foyers, interrompt le broutage et emporte les objets flottants avec leur contenu', () => {
  const world = shore(), engine = new SimulationEngine(world, still), cell = cellAt(world, coast)
  world.fires = [{ cell, fuel: 1, intensity: 1 }]
  const basket = depositMaterial(world, 'branch', coast, 0.35), rock = depositMaterial(world, 'stone', coast, 0.45)
  assert.ok(basket && rock)
  basket.location = { kind: 'ground', ...coast, tool: 'basket', berry: 'berry_safe' }
  assert.ok(engine.usePower({ power: 'tsunami', point: sea, radius: 0, charge: 1 }).ok)
  step(world, WAVE_STEP_SECONDS)
  assert.deepEqual(world.fires, [])
  assert.equal(igniteFromLightning(world, coast), false)
  assert.equal(takeForage(world, coast, 0.1), 0)
  assert.deepEqual(basket.location, { kind: 'ground', ...sea, tool: 'basket', berry: 'berry_safe' })
  assert.deepEqual(rock.location, { kind: 'ground', ...coast })
  assert.equal(basket.wetness, 1)
  assert.equal(rock.wetness, 1)
  step(world, WAVE_STEP_SECONDS)
  assert.ok(takeForage(world, coast, 0.1) > 0)
})

test('l’astéroïde en pause attend son échéance et conserve cratère, dépouilles, filiation et matières', () => {
  const world = shore(), engine = new SimulationEngine(world, still), point = upland
  const born = engine.usePower({ power: 'spawn_human', point, radius: 0 })
  const plant = { id: 'resource-99', kind: 'berry_toxic' as const, ...point, regrowthRemaining: 0 }
  world.resources.push(plant)
  world.animals.push({ id: 'animal-12', kind: 'prey', species: 'rabbit', ...point })
  const stone = depositMaterial(world, 'stone', point, 0.75)
  const a = depositMaterial(world, 'branch', point, 0.3), b = depositMaterial(world, 'fiber', point, 0.2)
  assert.ok(stone && a && b && born.humanId)
  stone.location = { kind: 'carried', humanId: born.humanId }
  a.parts.push(...b.parts)
  a.location = { kind: 'ground', ...point, tool: 'basket', berry: 'berry_toxic' }
  world.objects = world.objects?.filter(object => object !== b)
  const cell = cellAt(world, point), tiles = structuredClone(world.tiles)
  engine.setSpeed(0)
  assert.ok(engine.usePower({ power: 'asteroid', point, radius: 0, charge: 1 }).ok)
  assert.equal(engine.advance(60), 0)
  assert.equal(terrainElevationAt(world, cell), tiles[cell].elevation)
  step(world, ASTEROID_FALL_SECONDS - 0.05)
  assert.equal(world.craters, undefined)
  const resumed = structuredClone(world)
  step(world, 0.05)
  step(resumed, 0.05)
  assert.deepEqual(resumed, world)
  assert.equal(world.fallingAsteroids, undefined)
  assert.equal(terrainElevationAt(world, cell), tiles[cell].elevation - 0.54)
  assert.deepEqual(world.tiles, tiles)
  assert.deepEqual(world.remains?.map(({ x, y }) => ({ x, y })), [point, point])
  assert.deepEqual(stone.location, { kind: 'ground', ...point })
  assert.deepEqual(world.familyArchive?.map(record => record.id).sort(), ['animal-12', born.humanId, plant.id].sort())
  assert.ok(world.journal?.some(e => e.humanId === born.humanId && e.at === ASTEROID_FALL_SECONDS && e.message.includes('impact')))
  assert.deepEqual(world.objects?.filter(object => object.id !== stone.id).map(object =>
    [object.id, object.parts[0].mass, object.location]), [[a.id, 0.3, { kind: 'ground', ...point }], [b.id, 0.2, { kind: 'ground', ...point }]])
})

test('un impact dans l’eau reste marin et seule une charge suffisante déclenche un tsunami', () => {
  for (const charge of [0.49, 0.5, 1]) {
    const world = shore(), engine = new SimulationEngine(world, still), events: WorldEvent[] = []
    engine.subscribeEvents(event => events.push(event))
    assert.ok(engine.usePower({ power: 'asteroid', point: sea, radius: 0, charge }).ok)
    engine.advance(ASTEROID_FALL_SECONDS)
    assert.equal(world.craters, undefined)
    assert.equal(world.tsunamis?.length ?? 0, charge >= 0.5 ? 1 : 0)
    assert.equal(events.filter(event => event.kind === 'impact' && event.charge === charge).length, 1)
  }
})

test('la charge étend les conséquences de la foudre sans affecter une victime distante', () => {
  for (const charge of [0, 0.3, 0.99, 1]) {
    const world = shore(), engine = new SimulationEngine(world, still)
    const [near, outer, far] = world.animals = [1, 5, 8].map((distance, i) => ({
      id: 'animal-' + i, species: 'rabbit', kind: 'prey', health: 100, x: coast.x + distance, y: coast.y,
    }))
    const result = engine.usePower({ power: 'smite', point: coast, radius: 0, terrainOnly: true, charge })
    assert.ok(result.ok)
    if (charge === 1) {
      assert.equal(near.health, 0)
      assert.ok(world.remains?.some(body => body.sourceId === near.id))
      assert.ok(Math.abs(outer.health - 80) < 1e-8)
    } else {
      const expectedDamage = 80 * charge * Math.max(0, 1 - 1 / (0.8 + 3.2 * charge))
      assert.ok(Math.abs(near.health - (100 - expectedDamage)) < 1e-8)
      assert.equal(outer.health, 100)
    }
    assert.equal(far.health, 100)
    assert.equal(result.event?.charge ?? 0, charge)
  }
})

test('seule la pleine charge de l’astéroïde atteint un animal à douze cases de l’impact', () => {
  for (const charge of [0.99, 1]) {
    const world = shore(), engine = new SimulationEngine(world, still)
    const animal = { id: 'animal-1', species: 'rabbit' as const, kind: 'prey' as const, health: 100, x: coast.x + 12, y: coast.y }
    world.animals.push(animal)
    assert.ok(engine.usePower({ power: 'asteroid', point: coast, radius: 0, charge }).ok)
    step(world, ASTEROID_FALL_SECONDS)
    assert.ok(Math.abs(animal.health - (charge === 1 ? 44.5 : 100)) < 1e-8)
    const crater = world.craters?.[0]
    assert.ok(crater)
    assert.equal(crater.radius, charge === 1 ? 9 : 2 + 4 * charge)
    assert.ok(Math.abs(crater.depth - (charge === 1 ? 0.54 : 0.12 + 0.24 * charge)) < 1e-8)
  }
})

test('charger l’astéroïde élargit et approfondit le cratère au même lieu', () => {
  const craters = [0, 0.5, 1].map(charge => {
    const world = shore(), engine = new SimulationEngine(world, still)
    assert.ok(engine.usePower({ power: 'asteroid', point: upland, radius: 0, charge }).ok)
    step(world, ASTEROID_FALL_SECONDS)
    const crater = world.craters?.[0]
    assert.ok(crater)
    return crater
  })
  for (const [i, crater] of craters.entries()) {
    if (i === 0) continue
    assert.ok(crater.radius > craters[i - 1].radius)
    assert.ok(crater.depth > craters[i - 1].depth)
  }
})

test('à pleine charge, la vague blesse davantage sur sa route et atteint soixante cases de terrain bas', () => {
  for (const charge of [0.99, 1]) {
    const world = shore(66, 64), engine = new SimulationEngine(world, still)
    const animal = { id: 'animal-1', kind: 'prey' as const, species: 'rabbit' as const, health: 100, x: sea.x + 30, y: sea.y }
    world.animals.push(animal)
    assert.ok(engine.usePower({ power: 'tsunami', point: sea, radius: 0, charge }).ok)
    const wave = world.tsunamis?.[0]
    assert.ok(wave)
    step(world, 20)
    const range = charge === 1 ? 60 : 40
    const peakDamage = charge === 1 ? 180 : 119
    const expectedHealth = 100 - peakDamage * (1 - 30 / (range + 1))
    assert.ok(Math.abs(animal.health - expectedHealth) < 1e-8)
    const lastCell = cellAt(world, { x: sea.x + range, y: sea.y })
    assert.ok(wave.visited.includes(lastCell))
    assert.ok(!wave.visited.includes(lastCell + 1))
  }
})

test('selon la charge, le même tsunami franchit des terrasses côtières de plus en plus hautes', () => {
  for (const [charge, limit] of [[0, 2], [0.5, 3], [1, 4]]) {
    const world = shore(), engine = new SimulationEngine(world, still)
    for (const [index, tile] of world.tiles.entries()) {
      const x = index % world.width
      if (x >= 2) tile.elevation = [0.05, 0.25, 0.5][x - 2] ?? 0.8
    }
    assert.ok(engine.usePower({ power: 'tsunami', point: sea, radius: 0, charge }).ok)
    const wave = world.tsunamis?.[0]
    assert.ok(wave)
    step(world, 20)
    assert.equal(Math.max(...wave.visited.map(index => index % world.width)), limit)
  }
})


test('après le retrait, seule la terre atteinte reste mouillée et sa neige doit retomber', () => {
  const world = shore(), engine = new SimulationEngine(world, still)
  const flooded = cellAt(world, coast), sheltered = cellAt(world, upland)
  const cold = { season: 'winter', weather: 'snow', temperature: -5, relativeHumidity: 90 } as const
  const clear = { season: 'winter', weather: 'clear', temperature: -5, relativeHumidity: 50 } as const
  const hot = { season: 'summer', weather: 'clear', temperature: 38, relativeHumidity: 20, windKph: 20 } as const
  updateSurfaceMoisture(world, cold, 4)
  const before = snowDepthAt(world, sheltered)
  assert.ok(before > 4)
  assert.ok(engine.usePower({ power: 'tsunami', point: sea, radius: 0, charge: 1 }).ok)
  step(world, 12)
  assert.equal(isFlooded(world, flooded), false)
  assert.equal(snowDepthAt(world, flooded), 0)
  assert.equal(snowDepthAt(world, sheltered), before)
  assert.equal(soilMoistureAt(world, flooded), 1)
  assert.equal(soilMoistureAt(world, sheltered), 0)
  assert.equal(fuelWetnessAt(world, flooded), 1)
  updateSurfaceMoisture(world, clear, 1)
  assert.equal(snowDepthAt(world, flooded), 0)
  updateSurfaceMoisture(world, cold, 1)
  assert.ok(snowDepthAt(world, flooded) > 0 && snowDepthAt(world, flooded) < snowDepthAt(world, sheltered))
  for (let second = 0; second < 50; second++) updateSurfaceMoisture(world, hot, 1)
  assert.equal(snowDepthAt(world, flooded), 0)
  assert.equal(soilMoistureAt(world, flooded), 0)
  assert.equal(fuelWetnessAt(world, flooded), 0)
})
