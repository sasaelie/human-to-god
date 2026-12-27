import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import type { WeatherConditions } from '../src/engine/climate'
import { PHYSIOLOGY, TICK_SECONDS } from '../src/engine/constants'
import { humanMetabolicRates } from '../src/engine/humanMetabolism'
import { effectiveSpeed } from '../src/engine/humanLife'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'

const temperate: WeatherConditions = { season: 'spring', weather: 'clear', temperature: 18 }
const cold: WeatherConditions = { ...temperate, temperature: -5, windKph: 15 }
const east = { x: 1, y: 0 }
const fixedDraw = () => 0.5
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`)

function meadow(): World {
  const width = 12, height = 6, point = { x: 2.5, y: 3.5 }
  const human = createFounder('human-1', 'Uma', point, () => 1)
  Object.assign(human, { energy: 90, hunger: 10, thirst: 10, nextDecisionAt: 10, activity: 'acting', moveDirection: east })
  return { width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 2, maxGeneration: 1,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', elevation: 0.1, island: 'main' })),
    islands: [{ id: 'main', name: 'Clairière', ...point }], humans: [human], animals: [], resources: [], objects: [] }
}

function compareBodies(actual: World, expected: World): void {
  const a = actual.humans[0], e = expected.humans[0]
  for (const key of ['x', 'y', 'health', 'energy', 'hunger', 'thirst', 'thermalLoad', 'age', 'slowRemaining'] as const) {
    near(a[key] ?? 0, e[key] ?? 0)
  }
}

test('une arrivée au milieu du pas ne consomme que la marche effectuée, même si le ralentissement cesse en chemin', () => {
  for (const weather of [temperate, cold]) for (const slow of [0, 0.15, 1]) {
    const world = meadow(), human = world.humans[0]
    const walked = 0.25
    human.slowRemaining = slow
    const slowPart = Math.min(slow, walked)
    const distance = PHYSIOLOGY.walkSpeed * (walked - slowPart + slowPart * PHYSIOLOGY.toxicSpeedMultiplier)
    human.moveWaypoint = { x: human.x + distance, y: human.y }
    const reference = structuredClone(world), walker = reference.humans[0]
    delete walker.moveWaypoint
    updatePhysiology(reference, walked, fixedDraw, weather)
    walker.activity = 'idle'
    delete walker.moveDirection
    updatePhysiology(reference, 1 - walked, fixedDraw, weather)
    updatePhysiology(world, 1, fixedDraw, weather)
    compareBodies(world, reference)
    if (weather === temperate) {
      near(human.energy, 90 - walked * PHYSIOLOGY.actionEnergyPerSecond - (1 - walked) * PHYSIOLOGY.awakeEnergyPerSecond)
      const active = humanMetabolicRates('acting', 0, 0), idle = humanMetabolicRates('idle', 0, 0)
      near(human.hunger, 10 + walked * active.hungerRate + (1 - walked) * idle.hungerRate)
      near(human.thirst!, 10 + walked * active.thirstRate + (1 - walked) * idle.thirstRate)
    }
  }
})

test('au bord du lac les pas bloqués coûtent la veille, un travail sur place garde son propre effort', () => {
  const world = meadow(), walker = world.humans[0]
  walker.x = 3 - 1e-10
  world.tiles[3 * world.width + 3].freshwater = 'lake'
  const rest = structuredClone(world), labour = structuredClone(world)
  rest.humans[0].activity = 'idle'
  delete rest.humans[0].moveDirection
  delete labour.humans[0].moveDirection
  for (const w of [world, rest, labour]) updatePhysiology(w, 1, fixedDraw, cold)
  compareBodies(world, rest)
  assert.ok(labour.humans[0].energy < walker.energy && labour.humans[0].hunger > walker.hunger)
})

test('le moteur facture une seule fois la marche, avec ou sans foyer, par tick ou après une reprise', () => {
  for (const lit of [false, true]) {
    const world = meadow(), walker = world.humans[0]
    walker.illuminatedAtAge = walker.age
    const distance = 0.4 * TICK_SECONDS * PHYSIOLOGY.walkSpeed
    walker.moveWaypoint = { x: walker.x + distance, y: walker.y }
    if (lit) world.fires = [{ cell: 4 * world.width + 10, hearth: true, intensity: 1, fuel: 2 }]
    const continuous = structuredClone(world), split = structuredClone(world), idle = structuredClone(world)
    idle.humans[0].activity = 'idle'
    delete idle.humans[0].moveDirection
    delete idle.humans[0].moveWaypoint
    new SimulationEngine(continuous).advance(0.85)
    new SimulationEngine(idle).advance(0.85)
    const first = new SimulationEngine(split)
    first.advance(0.133)
    const resumed = new SimulationEngine(structuredClone(split), undefined, first.clock)
    resumed.advance(0.717)
    assert.deepEqual(resumed.world, continuous)
    near(continuous.humans[0].x, walker.moveWaypoint.x)
    const extra = idle.humans[0].energy - continuous.humans[0].energy
    assert.ok(extra > 0 && extra < TICK_SECONDS * (PHYSIOLOGY.actionEnergyPerSecond - PHYSIOLOGY.awakeEnergyPerSecond))
  }
})

test('un arrêt dans le foyer prolonge la brûlure, un arrêt juste après la sortie y met fin', () => {
  for (const entering of [true, false]) for (const slowed of [0, TICK_SECONDS / 10]) {
    const world = meadow(), walker = world.humans[0]
    walker.x = entering ? 2.98 : 3.02
    walker.moveDirection = { x: entering ? 1 : -1, y: 0 }
    walker.moveWaypoint = { x: entering ? 3.012 : 2.988, y: walker.y }
    walker.slowRemaining = slowed
    const cell = 3 * world.width + 3
    world.fires = [{ cell, hearth: true, intensity: 1, fuel: 2 }]
    new SimulationEngine(world).advance(TICK_SECONDS)
    const untilCrossing = 0.02 / PHYSIOLOGY.walkSpeed + slowed * (1 - PHYSIOLOGY.toxicSpeedMultiplier)
    near(walker.x, walker.moveWaypoint.x)
    near(100 - walker.health, 12 * (entering ? TICK_SECONDS - untilCrossing : untilCrossing))
  }
})

test('la torche à la main s’arrête avec le porteur et continue de brûler son voisin', () => {
  const world = meadow(), carrier = world.humans[0]
  carrier.moveWaypoint = { x: carrier.x + 0.04, y: carrier.y }
  const wood = depositMaterial(world, 'branch', carrier, 0.45)
  assert.ok(wood)
  wood.parts[0].lit = true
  wood.location = { kind: 'carried', humanId: carrier.id }
  const neighbour = createFounder('human-2', 'Iris', { x: carrier.x + 0.20, y: carrier.y }, () => 1)
  neighbour.nextDecisionAt = 10
  world.humans.push(neighbour)
  const oldX = carrier.x
  new SimulationEngine(world).advance(TICK_SECONDS)
  near(carrier.x - oldX, 0.04)
  near(carrier.health, 100)
  near(100 - neighbour.health, 12 * 0.6 * (TICK_SECONDS - 0.02 / PHYSIOLOGY.walkSpeed))
})

test('la mort dans les flammes est datée et localisée après l’arrivée au point d’arrêt', () => {
  const fatal = meadow(), person = fatal.humans[0]
  person.x = 2.98
  person.moveWaypoint = { x: 3.012, y: person.y }
  person.health = 0.24 // Lethal twenty milliseconds after entry, when this traveller has already stopped.
  const speed = PHYSIOLOGY.walkSpeed * effectiveSpeed(person)
  fatal.fires = [{ cell: 3 * fatal.width + 3, hearth: true, intensity: 1, fuel: 2 }]
  new SimulationEngine(fatal).advance(TICK_SECONDS)
  near(fatal.remains![0].x, 3.012)
  const death = fatal.familyArchive?.find(p => p.id === person.id)?.death
  assert.ok(death)
  assert.match(death.cause, /brûlures/)
  near(death.at, 0.02 / speed + 0.02)
})
