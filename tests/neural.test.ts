import { requestMeeting } from './courtshipFixture'
import { depositMaterial } from '../src/engine/materials'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { EntityExperience } from '../src/engine/brain/AgentBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { neuralMemoryCounts, predictNeuralValue, trainNeuralMemory } from '../src/engine/brain/neuralMemory'
import { TICK_SECONDS } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'
import type { NeuralContext, NeuralMemory } from '../src/types/neural'
import type { Tile, World } from '../src/types/simulation'

const context: NeuralContext = { time: 0, hunger: 70, energy: 70, thirst: 20 }
const spot = { x: 5.5, y: 5.5 }
const choice = () => 0.99
const neutral = { value: 0, confidence: 0 }

function meadow(biome: 'grass' | 'forest' = 'grass'): World {
  const human = createFounder('human-1', 'Ayo', spot, () => 0.5)
  Object.assign(human, { hunger: context.hunger, energy: context.energy, thirst: context.thirst })
  return {
    width: 14, height: 12, seed: 1, elapsedSeconds: 0, randomState: 1,
    tiles: Array.from({ length: 14 * 12 }, (): Tile => ({ biome, island: 'main', elevation: 0.5 })),
    islands: [{ id: 'main', name: 'Clairière', ...spot }],
    humans: [human], animals: [], resources: [], nextHumanId: 2, maxGeneration: 1,
  }
}

function taste(damaging: boolean): EntityExperience {
  // The subject is deliberately the same in both controls. Only measured outcomes vary.
  return { action: 'taste', kind: 'berry_safe', position: spot, deltaHealth: damaging ? -30 : 0, deltaHunger: damaging ? 0 : -35 }
}

function repeat(damaging: boolean, start = 0, previous?: NeuralMemory): NeuralMemory {
  let memory = trainNeuralMemory(previous, { ...context, time: start }, taste(damaging))
  for (let n = 1; n < 16; n++) memory = trainNeuralMemory(memory, { ...context, time: start + n }, taste(damaging))
  return memory
}

test('des conséquences opposées entraînent des poids opposés et inversent le trajet à perception, table et hasard identiques', () => {
  const world = meadow()
  const human = world.humans[0]
  const plant = { id: 'resource-1', kind: 'berry_safe' as const, x: spot.x + 3, y: spot.y, regrowthRemaining: 0 }
  world.resources.push(plant)
  // After both episodic windows have expired, the persistent weights are the remaining signal.
  world.elapsedSeconds = 600
  const probe = { ...context, time: world.elapsedSeconds }
  const beneficial = repeat(false), harmful = repeat(true)
  assert.equal(predictNeuralValue(undefined, probe, plant.kind), 0)
  assert.equal(predictNeuralValue(beneficial, probe, 'predator'), 0)
  assert.ok(predictNeuralValue(beneficial, probe, plant.kind) > 0)
  assert.ok(predictNeuralValue(harmful, probe, plant.kind) < 0)

  function displacement(memory: NeuralMemory) {
    const replay = structuredClone(world)
    const learner = replay.humans[0]
    learner.neuralMemory = memory
    const brain = new NeuralLearningBrain()
    const perception = perceive(replay, learner)
    assert.deepEqual(perception.knowledge.berry_safe, neutral)
    assert.deepEqual(perception.spatialMemory, [])
    const action = brain.decide(perception, choice)
    const before = Math.hypot(learner.x - plant.x, learner.y - plant.y)
    applyDecision(replay, learner, action, brain, choice)
    updatePhysiology(replay, TICK_SECONDS, choice)
    return Math.hypot(learner.x - plant.x, learner.y - plant.y) - before
  }
  assert.ok(displacement(beneficial) < 0, 'la prédiction positive rapproche la personne de la baie')
  assert.ok(displacement(harmful) > 0, 'la prédiction négative augmente la distance à la même baie')
  assert.equal(human.neuralMemory, undefined)
})

test('une expérience contraire révise la prédiction, les répétitions peuvent en inverser le signe', () => {
  const first = repeat(false)
  const next = trainNeuralMemory(first, { ...context, time: 16 }, taste(true))
  const later = { ...context, time: 700 }
  const score = (memory: NeuralMemory) => predictNeuralValue(memory, later, 'berry_safe')
  assert.ok(score(next) < score(first))
  assert.ok(score(repeat(true, 17, next)) < 0)
  assert.equal(first.learned, 16, 'l’accumulation ne réécrit pas le modèle précédent')
})

test('les mémoires courte et moyenne expirent en temps simulé, le modèle conserve les effets acquis', () => {
  const memory = repeat(false)
  const immediate = neuralMemoryCounts(memory, 16)
  assert.ok(immediate.short > 0 && immediate.short <= 8)
  assert.ok(immediate.medium > 0 && immediate.medium <= 16)
  const afterShort = neuralMemoryCounts(memory, 50)
  assert.equal(afterShort.short, 0)
  assert.ok(afterShort.medium > 0)
  const afterMedium = neuralMemoryCounts(memory, 400)
  assert.equal(afterMedium.short, 0)
  assert.equal(afterMedium.medium, 0)
  assert.equal(afterMedium.long, immediate.long)
  assert.ok(afterMedium.long > 0)
  assert.ok(predictNeuralValue(memory, { ...context, time: 400 }, 'berry_safe') > 0)
})

test('le moteur par défaut entraîne uniquement la personne qui subit la conséquence physique', () => {
  const world = meadow()
  const learner = world.humans[0]
  const witness = createFounder('human-2', 'Uma', { x: 12.5, y: 9.5 }, () => 0.5)
  witness.nextDecisionAt = 100
  world.nextHumanId = 3
  world.humans.push(witness)
  world.resources.push({ id: 'resource-1', kind: 'berry_toxic', x: learner.x + 0.25, y: learner.y, regrowthRemaining: 0 })
  const engine = new SimulationEngine(world)
  // It is the default policy, its senses and a real berry that generate this example.
  for (let tick = 0; tick < 60 && learner.health === 100; tick++) engine.advance(TICK_SECONDS)
  assert.equal(learner.health, 70)
  assert.ok(learner.neuralMemory)
  assert.ok(predictNeuralValue(learner.neuralMemory, { ...context, time: world.elapsedSeconds }, 'berry_toxic') < 0)
  assert.equal(witness.neuralMemory, undefined)
  const learned = structuredClone(learner.neuralMemory)
  const result = engine.usePower({ power: 'teach', humanId: witness.id, kinds: ['fresh_water', 'basket'] })
  assert.ok(result.ok)
  assert.deepEqual(witness.craftKnowledge, { value: 1, confidence: 1 })
  assert.equal(witness.neuralMemory, undefined)
  assert.deepEqual(learner.neuralMemory, learned)
  // Both parents meet the same physical reproduction requirements as in regular play.
  for (const parent of [learner, witness]) {
    Object.assign(parent, { ...spot, age: 24, health: 100, hunger: 5, energy: 90, reproductionCooldown: 0, slowRemaining: 0, activity: 'idle' })
  }
  requestMeeting(world, learner, witness)
  updatePhysiology(world, TICK_SECONDS, choice)
  resolveHumanBirths(world, choice, world.elapsedSeconds + TICK_SECONDS)
  const child = world.humans.find(h => h.parentIds?.includes(learner.id))
  assert.ok(child)
  assert.equal(child.neuralMemory, undefined)
  assert.deepEqual(child.knowledge.berry_toxic, neutral)
})

test('les fibres tressées améliorent la maîtrise du geste, seule sa conséquence corporelle nourrit la valeur neuronale', () => {
  const brain = new NeuralLearningBrain()
  for (const success of [true, false]) {
    const world = meadow('forest')
    const human = world.humans[0]
    human.energy = 100
    depositMaterial(world, 'fiber', human)
    const before = perceive(world, human)
    assert.ok(before.fibresHere)
    applyDecision(world, human, { type: 'weave' }, brain, () => success ? 0.2 : 0.9)
    assert.equal(human.basket !== undefined, success)
    assert.ok(human.energy < 100)
    assert.ok(human.neuralMemory)
    const score = predictNeuralValue(human.neuralMemory, { ...context, energy: 100 }, 'basket')
    assert.ok(score < 0)
    assert.equal(human.craftKnowledge?.fluency, Number(success))
    assert.equal(predictNeuralValue(human.neuralMemory, context, 'hide'), 0)
  }
})

test('la même baie reçoit un retour nul à satiété et une valeur positive si seule l’énergie se rétablit', () => {
  const brain = new NeuralLearningBrain()
  function tasteAtEnergy(energy: number) {
    const world = meadow(), human = world.humans[0]
    Object.assign(human, { energy, hunger: 0, thirst: 0 })
    world.resources.push({ id: 'resource-1', kind: 'berry_safe', ...spot, regrowthRemaining: 0 })
    applyDecision(world, human, { type: 'interact', targetId: 'resource-1' }, brain, choice)
    return human
  }
  const full = tasteAtEnergy(100), tired = tasteAtEnergy(50)
  assert.equal(full.knowledge.berry_safe.value, 0)
  assert.equal(full.neuralMemory?.recent.at(-1)?.reward, 0)
  assert.equal(tired.hunger, 0)
  assert.equal(tired.energy, 60)
  assert.equal(tired.knowledge.berry_safe.hungerRelief, undefined)
  assert.ok((tired.knowledge.berry_safe.energyRelief ?? 0) > 0)
  assert.equal(tired.knowledge.berry_safe.value, tired.neuralMemory?.recent.at(-1)?.reward)
  const rest = brain.learn(neutral, { action: 'rest', kind: 'rest', position: spot, deltaEnergy: 10, deltaHealth: 0, deltaHunger: 0 })
  assert.equal(rest.value, tired.knowledge.berry_safe.value, 'le même gain d’énergie a la même valeur quel que soit le geste')
  assert.ok(tired.logs.some(entry => entry.includes('repris 10 points d’énergie')))
})

test('à cibles identiques, changer le besoin inverse le choix selon ce qui a réellement été soulagé', () => {
  const world = meadow(), human = world.humans[0]
  const brain = new NeuralLearningBrain()
  const plants = ['berry_safe', 'berry_toxic'] as const
  for (const [i, kind] of plants.entries()) world.resources.push({
    id: 'resource-' + i, kind, x: spot.x + (i ? 1 : -1), y: spot.y, regrowthRemaining: 0,
  })
  // Controlled counterfactual: sensory labels and distances stay fixed. Only each trial's measured effect changes.
  for (const [i, kind] of plants.entries()) human.knowledge[kind] = brain.learn(neutral, {
    action: 'taste', kind, position: spot, deltaHealth: 0, deltaHunger: i ? 0 : -35, deltaEnergy: i ? 15 : 0,
  })
  Object.assign(human, { hunger: 90, thirst: 0, energy: 100 })
  assert.deepEqual(brain.decide(perceive(world, human), choice), { type: 'interact', targetId: 'resource-0' })
  Object.assign(human, { hunger: 0, energy: 10 })
  assert.deepEqual(brain.decide(perceive(world, human), choice), { type: 'interact', targetId: 'resource-1' })
})
