import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { graze } from '../src/engine/animalSociety'
import { soilMoistureAt } from '../src/engine/climate'
import { availableForage, takeForage } from '../src/engine/forage'
import { SECONDS_PER_YEAR } from '../src/engine/worldUnits'
import type { Animal, World } from '../src/types/simulation'

const point = { x: 4.5, y: 4.5 }
const cell = 4 * 10 + 4
function meadow(): World {
  return {
    width: 10, height: 10, seed: 1, randomState: 1, elapsedSeconds: 0.375 * SECONDS_PER_YEAR,
    tiles: Array.from({ length: 100 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [], animals: [], resources: [], islands: [{ id: 'main', name: 'Prairie', ...point }],
    nextHumanId: 1, maxGeneration: 1, weatherControl: 'dry',
  }
}

test('après la même sécheresse, seule la prairie réhumidifiée fournit une nouvelle ration au cerf', () => {
  const first = meadow()
  assert.equal(takeForage(first, point, 1), 1)
  const dry = new SimulationEngine(first), wet = new SimulationEngine(structuredClone(first))
  for (const sim of [dry, wet]) {
    sim.advance(120)
    assert.equal(availableForage(sim.world, point), 0)
  }
  wet.world.weatherControl = 'wet'
  assert.equal(availableForage(wet.world, point), 0, 'un changement météo ne fait pas pousser le stock passé')
  wet.advance(0.05)
  assert.ok(availableForage(wet.world, point) < 0.00015, 'seul le premier pas de pluie est crédité')
  const resumed = new SimulationEngine(structuredClone(wet.world))
  resumed.setSpeed(50)
  resumed.advance(29.95 / 50)
  wet.advance(29.95)
  dry.advance(30)
  assert.equal(soilMoistureAt(dry.world, cell), 0)
  assert.equal(soilMoistureAt(wet.world, cell), 1)
  const stock = availableForage(wet.world, point)
  assert.ok(stock > 0.06 && stock < 0.09)
  assert.equal(availableForage(resumed.world, point), stock)
  for (const [sim, expected] of [[dry, 0], [wet, stock]] as const) {
    const deer: Animal = { ...point, kind: 'prey', species: 'deer', id: 'animal-1', age: 2, hunger: 50 }
    sim.world.animals.push(deer)
    assert.equal(graze(sim.world, deer, 30), expected)
    assert.ok(Math.abs((deer.hunger ?? 100) - (50 - expected * 100)) < 1e-8)
    assert.equal(availableForage(sim.world, point), 0)
    assert.equal(graze(sim.world, deer, 30), 0)
  }
})

test('une ancienne pâture conserve le stock déjà acquis au chargement, puis suit le sol présent', () => {
  const world = meadow()
  world.foragePatches = [{ cell, at: world.elapsedSeconds - 100, remaining: 0.1 }]
  const before = structuredClone(world.foragePatches)
  assert.equal(availableForage(world, point), 0.4)
  assert.deepEqual(world.foragePatches, before)
  const sim = new SimulationEngine(world)
  sim.advance(5)
  assert.equal(availableForage(world, point), 0.4)
  const resumed = new SimulationEngine(structuredClone(world))
  resumed.advance(5)
  assert.equal(availableForage(resumed.world, point), 0.4)
  assert.equal(resumed.world.foragePatches?.[0].at, resumed.world.elapsedSeconds)
})
