// Run npm test in d4db8bc and in this version. Supply the previous compiled src/ directory.
// Only in-memory worlds. No UI, external model, browser storage or calls to remote services.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
function build(directory) {
  const root = resolve(directory, 'engine')
  const { generateWorld } = require(root + '/mapGenerator.js')
  const { SimulationEngine } = require(root + '/SimulationEngine.js')
  const { NeuralLearningBrain } = require(root + '/brain/NeuralLearningBrain.js')
  return { generateWorld, SimulationEngine, NeuralLearningBrain }
}

assert.ok(process.argv[2], 'Indiquer le répertoire src/ compilé de la version 0.23.1 (d4db8bc)')
const before = build(process.argv[2])
const after = build('node_modules/.cache/human-to-god-tests/src')
const start = new before.SimulationEngine(before.generateWorld(2403, 'landscape'))
const id = start.world.humans[2].id
assert.ok(start.usePower({ power: 'illuminate', humanId: id }).ok)
start.advance(180)
assert.equal(start.world.humans.find(h => h.id === id).nextDecisionAt, 180)

function resume({ SimulationEngine, NeuralLearningBrain }) {
  const gestures = []
  let drankAt
  class Witness extends NeuralLearningBrain {
    decide(view, random, report) {
      const action = super.decide(view, random, report)
      if (view.id === id && action.type === 'manipulate') gestures.push(action.action.gesture)
      return action
    }
  }
  const game = new SimulationEngine(structuredClone(start.world), new Witness(), start.clock)
  const ayo = game.world.humans.find(h => h.id === id)
  for (let second = 180; second < 199; second++) {
    const thirst = ayo.thirst
    game.advance(1)
    if (ayo.thirst < thirst) drankAt ??= second
  }
  game.advance(0.5)
  return { gestures, drankAt, health: ayo.health, hunger: ayo.hunger, thirst: ayo.thirst, thermalLoad: ayo.thermalLoad }
}

const reference = resume(before), changed = resume(after)
console.table({ reference, changed })
assert.deepEqual(reference.gestures, ['take', 'drop', 'take', 'drop', 'take', 'drop'])
assert.equal(reference.drankAt, 193)
assert.deepEqual(changed.gestures, [])
assert.ok(changed.drankAt < reference.drankAt)
assert.ok(changed.health > reference.health)
assert.ok(Math.abs(changed.thermalLoad) < Math.abs(reference.thermalLoad))
