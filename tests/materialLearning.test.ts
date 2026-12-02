import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { describeThought } from '../src/engine/brain/describeThought'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { isNeuralMemory, predictNeuralValue, trainNeuralMemory } from '../src/engine/brain/neuralMemory'
import { createFounder } from '../src/engine/mapGenerator'
import { applyMaterialAction } from '../src/engine/materials'
import { applyDecision, learnFromBites, learnFromRest, perceive, senseContext } from '../src/engine/systems/interactionSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import type { MaterialKind, MaterialObject } from '../src/types/materials'
import type { World } from '../src/types/simulation'

const spot = { x: 4.5, y: 4.5 }
const brain = new NeuralLearningBrain()
const exploit = () => 0.99

function loose(id: string, kind: MaterialKind): MaterialObject {
  return { id, parts: [{ id, kind, mass: 0.25 }], location: { kind: 'ground', ...spot }, wetness: 0, abrasion: 0 }
}

function clearing(): World {
  const human = createFounder('human-1', 'Ayo', spot, () => 0.5)
  Object.assign(human, { energy: 100, hunger: 0, thirst: 0 })
  Object.assign(human.dna, { curiosity: 1, sociability: 1 })
  return { seed: 1, width: 10, height: 10, elapsedSeconds: 0, randomState: 1, humans: [human],
    islands: [{ id: 'main', name: 'Clairière', ...spot }], resources: [], animals: [], nextHumanId: 2, maxGeneration: 1,
    tiles: Array.from({ length: 100 }, () => ({ biome: 'grass', island: 'main', elevation: 0.5 })),
    objects: [loose('object-1', 'stone')] }
}

test('la curiosité fait essayer un geste générique, puis son effet observé modifie le choix devant un autre objet', () => {
  const world = clearing(), human = world.humans[0]
  const naive = perceive(world, human)
  assert.equal(naive.materialKnowledge, undefined)
  assert.ok(naive.materialOptions?.some(option => option.gesture === 'take' && option.targetId === 'object-1'))
  assert.notEqual(brain.decide(naive, exploit).type, 'manipulate')
  const draws = [0, 0.57]
  const trial = brain.decide(naive, () => draws.shift() ?? 0)
  assert.equal(trial.type, 'manipulate')
  if (trial.type !== 'manipulate') return
  assert.equal(trial.action.gesture, 'take')
  assert.match(describeThought(naive, trial), /ramasser/i)
  applyDecision(world, human, trial, brain, exploit)
  const observed = human.materialKnowledge?.[0]
  assert.ok(observed && observed.source === 'experience' && observed.change === 1 && observed.value < 0)
  assert.equal(world.objects?.[0].location.kind, 'carried')
  assert.ok(human.energy < 100 && human.neuralMemory)
  assert.ok(world.journal?.some(entry => entry.humanId === human.id && entry.category === 'human'))
  const recorded = structuredClone(human.materialKnowledge)
  applyDecision(world, human, trial, brain, exploit)
  assert.deepEqual(human.materialKnowledge, recorded, 'une intention périmée ne devient pas un essai')
  const next = clearing()
  next.objects![0].id = next.objects![0].parts[0].id = 'object-2'
  next.humans[0].materialKnowledge = recorded
  const remembered = brain.decide(perceive(next, next.humans[0]), exploit)
  assert.equal(remembered.type, 'manipulate')
  if (remembered.type === 'manipulate') assert.equal(remembered.action.targetId, 'object-2')

  const neighbour = createFounder('human-2', 'Ena', { x: spot.x + 0.4, y: spot.y }, () => 1)
  world.humans.push(neighbour)
  transmitCulture(world, () => 0)
  assert.equal(neighbour.materialKnowledge?.[0].source, 'testimony')
  assert.ok(neighbour.materialKnowledge![0].confidence < observed.confidence)
  assert.equal(neighbour.neuralMemory, undefined)
})

test('la même surface essayée avec deux matières donne deux souvenirs différents et guide le prochain frottement', () => {
  const world = clearing(), human = world.humans[0]
  const bone = loose('object-2', 'bone'), fibre = loose('object-3', 'fiber')
  bone.location = { kind: 'carried', humanId: human.id }
  world.objects!.push(bone, fibre)
  const initialHealth = human.health
  for (const otherId of ['object-3', 'object-1']) {
    applyDecision(world, human, { type: 'manipulate', action: { gesture: 'rub', targetId: bone.id, otherId } }, brain, exploit)
  }
  assert.ok(bone.abrasion > 0)
  const knowledge = human.materialKnowledge!
  const success = knowledge.find(practice => practice.otherMaterial === 'stone')
  const failure = knowledge.find(practice => practice.otherMaterial === 'fiber')
  assert.equal(success?.change, 1)
  assert.equal(failure?.change, 0)
  assert.ok(success && failure && success.value < 0 && failure.value < 0)
  assert.equal(human.health, initialHealth)
  const chosen = brain.decide(perceive(world, human), exploit)
  assert.ok(chosen.type === 'manipulate' && chosen.action.gesture === 'rub')
  assert.equal(chosen.action.otherId, 'object-1')
  assert.ok(human.logs.some(line => line.includes('sans modification')))
  assert.ok(human.neuralMemory)
  const context = { time: 0, hunger: 0, thirst: 0, energy: 100 }
  const successful = trainNeuralMemory(undefined, context, {
    action: 'manipulate', kind: 'rub', deltaHealth: 0, deltaHunger: 0, deltaEnergy: -0.8, changed: true, position: spot,
  })
  const unsuccessful = trainNeuralMemory(undefined, context, {
    action: 'manipulate', kind: 'rub', deltaHealth: 0, deltaHunger: 0, deltaEnergy: -0.8, changed: false, position: spot,
  })
  const cost = predictNeuralValue(unsuccessful, context, 'rub')
  assert.ok(cost < 0)
  assert.equal(predictNeuralValue(successful, context, 'rub'), cost, 'à effort égal, modifier la matière compte comme une observation et ne restaure aucune jauge')
})

test('enfiler une peau ne révèle sa protection qu’après une morsure effectivement interceptée', () => {
  const world = clearing(), human = world.humans[0], skin = loose('object-2', 'hide')
  skin.parts[0].species = 'deer'
  skin.location = { kind: 'carried', humanId: human.id }
  world.objects!.push(skin)
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'wear', targetId: skin.id } }, brain, exploit)
  assert.equal(human.hide, 'deer')
  assert.ok(human.materialKnowledge && human.materialKnowledge[0].value <= 0)
  const samples = human.neuralMemory!.learned
  world.animals.push({ id: 'animal-1', kind: 'predator', species: 'wolf', ...spot })
  const bites = updateWildlife(world, 0.05, () => 0)
  assert.ok(bites.some(bite => bite.humanId === human.id && bite.hideIntercepted))
  learnFromBites(world, bites, brain)
  assert.equal(human.health, 100)
  assert.ok(human.materialKnowledge[0].value > 0)
  assert.equal(human.neuralMemory!.learned, samples + 1, 'l’impact reste un seul épisode vécu')
})

test('les anciens poids restent utilisables et les gestes non essayés restent neutres', () => {
  const context = { time: 0, energy: 85, hunger: 5, thirst: 8 }
  const memory = trainNeuralMemory(undefined, context, {
    action: 'rest', kind: 'rest', deltaHealth: 0, deltaHunger: 0, deltaEnergy: 1, position: spot,
  })
  // Version 1 was shipped with eleven outputs, each with eight weights and a bias.
  const legacy = { ...memory, outputWeights: memory.outputWeights.slice(0, 11 * 9) }
  assert.ok(isNeuralMemory(legacy))
  assert.equal(predictNeuralValue(legacy, context, 'rest'), predictNeuralValue(memory, context, 'rest'))
  assert.equal(predictNeuralValue(legacy, context, 'rub'), 0)
  const updated = trainNeuralMemory(legacy, { ...context, time: 1 }, {
    action: 'manipulate', kind: 'rub', deltaHealth: 0, deltaHunger: 0, deltaEnergy: -2, changed: false, position: spot,
  })
  assert.ok(isNeuralMemory(updated))
  assert.ok(predictNeuralValue(updated, context, 'rub') < 0)
  assert.equal(predictNeuralValue(updated, context, 'join'), 0)
  assert.equal(legacy.outputWeights.length, 99)
})

test('un témoin éveillé apprend le geste et son effet visible sans éprouver l’effort de l’auteur', () => {
  const world = clearing(), actor = world.humans[0]
  const witness = createFounder('human-2', 'Uma', { x: 4.5, y: 4.8 }, exploit)
  const asleep = createFounder('human-3', 'Ena', { x: 3.9, y: 4.5 }, exploit)
  const behindRidge = createFounder('human-4', 'Noam', { x: 6.5, y: 4.5 }, exploit)
  const distant = createFounder('human-5', 'Aya', { x: 1, y: 1 }, exploit)
  const acrossWater = createFounder('human-6', 'Alma', { x: 4.5, y: 2.5 }, exploit)
  asleep.activity = 'sleeping'
  world.humans.push(witness, asleep, behindRidge, distant, acrossWater)
  world.tiles[4 * world.width + 5] = { biome: 'rock', elevation: 0.8, island: 'main' }
  world.tiles[3 * world.width + 4] = { biome: 'deep_water', elevation: -1, island: null }
  const energyBefore = witness.energy
  applyDecision(world, actor, { type: 'manipulate', action: { gesture: 'take', targetId: 'object-1' } }, brain, exploit)
  const observed = witness.materialKnowledge?.[0], done = actor.materialKnowledge?.[0]
  assert.ok(observed && done && observed.source === 'observation')
  assert.equal(observed.gesture, 'take')
  assert.equal(observed.change, 1)
  assert.ok(done.value < 0 && observed.value === 0 && observed.confidence < done.confidence)
  assert.equal(witness.energy, energyBefore)
  assert.equal(witness.neuralMemory, undefined)
  assert.ok(witness.logs.some(line => line.includes(actor.name) && line.includes('a changé de place')))
  assert.equal(acrossWater.materialKnowledge?.[0].source, 'observation')
  for (const other of [asleep, behindRidge, distant]) assert.equal(other.materialKnowledge, undefined)

  const bone = loose('object-2', 'bone')
  bone.location = { kind: 'carried', humanId: actor.id }
  world.objects!.push(bone, loose('object-3', 'fiber'))
  applyDecision(world, actor, { type: 'manipulate', action: { gesture: 'rub', targetId: bone.id, otherId: 'object-3' } }, brain, exploit)
  const failed = witness.materialKnowledge?.find(practice => practice.gesture === 'rub')
  assert.ok(failed && failed.change === 0 && failed.source === 'observation')
  assert.ok(witness.logs.some(line => line.includes('aucune modification visible')))
})

test('un témoin voit la peau passer sur les épaules, sans éprouver la chaleur du porteur', () => {
  for (const fromBody of [true, false]) {
    const world = clearing(), actor = world.humans[0]
    const witness = createFounder('human-2', 'Aya', { x: 6.5, y: 4.5 }, exploit)
    world.humans.push(witness)
    // The impact has lowered what used to be a ridge between their eyes and hands.
    world.tiles[4 * world.width + 5].elevation = 0.57
    world.craters = [{ x: 5.5, y: 4.5, radius: 2, depth: 0.24 }]
    if (fromBody) {
      world.remains = [{ ...spot, species: 'deer', sourceId: 'animal-1', decay: 0 }]
      applyDecision(world, actor, { type: 'takeHide', targetId: 'animal-1' }, brain, () => 0)
    } else {
      const skin = loose('object-2', 'hide')
      skin.parts[0].species = 'deer'
      skin.location = { kind: 'carried', humanId: actor.id }
      world.objects!.push(skin)
      applyDecision(world, actor, { type: 'manipulate', action: { gesture: 'wear', targetId: skin.id } }, brain, exploit)
    }
    assert.equal(actor.hide, 'deer')
    const observed = witness.materialKnowledge?.find(practice => practice.gesture === 'wear')
    assert.equal(observed?.source, 'observation')
    assert.equal(observed.value, 0)
    assert.equal(witness.neuralMemory, undefined)
    assert.equal(witness.hide, undefined)
    assert.ok(witness.logs.some(entry => entry.includes('la peau couvrait ses épaules')))
  }
})

test('un même humain garde le lieu et la différence de récupération de deux repos sous une pluie froide', () => {
  const world = clearing(), human = world.humans[0]
  const support = loose('object-2', 'branch'), skin = loose('object-3', 'hide')
  support.parts[0].mass = 0.6
  skin.parts[0].mass = 1.4
  support.location = { kind: 'carried', humanId: human.id }
  skin.location = { kind: 'carried', humanId: human.id }
  world.objects!.push(support, skin)
  assert.ok(applyMaterialAction(world, human, { gesture: 'join', targetId: support.id, otherId: skin.id })?.joined)
  assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: support.id })?.success)
  const weather = { weather: 'rain', season: 'autumn', temperature: 4, windKph: 30 } as const
  const rest = (x: number) => {
    Object.assign(human, { x, energy: 30, hunger: 35, thirst: 25, wetness: 60 })
    const context = senseContext(world, human, weather.temperature)
    applyDecision(world, human, { type: 'sleep' }, brain, exploit, [], undefined, context)
    updatePhysiology(world, 1, exploit, weather)
    world.elapsedSeconds++
    learnFromRest(world, human, brain)
    return human.energy - 30
  }
  assert.equal(human.restKnowledge, undefined)
  assert.equal(human.neuralMemory, undefined)
  const first = rest(7.5), second = rest(spot.x)
  assert.ok(second > first && first > 0)
  const episodes = human.neuralMemory as ReturnType<typeof trainNeuralMemory> | undefined
  assert.ok(episodes)
  const [outside, underneath] = episodes.recent
  assert.deepEqual(outside.position, { x: 7.5, y: spot.y })
  assert.deepEqual(underneath.position, spot)
  assert.equal(outside.context.canopyCover, 0)
  assert.ok((underneath.context.canopyCover ?? 0) > 0.4)
  assert.equal(underneath.context.wetness, outside.context.wetness)
  assert.equal(underneath.context.temperature, outside.context.temperature)
  assert.ok(underneath.reward > outside.reward)
  assert.equal(human.belief, undefined)
})
