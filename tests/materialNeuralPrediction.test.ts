import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { cloneNeuralMemory, isNeuralMemory, MEDIUM_MEMORY_SECONDS, predictMaterialOutcomes, predictNeuralValue,
  SHORT_MEMORY_SECONDS, trainNeuralMemory } from '../src/engine/brain/neuralMemory'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { materialPracticeKey } from '../src/types/materialPractice'
import type { World } from '../src/types/simulation'

const spot = { x: 4.5, y: 4.5 }
const choose = () => 0.99
const fiberKey = materialPracticeKey({ gesture: 'rub', material: 'bone', otherMaterial: 'fiber' })
const stoneKey = materialPracticeKey({ gesture: 'rub', material: 'bone', otherMaterial: 'stone' })
const context = { time: 12, hunger: 0, thirst: 0, energy: 85 }

function clearing() {
  const person = createFounder('human-1', 'Ayla', spot, () => 0.5)
  Object.assign(person, { hunger: 0, thirst: 0, energy: 85 })
  Object.assign(person.dna, { curiosity: 1, caution: 0.5 })
  const world: World = { width: 10, height: 10, elapsedSeconds: context.time, seed: 1, randomState: 1,
    tiles: Array.from({ length: 100 }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
    humans: [person], resources: [], animals: [], objects: [], nextHumanId: 2, maxGeneration: 1,
    islands: [{ id: 'main', name: 'Clairière', ...spot }] }
  const bone = depositMaterial(world, 'bone', spot), fibre = depositMaterial(world, 'fiber', spot)
  const stone = depositMaterial(world, 'stone', spot)
  assert.ok(bone && fibre && stone)
  bone.location = { kind: 'carried', humanId: person.id }
  return { world, person, bone, fibre, stone }
}

test('un geste réellement résolu conserve la matière et le partenaire, même si les coûts corporels sont égaux', () => {
  const { world, person, bone, fibre, stone } = clearing()
  const brain = new NeuralLearningBrain()
  const rub = (target: string) => applyDecision(world, person, { type: 'manipulate',
    action: { gesture: 'rub', targetId: bone.id, otherId: target } }, brain, choose, [], undefined, context)

  rub('pièce-absente')
  assert.equal(person.neuralMemory, undefined)
  assert.equal(person.materialKnowledge, undefined)
  rub(fibre.id)
  assert.equal(bone.abrasion, 0)
  const failed = world.humans[0].neuralMemory
  assert.ok(failed)
  assert.equal(failed.recent[0].material, 'bone')
  assert.equal(failed.recent[0].otherMaterial, 'fiber')
  assert.ok((predictMaterialOutcomes(failed, context)?.get(fiberKey) ?? 0) < 0)
  assert.equal(predictMaterialOutcomes(failed, context)?.has(stoneKey), false)
  assert.ok(predictNeuralValue(failed, context, 'rub') < 0, 'la rangée historique reste disponible pour la mémoire existante')

  person.energy = 85
  rub(stone.id)
  assert.ok(bone.abrasion > 0)
  const learned = world.humans[0].neuralMemory
  assert.ok(learned)
  const estimates = predictMaterialOutcomes(learned, context)
  assert.equal(estimates?.get(fiberKey), estimates?.get(stoneKey), 'la réussite tactile conserve le même coût énergétique mesuré')
  assert.deepEqual(learned.retained.map(episode => episode.otherMaterial), ['fiber', 'stone'])
  assert.deepEqual(world.humans[0].materialKnowledge?.map(({ otherMaterial, change }) => ({ otherMaterial, change })),
    [{ otherMaterial: 'fiber', change: 0 }, { otherMaterial: 'stone', change: 1 }])
})

test('à corps et geste identiques, seule une expérience de cette paire module la décision neuronale', () => {
  const { world, person, bone, stone } = clearing()
  const view = perceive(world, person)
  const candidate = view.materialOptions?.find(action => action.gesture === 'rub' &&
    action.targetId === bone.id && action.otherId === stone.id)
  assert.ok(candidate)
  const observation = { ...view, nearby: [], visibleResources: [], courtship: undefined, materialOptions: [candidate],
    neuralContext: context, materialKnowledge: [{ gesture: 'rub' as const, material: 'bone' as const,
      otherMaterial: 'stone' as const, value: 0, confidence: 0.15, change: 1, source: 'observation' as const }] }
  const trial = { action: 'manipulate', kind: 'rub', material: 'bone', changed: false, position: spot,
    deltaEnergy: -0.8, deltaHunger: 0, deltaHealth: 0 } as const
  const foreign = trainNeuralMemory(undefined, context, { ...trial, otherMaterial: 'fiber' })
  const exact = trainNeuralMemory(undefined, context, { ...trial, otherMaterial: 'stone' })
  const brain = new NeuralLearningBrain()
  const baseline = new LocalLearningBrain().decide(observation, choose)
  assert.deepEqual(baseline, { type: 'manipulate', action: candidate })
  assert.deepEqual(brain.decide({ ...observation, neuralMemory: foreign }, choose), baseline)
  assert.notEqual(brain.decide({ ...observation, neuralMemory: exact }, choose).type, 'manipulate')
})

test('les anciennes rangées restent lisibles et les épisodes qualifiés persistent sans changer le format des poids', () => {
  const trial = { action: 'manipulate', kind: 'detach', position: spot, changed: true,
    deltaEnergy: -0.35, deltaHunger: 0, deltaHealth: 0 } as const
  const key = materialPracticeKey({ gesture: 'detach', material: 'branch' })
  const legacy = trainNeuralMemory(undefined, context, trial)
  assert.ok(isNeuralMemory(legacy, context.time))
  assert.ok(predictNeuralValue(legacy, context, 'detach') < 0)
  assert.equal(predictMaterialOutcomes(legacy, context), undefined)

  const scoped = trainNeuralMemory(legacy, context, { ...trial, material: 'branch' })
  const restored = cloneNeuralMemory(JSON.parse(JSON.stringify(scoped)))
  assert.ok(isNeuralMemory(restored, context.time))
  assert.equal(restored.version, legacy.version)
  assert.equal(restored.outputWeights.length, legacy.outputWeights.length)
  assert.ok((predictMaterialOutcomes(restored, { ...context, time: context.time + SHORT_MEMORY_SECONDS + 1 })?.get(key) ?? 0) < 0)
  assert.equal(predictMaterialOutcomes(restored, { ...context, time: context.time + MEDIUM_MEMORY_SECONDS + 1 }), undefined)
  assert.equal(isNeuralMemory({ ...restored, recent: [{ ...restored.recent[0], material: 'branch', kind: 'berry_safe' }] }), false)
  assert.equal(isNeuralMemory({ ...restored, recent: [{ ...restored.recent[0], material: 'bone', kind: 'rub' }] }), false)
})
