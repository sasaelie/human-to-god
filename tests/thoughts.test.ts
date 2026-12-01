import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { describeThought } from '../src/engine/brain/describeThought'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { PerceptionIndex } from '../src/engine/systems/perceptionIndex'
import { isValidWorld } from '../src/storage/validateWorld'

test('la pensée décrit l’intention du cerveau, même en cas d’essai infructueux', () => {
  const world = generateWorld(17), person = world.humans[0]
  assert.equal(person.thought, undefined)
  const brain: AgentBrain = { decide: () => ({ type: 'eatStored' }), learn: previous => ({ ...previous }) }
  const engine = new SimulationEngine(world, brain)
  engine.advance(0.05)
  assert.deepEqual(person.thought, { at: 0, text: 'Je vais goûter la baie que j’ai gardée.' })
  assert.equal(person.basket, undefined)
  assert.equal(person.belief, undefined)
  engine.setSpeed(0)
  engine.advance(10)
  assert.ok(isValidWorld(structuredClone(world)))
  const invalid = structuredClone(world)
  invalid.humans[0].thought!.at = 1e9
  assert.equal(isValidWorld(invalid), false)
})

test('la lecture d’une pensée ne révèle pas la toxicité d’une baie inconnue', () => {
  const world = generateWorld(17), human = world.humans[0]
  world.resources.push({ id: 'purple', kind: 'berry_toxic', x: human.x, y: human.y, regrowthRemaining: 0 })
  const view = perceive(world, human)
  const text = describeThought(view, { type: 'interact', targetId: 'purple' })
  assert.match(text, /goûter une baie pourpre/)
  assert.doesNotMatch(text, /danger|toxique/)
  assert.deepEqual(human.knowledge.berry_toxic, { value: 0, confidence: 0 })
})

test('la perception indexée conserve portée, obstacles, ordre des ex æquo et disparitions pendant une décision', () => {
  const world = generateWorld(17), human = world.humans[0]
  const others = Array.from({ length: 92 }, (_, i) => ({
    ...human, id: `test-${i}`, x: human.x + (i % 7) - 3, y: human.y + Math.floor(i / 10) - 3,
  }))
  world.humans.push(...others)
  world.resources.push({id: 'same-position', kind: 'berry_safe', x: human.x, y: human.y, regrowthRemaining: 0})
  const index = new PerceptionIndex(world)
  const compare = () => {
    for (const person of world.humans) assert.deepEqual(perceive(world, person, undefined, index), perceive(world, person))
  }
  compare()
  world.animals.splice(0, 1)
  world.resources.at(-1)!.regrowthRemaining = 20
  world.humans[1].health = 0
  compare()
})
