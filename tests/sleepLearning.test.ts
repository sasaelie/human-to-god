import 'fake-indexeddb/auto'
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { deleteDB } from 'idb'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { eligibleEpisode, isNeuralMemory, trainNeuralMemory } from '../src/engine/brain/neuralMemory'
import { settleSleep, validSleepMemory } from '../src/engine/brain/sleepLearning'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { NeuralMemory } from '../src/types/neural'
import { isValidWorld } from '../src/storage/validateWorld'
import { WorldStorage } from '../src/storage/worldStorage'

function afterMeal(consolidation: boolean, wakeAt = 5) {
  const world = generateWorld(15)
  const person = world.humans[0], berry = world.resources[0]
  Object.assign(person, { hunger: 80, energy: 40, thirst: 0 })
  Object.assign(berry, { x: person.x, y: person.y, kind: 'berry_safe' })
  const brain = new NeuralLearningBrain()
  brain.decide = view => view.id !== person.id || view.time >= wakeAt ? { type: 'idle' }
    : view.time === 0 ? { type: 'interact', targetId: berry.id } : { type: 'sleep' }
  const game = new SimulationEngine(world, brain, undefined, { consolidation })
  return { world, game, person, brain }
}

test('même repas et même sommeil, seule la consolidation révise le résultat attendu et un futur arbitrage', () => {
  const a = afterMeal(false), b = afterMeal(true)
  for (const { game, world } of [a, b]) {
    game.advance(5.05)
    assert.ok(isValidWorld(world))
  }
  const p = b.person, control = a.person, last = p.consolidation?.last
  assert.ok(last && last.kind === 'berry_safe' && last.after > last.before && last.at === 4 && last.experiencedAt === 0)
  assert.equal(p.consolidation?.episodes, 1)
  assert.equal(p.consolidation?.session, undefined)
  assert.equal(p.consolidation?.routes, 0)
  assert.equal(p.neuralMemory?.learned, control.neuralMemory?.learned)
  assert.deepEqual(p.neuralMemory?.recent, control.neuralMemory?.recent)
  assert.deepEqual(p.knowledge, control.knowledge)
  assert.deepEqual(p.spatialMemory, control.spatialMemory)
  assert.deepEqual([p.energy, p.hunger, p.thirst, p.health], [control.energy, control.hunger, control.thirst, control.health])
  assert.equal(a.world.randomState, b.world.randomState)
  assert.equal(b.world.humans[1].consolidation, undefined)
  assert.ok(p.logs.some(line => line.includes('réexaminé')))
  const ordinary = new NeuralLearningBrain()
  const view = perceive(a.world, control)
  function later(neuralMemory?: NeuralMemory) {
    // At 420 s the episode has expired. Only the learned weights can break this close choice.
    const context = { time: 420, hunger: 75, thirst: 70, energy: 55 }
    return ordinary.decide({ ...view, ...context, neuralContext: context, neuralMemory, spatialMemory: [],
      waterKnowledge: { fresh_water: { value: 1, confidence: 0.6, thirstRelief: 1 }, salt_water: { value: 0, confidence: 0 } },
      nearby: [{ kind: 'berry_safe', id: 'food', x: p.x, y: p.y, distance: 0, inReach: true },
        { kind: 'fresh_water', id: 'water', x: p.x, y: p.y, distance: 0, inReach: true }],
    }, () => 0.99)
  }
  assert.deepEqual(later(control.neuralMemory), { type: 'interact', targetId: 'water' })
  assert.deepEqual(later(p.neuralMemory), { type: 'interact', targetId: 'food' })
})

test('sieste interrompue, pause et reprise IndexedDB à ×50 ne donnent aucune répétition gratuite', async t => {
  const short = afterMeal(true, 3)
  short.game.advance(4.5)
  assert.equal(short.person.consolidation?.episodes, 0)
  assert.equal(short.person.consolidation?.session, undefined)
  const { person, game, world, brain } = afterMeal(true)
  game.advance(3.95)
  assert.equal(person.consolidation?.episodes, 0)
  const name = 'sleep-' + t.name, db = new WorldStorage(name)
  t.after(async () => { await db.close(); await deleteDB(name) })
  await db.load()
  await db.save({ world, clock: game.clock })
  const snapshot = await db.load()
  assert.ok(snapshot)
  const copy = new SimulationEngine(snapshot.world, brain, snapshot.clock)
  copy.setSpeed(0)
  assert.equal(copy.advance(1000), 0)
  assert.equal(snapshot.world.humans[0].consolidation?.episodes, 0)
  copy.setSpeed(50)
  copy.advance(1.1 / 50)
  game.advance(1.1)
  assert.equal(person.consolidation?.episodes, 1)
  assert.deepEqual(snapshot.world, world)
  assert.ok(isValidWorld(snapshot.world))
  person.consolidation!.last!.at = 80
  assert.ok(!isValidWorld(world))
})

const spot = { x: 4, y: 4 }
function sample(time: number, harmful: boolean, memory?: NeuralMemory, illuminated = false) {
  return trainNeuralMemory(memory, { hunger: 72, energy: 80, thirst: 10, time }, {
    action: 'taste', kind: 'berry_safe', deltaHunger: harmful ? 0 : -35, deltaHealth: harmful ? -30 : 0, position: spot,
  }, illuminated)
}

test('la sélection écarte les essais expirés, déjà revus, remplacés ou postérieurs à l’endormissement', () => {
  const ordinary = sample(0, false)
  assert.equal(eligibleEpisode(ordinary, 299, 302), -1)
  assert.equal(eligibleEpisode(sample(0, false, undefined, true), 299, 302), 0)
  const changed = sample(10, true, ordinary)
  assert.equal(eligibleEpisode(changed, 5, 11), -1)
  assert.equal(eligibleEpisode(changed, 12, 15), 1)
  changed.retained[1].reviewedAt = 15
  assert.equal(eligibleEpisode(changed, 16, 20), -1)
  assert.ok(isNeuralMemory(changed, 20))
  changed.retained[1].reviewedAt = 999
  assert.ok(!isNeuralMemory(changed, 20))
})

test('blessure et réveil interrompent la période, une seule révision par essai et deux calculs par trajet', () => {
  const p = createFounder('human-1', 'Ayo', spot, () => 0.5)
  const brain = new NeuralLearningBrain()
  p.activity = 'sleeping'
  p.restStartEnergy = 30
  p.neuralMemory = sample(0, true)
  p.planning = { rows: [
    { from: 6, action: 1, to: 12, at: 1, seconds: 1, reward: -0.02, trials: 1, value: -0.02 },
    { from: 12, action: 8, to: null, at: 2, seconds: 0, reward: -1, trials: 1, value: -0.65 },
  ], cursor: 0, rehearsals: 0 }
  const rest = (a: number, b: number) => {
    for (let t = a; t < b; t++) settleSleep(p, t, t + 1, brain, true)
  }
  rest(3, 5)
  p.health -= 25
  rest(5, 8)
  assert.equal(p.consolidation?.episodes, 0)
  rest(8, 24)
  assert.equal(p.consolidation?.episodes, 1)
  assert.equal(p.consolidation?.routes, 2)
  assert.equal(p.consolidation?.session?.rounds, 3)
  assert.ok(p.consolidation!.last!.after < p.consolidation!.last!.before)
  assert.ok(validSleepMemory(p.consolidation, 24))
  assert.ok(!validSleepMemory({ ...p.consolidation, routes: -1 }, 24))
  assert.ok(!validSleepMemory({ ...p.consolidation, last: { ...p.consolidation?.last, kind: 'magic' } }, 24))
  p.activity = 'idle'
  rest(24, 25)
  p.activity = 'sleeping'
  rest(25, 30)
  assert.equal(p.consolidation?.episodes, 1)
  assert.equal(p.planning.rehearsals, 2)
  assert.equal(p.neuralMemory.learned, 1)
  assert.equal(p.neuralMemory.retained[0].context.time, 0)
})

test('ni une révélation seule ni un cerveau renvoyant des poids corrompus ne créent une expérience', () => {
  const world = generateWorld(15), person = world.humans[0], brain = new NeuralLearningBrain()
  new SimulationEngine(world).usePower({ power: 'illuminate', humanId: person.id })
  person.restStartEnergy = 35
  person.activity = 'sleeping'
  for (let tick = 0; tick < 4; tick++) settleSleep(person, tick, tick + 1, brain, true)
  assert.equal(person.neuralMemory, undefined)
  assert.equal(person.consolidation?.episodes, 0)
  const memory = sample(1, false)
  person.neuralMemory = structuredClone(memory)
  brain.reactivate = copy => { copy.inputWeights[0] = NaN; copy.retained[0].reward = 0; copy.learned++ }
  delete person.consolidation
  for (let tick = 4; tick < 8; tick++) settleSleep(person, tick, tick + 1, brain, true)
  assert.deepEqual(person.neuralMemory, memory)
})

test('quatre expériences avant de dormir donnent trois révisions distinctes, la quatrième attend un autre sommeil', () => {
  const human = createFounder('human-1', 'Ayo', spot, () => 0.5)
  const brain = new NeuralLearningBrain()
  const context = { hunger: 37, energy: 55, thirst: 72 }
  let memory = sample(0, false)
  memory = trainNeuralMemory(memory, { ...context, time: 1 }, {
    action: 'drink', kind: 'fresh_water', position: spot, deltaThirst: -50, deltaHunger: 0, deltaHealth: 0,
  })
  memory = trainNeuralMemory(memory, { ...context, time: 2, thirst: 22 }, {
    action: 'bite', kind: 'predator', position: spot, deltaHunger: 0, deltaHealth: -25,
  })
  memory = trainNeuralMemory(memory, { ...context, time: 3, thirst: 22 }, {
    action: 'taste', kind: 'berry_toxic', position: spot, deltaHunger: 0, deltaHealth: -30,
  })
  assert.equal(memory.retained.length, 4)
  human.neuralMemory = memory
  human.restStartEnergy = 55
  human.activity = 'sleeping'
  const original = structuredClone(memory)
  const dates = () => memory.retained.flatMap(item => item.reviewedAt === undefined ? [] : [item.reviewedAt]).sort((a, b) => a - b)
  for (let tick = 100; tick < 400; tick++) {
    const now = (tick + 1) / 20
    settleSleep(human, tick / 20, now, brain, true)
    assert.deepEqual(dates(), [8, 12, 16].filter(at => now >= at))
    assert.ok(validSleepMemory(human.consolidation, now))
  }
  assert.equal(human.consolidation?.episodes, 3)
  human.activity = 'idle'
  settleSleep(human, 20, 20.05, brain, true)
  human.activity = 'sleeping'
  for (let tick = 401; tick < 680; tick++) settleSleep(human, tick / 20, (tick + 1) / 20, brain, true)
  assert.deepEqual(dates(), [8, 12, 16, 23.05])
  assert.equal(human.consolidation?.episodes, 4)
  assert.equal(memory.learned, original.learned)
  assert.deepEqual(memory.recent, original.recent)
  assert.deepEqual(memory.retained.map(({ reviewedAt, ...facts }) => facts), original.retained)
  assert.ok(isNeuralMemory(memory, 34))
})

test('à durée égale, une grotte permet de consolider quand le vent ou le froid résiduel d’une cabane blessent', () => {
  function winter(roof: 'hut' | 'cave' | 'wind') {
    const { world, game, person } = afterMeal(true, 12)
    world.animals = []
    world.humans = [person]
    const cx = Math.floor(person.x), cy = Math.floor(person.y)
    world.tiles = world.tiles.map(() => ({ island: 'main', biome: 'grass', elevation: 0.4 }))
    if (roof === 'cave') world.tiles[cy * world.width + cx].biome = 'rock'
    if (roof === 'hut') world.huts = [{ x: cx + 0.5, y: cy + 0.5, id: 'hut-' + (cy * world.width + cx),
      builderId: person.id, frameKg: 3.6, coverKg: 0.54, residents: [person.id] }]
    world.weatherControl = 'wet'
    Object.assign(person, { thermalLoad: -72, wetness: 100, hunger: 40 })
    game.advance(12.05)
    return person
  }
  const inWind = winter('wind'), inHut = winter('hut'), sheltered = winter('cave')
  assert.ok(inHut.energy > inWind.energy && sheltered.energy > inHut.energy)
  assert.ok(sheltered.health > inHut.health && inHut.health > inWind.health)
  assert.equal(inHut.consolidation?.nap?.interrupted, 'injury')
  assert.equal(inHut.consolidation?.nap?.episodes, 0)
  const exposed = inWind.consolidation?.nap, rest = sheltered.consolidation?.nap
  assert.ok(exposed && rest)
  assert.equal(exposed.until - exposed.since, rest.until - rest.since)
  assert.ok(exposed.gained > 0)
  assert.equal(exposed.interrupted, 'injury')
  assert.equal(exposed.episodes, 0)
  assert.ok(rest.longest >= 3)
  assert.ok(rest.episodes > 0)
  assert.ok(sheltered.refuges?.some(place => place.restedAt !== undefined))
  assert.ok(validSleepMemory(sheltered.consolidation, 12.05))
  assert.ok(!validSleepMemory({ ...sheltered.consolidation, nap: { ...rest, until: 200 } }, 12.05))
})
