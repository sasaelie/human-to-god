import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World, WorldEvent } from '../src/types/simulation'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { ASTEROID_FALL_SECONDS, cellAt, isFlooded, terrainElevationAt, WAVE_STEP_SECONDS } from '../src/engine/disasterTerrain'
import { updateDisasters } from '../src/engine/disasters'
import { nearbyDrinkSites } from '../src/engine/hydrology'
import { takeForage } from '../src/engine/forage'
import { igniteFromLightning } from '../src/engine/fireSystem'
import { depositMaterial } from '../src/engine/materials'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'

const still: AgentBrain = { decide: () => ({ type: 'idle' }), learn: previous => ({ ...previous }) }
const sea = { x: 1.5, y: 3.5 }, coast = { x: 2.5, y: 3.5 }
const upland = { x: 9.5, y: 3.5 }

function shore(): World {
  const world = generateWorld(319)
  world.width = 16
  world.height = 8
  world.tiles = Array.from({ length: 128 }, (_, i) => i % 16 < 2
    ? { biome: 'shallow_water', island: null, elevation: -0.1 }
    : { biome: 'grass', island: 'main', elevation: i % 16 === 7 ? 0.9 : 0.05 })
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
  assert.equal(terrainElevationAt(world, cell), tiles[cell].elevation - 0.36)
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
  for (const charge of [0, 0.3, 1]) {
    const world = shore(), engine = new SimulationEngine(world, still)
    world.animals = [3, 10].map((x, i) => ({ id: 'animal-' + i, species: 'rabbit', kind: 'prey', x: x + 0.5, y: coast.y }))
    const result = engine.usePower({ power: 'smite', point: coast, radius: 0, terrainOnly: true, charge })
    assert.ok(result.ok)
    const injured = world.animals[0].health ?? 100
    assert.equal(injured < 100, charge > 0)
    assert.equal(injured <= 40, charge === 1)
    assert.equal(world.animals[1].health, undefined)
    assert.equal(result.event?.charge ?? 0, charge)
  }
})
