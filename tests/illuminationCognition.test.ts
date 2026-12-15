import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { effectiveCuriosity } from '../src/engine/brain/cognition'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { neuralMemoryCounts, predictMaterialOutcomes, predictNeuralValue, trainNeuralMemory } from '../src/engine/brain/neuralMemory'
import { generateWorld } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { isValidWorld } from '../src/storage/validateWorld'

test('à corps et geste identiques, seule la personne illuminée apprend plus vite du même effort', () => {
  const brain = new NeuralLearningBrain()
  const original = generateWorld(17)
  const trial = (grant: boolean) => {
    const world = structuredClone(original), person = world.humans[0]
    person.dna.curiosity = 0.5
    const piece = depositMaterial(world, 'clay', person, 0.1)
    assert.ok(piece)
    const engine = new SimulationEngine(world, brain)
    if (grant) assert.ok(engine.usePower({ power: 'illuminate', humanId: person.id }).ok)
    assert.equal(world.humans[0].neuralMemory, undefined)
    const view = perceive(world, person)
    assert.equal(effectiveCuriosity(view.dna, view.illuminated), grant ? 0.625 : 0.5)
    assert.equal(effectiveCuriosity({ ...view.dna, curiosity: 1 }, view.illuminated), 1)
    assert.equal(effectiveCuriosity(view.dna, false), 0.5)
    const action = { gesture: 'take', targetId: piece.id } as const
    applyDecision(world, person, { type: 'manipulate', action }, brain, () => 0.5)
    const memory = person.neuralMemory, practice = person.materialKnowledge?.find(p => p.material === 'clay')
    assert.ok(memory && practice)
    assert.ok(isValidWorld(structuredClone(world)))
    return { world, person, memory, practice }
  }
  const ordinary = trial(false), gifted = trial(true)
  assert.deepEqual(trial(false).memory, ordinary.memory, 'une même instance du cerveau ne partage pas les effets du don')
  assert.deepEqual(gifted.person.dna, ordinary.person.dna)
  assert.equal(gifted.person.energy, ordinary.person.energy)
  assert.equal(gifted.memory.learned, 1)
  assert.equal(gifted.memory.recent[0].reward, ordinary.memory.recent[0].reward)
  assert.equal(gifted.practice.value, ordinary.practice.value)
  assert.ok(gifted.practice.confidence > ordinary.practice.confidence && gifted.practice.confidence < 1)
  const strength = (weights: number[]) => weights.reduce((n, w) => n + Math.abs(w), 0)
  assert.ok(strength(gifted.memory.outputWeights) > strength(ordinary.memory.outputWeights))
  const saved = structuredClone(gifted.world)
  assert.ok(isValidWorld(saved))
  const resumed = perceive(saved, saved.humans[0]).neuralMemory
  assert.ok(resumed)
  assert.deepEqual(neuralMemoryCounts(resumed, 32), { short: 1, medium: 1, long: 1 })
  assert.deepEqual(neuralMemoryCounts(ordinary.memory, 32), { short: 0, medium: 1, long: 1 })
  const invalid = structuredClone(ordinary.world)
  invalid.humans[0].neuralMemory = structuredClone(gifted.memory)
  assert.equal(isValidWorld(invalid), false)
})

const context = { time: 0, hunger: 20, thirst: 20, energy: 90 }
const encounter = { action: 'manipulate', kind: 'rub', material: 'clay', otherMaterial: 'salt', position: { x: 2, y: 3 },
  deltaHealth: 0, deltaHunger: 0, deltaEnergy: -0.8, changed: true } as const

test('les anciennes expériences ne rajeunissent pas et la prédiction utilise la durée propre à chaque souvenir', () => {
  const old = trainNeuralMemory(undefined, context, encounter)
  const mixed = trainNeuralMemory(old, { ...context, time: 10 }, { ...encounter, material: 'charcoal' }, true)
  assert.deepEqual(neuralMemoryCounts(mixed, 36), { short: 1, medium: 2, long: 2 })
  assert.deepEqual(neuralMemoryCounts(mixed, 59), { short: 0, medium: 2, long: 2 })
  assert.deepEqual(neuralMemoryCounts(mixed, 310), { short: 0, medium: 1, long: 2 })
  assert.deepEqual(neuralMemoryCounts(mixed, 611), { short: 0, medium: 0, long: 2 })
  const predictions = predictMaterialOutcomes(mixed, { ...context, time: 310 })
  assert.deepEqual([...predictions?.keys() ?? []], ['rub/charcoal/salt'])
  assert.equal(predictMaterialOutcomes(mixed, { ...context, time: 611 }), undefined)
  const late = { ...context, time: 36 }
  assert.notEqual(predictNeuralValue(mixed, late, 'rub'), predictNeuralValue({ ...mixed, recent: [] }, late, 'rub'))
  assert.equal(predictNeuralValue(old, late, 'rub'), predictNeuralValue({ ...old, recent: [] }, late, 'rub'))
  const next = trainNeuralMemory(mixed, { ...context, time: 310 }, { ...encounter, material: 'bone' }, true)
  assert.deepEqual(next.retained.map(item => item.material), ['charcoal', 'bone'])
  assert.equal(next.recent.length, 1)
})

test('apprendre plus vite permet aussi de réviser une attente démentie par le geste', () => {
  const brain = new NeuralLearningBrain()
  const wrong = { confidence: 0.6, value: 0.7 }
  const normal = brain.learn(wrong, encounter)
  const gifted = brain.learn(wrong, encounter, true)
  assert.ok(gifted.value < normal.value && normal.value < wrong.value)
  assert.ok(gifted.confidence > normal.confidence && gifted.confidence < 1)
})
