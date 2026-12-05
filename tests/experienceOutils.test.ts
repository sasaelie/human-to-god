import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deleteDB } from 'idb'
import type { Experience } from '../src/engine/brain/AgentBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { predictNeuralValue, trainNeuralMemory } from '../src/engine/brain/neuralMemory'
import { generateWorld } from '../src/engine/mapGenerator'
import { applyMaterialAction, depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive, senseContext } from '../src/engine/systems/interactionSystem'
import { isValidWorld } from '../src/storage/validateWorld'
import { WorldStorage } from '../src/storage/worldStorage'
import type { CraftedImplementKind, MaterialKind } from '../src/types/materials'

const random = () => 0.5

test('chaque outil façonné entraîne une seule expérience personnelle du geste et de son coût réel', () => {
  const world = generateWorld(482), human = world.humans[0], witness = world.humans[1]
  Object.assign(witness, { x: human.x, y: human.y })
  const brain = new NeuralLearningBrain(), seen: Experience[] = []
  brain.observeOutcome = (memory, context, experience) => {
    seen.push(experience)
    return trainNeuralMemory(memory, context, experience)
  }
  const game = new SimulationEngine(world, brain)
  assert.ok(game.usePower({ power: 'illuminate', humanId: human.id }).ok)
  assert.equal(human.neuralMemory?.learned ?? 0, 0)
  const recipes: [CraftedImplementKind, MaterialKind, number][] = [
    ['scraper', 'stone', 3], ['mallet', 'branch', 3], ['huntingStaff', 'branch', 2], ['stoneAxe', 'stone', 4],
  ]
  const position = { x: human.x, y: human.y }
  for (const [kind, material, cost] of recipes) {
    const piece = depositMaterial(world, material, position)!
    const action = { type: 'craftImplement', kind, targetId: piece.id } as const
    const before = human.energy, context = senseContext(world, human)
    const priorEvents = seen.length
    applyDecision(world, human, action, brain, random)
    assert.equal(piece.implement?.kind, kind)
    assert.equal(human.energy, before - cost)
    assert.equal(seen.length, priorEvents + 1)
    assert.deepEqual(seen.at(-1), { action: 'craftImplement', kind, material, objectId: piece.id,
      deltaEnergy: human.energy - before, deltaHealth: 0, deltaHunger: 0, position })
    const episode = human.neuralMemory?.recent.at(-1)
    assert.equal(episode?.kind, kind)
    assert.deepEqual(episode?.position, position)
    assert.deepEqual(episode?.context, context)
    assert.equal(episode?.reward, -cost / 25)
    const journalAfter = [...human.logs]
    assert.match(journalAfter.at(-1) ?? '', /façonné/)
    applyDecision(world, human, action, brain, random)
    assert.equal(seen.length, priorEvents + 1)
    assert.deepEqual(human.logs, journalAfter)
    assert.equal(human.energy, before - cost)
  }
  assert.equal(witness.neuralMemory?.learned ?? 0, 0)
  assert.equal(human.neuralMemory?.learned, 4)
  assert.ok(isValidWorld(world))
})

test('le réseau 0.14.1 retrouve sa prédiction après reprise puis mémorise le premier façonnage dans une nouvelle ligne', async t => {
  const name = 'htg-outil-memoire-0141'
  const writer = new WorldStorage(name), reader = new WorldStorage(name)
  t.after(async () => { await writer.close(); await reader.close(); await deleteDB(name) })
  const world = generateWorld(73), human = world.humans[0]
  const game = new SimulationEngine(world), brain = new NeuralLearningBrain()
  assert.ok(game.usePower({ power: 'illuminate', humanId: human.id }).ok)
  const pos = { x: human.x, y: human.y }, context = senseContext(world, human)
  const legacy = trainNeuralMemory(undefined, context, { action: 'tasteMeat', kind: 'cookedMeat',
    position: pos, deltaEnergy: 0, deltaHealth: 0, deltaHunger: -30 })
  // The 0.14.1 model has 21 outputs, each with eight weights and a bias.
  legacy.outputWeights = legacy.outputWeights.slice(0, 21 * 9)
  human.neuralMemory = legacy
  assert.ok(isValidWorld(world))
  const expected = predictNeuralValue(legacy, context, 'cookedMeat')
  assert.ok(expected > 0)
  const stock = depositMaterial(world, 'stone', pos)!
  await writer.load()
  await writer.save({ world, clock: game.clock })
  const restored = (await reader.load())!.world, actor = restored.humans[0]
  assert.deepEqual(actor.neuralMemory, legacy)
  assert.equal(predictNeuralValue(actor.neuralMemory, context, 'cookedMeat'), expected)
  assert.equal(predictNeuralValue(actor.neuralMemory, context, 'mallet'), 0)
  const action = { type: 'craftImplement', kind: 'mallet', targetId: stock.id } as const
  applyDecision(restored, actor, action, brain, random)
  assert.ok(isValidWorld(restored))
  assert.ok(actor.neuralMemory && actor.neuralMemory.outputWeights.length === 25 * 9)
  assert.equal(actor.neuralMemory.learned, legacy.learned + 1)
  assert.ok(predictNeuralValue(actor.neuralMemory, context, 'mallet') < 0)
  assert.equal(predictNeuralValue(actor.neuralMemory, context, 'scraper'), 0)
  await reader.save({ world: restored, clock: game.clock })
  const again = (await writer.load())!.world
  assert.deepEqual(again.humans[0].neuralMemory, actor.neuralMemory)
  assert.deepEqual(again.humans[0].neuralMemory?.recent.map(e => e.kind), ['cookedMeat', 'mallet'])
})

test('à coût de trajet égal, le souvenir du façonnage peut départager deux gestes futurs', () => {
  const world = generateWorld(482), actor = world.humans[0], brain = new NeuralLearningBrain()
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: actor.id }).ok)
  const pos = { x: actor.x, y: actor.y }
  const initial = depositMaterial(world, 'stone', pos)!
  applyDecision(world, actor, { type: 'craftImplement', kind: 'scraper', targetId: initial.id }, brain, random)
  // The actor lends the old tool to a neighbour; only one unworked stone remains to shape here.
  assert.ok(applyMaterialAction(world, actor, { gesture: 'drop', targetId: initial.id }))
  const neighbour = world.humans[1]
  Object.assign(neighbour, pos)
  assert.ok(applyMaterialAction(world, neighbour, { gesture: 'take', targetId: initial.id }))
  const fresh = depositMaterial(world, 'stone', pos)!
  const sight = perceive(world, actor)
  const options = sight.workshop!.options.filter(site => site.id === fresh.id && site.kind !== 'stoneAxe')
  assert.equal(options.length, 2)
  // Hold all other perceptions fixed to compare the two immediately executable gestures alone.
  const available = { ...sight, nearby: [], energy: 90, hunger: 0, thirst: 0, thermalLoad: 0,
    socialLife: undefined, canoe: undefined, huts: undefined, campCooking: undefined, illuminationProject: undefined,
    workshop: { equipped: {}, options } }
  assert.deepEqual(brain.decide({ ...available, neuralMemory: undefined }, random),
    { type: 'craftImplement', kind: 'scraper', targetId: fresh.id })
  assert.deepEqual(brain.decide(available, random), { type: 'craftImplement', kind: 'mallet', targetId: fresh.id })
})
