import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { TICK_SECONDS, RESOURCES } from '../src/engine/constants'
import { consumeBerry } from '../src/engine/systems/resourceSystem'

test('une baie récoltée repousse au tick exact, sans cueillette automatique', () => {
  const world = generateWorld(42091)
  world.animals = []
  const human = world.humans[0]
  const plant = world.resources.find(resource => resource.kind === 'berry_safe')
  assert.ok(plant)
  human.x = plant.x
  human.y = plant.y
  human.hunger = 80
  human.energy = 50

  assert.ok(consumeBerry(world, human.id, plant.id))
  assert.equal(human.hunger, 45)
  assert.equal(human.energy, 60)
  assert.equal(consumeBerry(world, human.id, plant.id), false)

  // Isolate regrowth from the autonomous choices exercised by the learning tests.
  const restingObserver: AgentBrain = {
    decide: () => ({ type: 'idle' }),
    learn: previous => ({ ...previous }),
  }
  const engine = new SimulationEngine(world, restingObserver)
  engine.advance(RESOURCES.regrowthSeconds - TICK_SECONDS)
  assert.ok(plant.regrowthRemaining > 0)
  engine.advance(TICK_SECONDS)
  assert.equal(plant.regrowthRemaining, 0)
  assert.ok(human.hunger > 45)
  assert.ok(Object.values(human.knowledge).every(entry => entry.confidence === 0 && entry.value === 0))
})

test('dix secondes simulées donnent le même monde à ×1 et ×10, même après une pause', () => {
  const once = new SimulationEngine(generateWorld(123))
  const frames = new SimulationEngine(generateWorld(123))
  once.advance(10)
  frames.setSpeed(10)
  for (let i = 0; i < 60; i++) {
    if (i === 17) {
      frames.setSpeed(0)
      assert.equal(frames.advance(12), 0)
      frames.setSpeed(10)
    }
    frames.advance(1 / 60)
  }
  assert.deepEqual(frames.world, once.world)
})

test('utiliser un animal comme position de départ conserve l’identité propre du nouvel humain', () => {
  const spot = { id: 'animal-8', kind: 'prey', species: 'deer', x: 4.5, y: 1.5 }
  const human = createFounder('human-2', 'Naïa', spot, () => 0.5)
  assert.deepEqual([human.id, human.kind, human.x, human.y], ['human-2', 'human', 4.5, 1.5])
  assert.equal('species' in human, false)
})
