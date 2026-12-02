import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { createFounder } from '../src/engine/mapGenerator'
import { TICK_SECONDS } from '../src/engine/constants'
import type { World } from '../src/types/simulation'

test('une même poursuite à côté du camp, rejouée avec le foyer allumé ou éteint', t => {
  const camp = { x: 8.5, y: 6.5 }
  const human = createFounder('human-1', 'Ayla', { x: camp.x + 1, y: camp.y }, () => 0.5)
  // Hold the target still for both approaches, with the player and human making no interventions.
  human.nextDecisionAt = 4
  const scene: World = {
    seed: 33, randomState: 33, width: 17, height: 13, elapsedSeconds: 0,
    tiles: Array.from({ length: 17 * 13 }, () => ({ biome: 'grass', island: 'main', elevation: 0.25 })),
    islands: [{ id: 'main', name: 'Prairie', ...camp }], humans: [human], resources: [], objects: [],
    animals: [{ kind: 'predator', species: 'wolf', id: 'animal-1', age: 3, x: 3.5, y: camp.y,
      hunger: 70, motion: { heading: 0, wanderRemaining: 3, biteCooldown: 0 } }],
    maxGeneration: 1, nextHumanId: 2, weatherControl: 'dry',
  }
  function replay(lit: boolean) {
    const world = structuredClone(scene)
    if (lit) world.fires = [{ cell: 8 + 6 * world.width, intensity: 1, fuel: 1, hearth: true }]
    const engine = new SimulationEngine(world), wolf = world.animals[0], witness = world.humans[0]
    let closest = Infinity
    for (let tick = 0; tick < Math.round(3 / TICK_SECONDS); tick++) {
      engine.advance(TICK_SECONDS)
      closest = Math.min(closest, Math.hypot(wolf.x - witness.x, wolf.y - witness.y))
    }
    return { closest, wolf, witness }
  }
  const lit = replay(true), dark = replay(false)
  assert.ok(lit.wolf.fireEncounter && lit.witness.sensoryMemory?.refuge)
  assert.equal(dark.wolf.fireEncounter, undefined)
  assert.equal(dark.witness.sensoryMemory?.refuge, undefined)
  assert.ok(lit.closest > dark.closest)
  t.diagnostic(`Poursuite près du camp : distance minimale loup–humain en trois secondes, foyer allumé ${lit.closest.toFixed(2)} cases, éteint ${dark.closest.toFixed(2)} cases.`)
})
