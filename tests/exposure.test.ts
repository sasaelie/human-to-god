import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { MEDIUM_MEMORY_SECONDS, predictNeuralValue } from '../src/engine/brain/neuralMemory'
import { markBurned } from '../src/engine/burnScars'
import { climateAt, climateOf, SEASON_SECONDS, type Climate } from '../src/engine/climate'
import { canopyCoverAt } from '../src/engine/exposure'
import { addSpring } from '../src/engine/hydrology'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import { generateWorld } from '../src/engine/mapGenerator'
import { applyDecision, learnFromRest, senseContext } from '../src/engine/systems/interactionSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'

const coldSnow: Climate = { season: 'winter', weather: 'snow', temperature: -4, windKph: 32 }
const springRain: Climate = { season: 'spring', weather: 'rain', temperature: 10, windKph: 8 }
const draw = () => 0.5

function clearing() {
  const world = generateWorld(7)
  world.width = 12
  world.height = 9
  world.tiles = Array.from({ length: 108 }, () => ({ island: 'main', biome: 'grass', elevation: 0.5 }))
  world.forestRecruits = [{ id: 'tree-young-1', species: 'oak', x: 3.5, y: 4.5, bornAt: 0,
    parentIds: ['tree-1', 'tree-2'], generation: 2 }]
  world.elapsedSeconds = 8 * SEASON_SECONDS
  world.humans.length = 1
  Object.assign(world.humans[0], { x: 8.5, y: 4.5, energy: 30, activity: 'idle' })
  return world
}

test('un même humain apprend un effet du feuillage sur le repos à partir de gains physiques différents', () => {
  const world = clearing()
  const human = world.humans[0]
  const brain = new NeuralLearningBrain()
  // Two sites, one mature tree. Only the degree of exposure differs between trials.
  const positionForTrial = (x: number) => {
    Object.assign(human, { x, hunger: 20, thirst: 20, wetness: 70, energy: 30 })
    return senseContext(world, human, coldSnow.temperature)
  }
  for (let trial = 0; trial < 32; trial++) {
    const sensations = positionForTrial(trial % 2 === 0 ? 3.5 : 8.5)
    applyDecision(world, human, { type: 'sleep' }, brain, draw, [], undefined, sensations)
    updatePhysiology(world, 1, draw, coldSnow)
    world.elapsedSeconds++
    learnFromRest(world, human, brain)
  }
  // After the episodic traces expire, compare two previously untested positions.
  world.elapsedSeconds += MEDIUM_MEMORY_SECONDS + 1
  const nearCrown = positionForTrial(3.9)
  const open = positionForTrial(9)
  const underTree = predictNeuralValue(human.neuralMemory, nearCrown, 'rest')
  const inOpen = predictNeuralValue(human.neuralMemory, open, 'rest')
  assert.ok(underTree > inOpen, 'le modèle retient la différence entre les deux situations')
  assert.equal(human.belief, undefined)
})

test('le vent évolue de manière reproductible et régler la pluie ne le change pas', () => {
  const world = clearing()
  const winds = new Set<number>()
  for (let at = 0; at < 30 * SECONDS_PER_DAY; at += SECONDS_PER_DAY / 4) {
    const speed = climateAt(7, at).windKph
    assert.ok(speed >= 0 && speed <= 36)
    winds.add(speed)
    world.weatherControl = 'wet'
    assert.equal(climateOf(world, at).windKph, speed)
    world.weatherControl = 'dry'
    assert.equal(climateOf(world, at).windKph, speed)
  }
  assert.ok(winds.size > 5)
})

test('la protection se limite au feuillage adulte vivant et disparaît si les racines brûlent ou sont inondées', () => {
  const world = clearing()
  const tree = world.forestRecruits![0]
  world.elapsedSeconds = 0
  assert.equal(canopyCoverAt(world, tree.x, tree.y), 0)
  world.elapsedSeconds += 8 * SEASON_SECONDS
  const underTree = canopyCoverAt(world, tree.x, tree.y)
  const fringe = canopyCoverAt(world, tree.x + 1.2, tree.y)
  assert.ok(underTree > fringe && fringe > 0 && underTree < 1)
  assert.equal(canopyCoverAt(world, tree.x + 3, tree.y), 0)
  const flooded = structuredClone(world)
  assert.equal(canopyCoverAt(flooded, tree.x, tree.y), underTree)
  assert.ok(addSpring(flooded, tree))
  assert.equal(canopyCoverAt(flooded, tree.x, tree.y), 0)
  markBurned(world, Math.floor(tree.y) * world.width + Math.floor(tree.x))
  assert.equal(canopyCoverAt(world, tree.x, tree.y), 0)
})

test('pluie, neige, feuillage et immersion mouillent le corps à des vitesses distinctes', () => {
  const world = clearing()
  const human = world.humans[0]
  const openCell = Math.floor(human.y) * world.width + Math.floor(human.x)
  const wetAfter = (climate: Climate) => {
    delete human.wetness
    updatePhysiology(world, 1, draw, climate)
    return human.wetness ?? 0
  }
  const rain = wetAfter(springRain)
  const snow = wetAfter(coldSnow)
  assert.ok(rain > snow && snow > 0)
  human.x = world.forestRecruits![0].x
  const shelteredRain = wetAfter(springRain)
  assert.ok(shelteredRain > 0 && shelteredRain < rain)
  human.x = 8.5
  const clear: Climate = { ...springRain, weather: 'clear' }
  world.tiles[openCell].freshwater = 'spring'
  assert.equal(wetAfter(clear), 0)
  world.tiles[openCell].freshwater = 'river'
  assert.ok(wetAfter(clear) > rain)
  world.tiles[openCell] = { biome: 'shallow_water', island: null, elevation: -0.1 }
  assert.ok(wetAfter(clear) > rain)
  updatePhysiology(world, 20, draw, clear)
  assert.equal(human.wetness, 100)
  human.x -= 1
  updatePhysiology(world, 1, draw, clear)
  assert.ok(human.wetness! > 0 && human.wetness! < 100)
  updatePhysiology(world, 200, draw, clear)
  assert.equal(human.wetness, 0)
})

test('sur terre le corps sèche plus vite sous un vent sec ou dans un air plus chaud', () => {
  const world = clearing()
  const human = world.humans[0]
  const dryAfter = (temperature: number, windKph: number) => {
    human.wetness = 80
    updatePhysiology(world, 4, draw, { season: 'spring', weather: 'clear', temperature, windKph })
    return human.wetness
  }
  const mild = dryAfter(12, 0)
  assert.ok(dryAfter(25, 0) < mild)
  assert.ok(dryAfter(12, 20) < mild)
})

test('au froid, la récupération sous un arbre et la récompense du repos suivent l’exposition vécue', () => {
  const world = clearing()
  const rest = (x: number, wetness: number, windKph: number) => {
    const trial = structuredClone(world)
    const human = trial.humans[0]
    Object.assign(human, { activity: 'sleeping', restStartEnergy: human.energy, x, wetness })
    updatePhysiology(trial, 1, draw, { ...coldSnow, windKph })
    assert.equal(human.restKnowledge?.confidence ?? 0, 0)
    learnFromRest(trial, human, new LocalLearningBrain())
    const gain = (human.energy - world.humans[0].energy).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
    assert.ok(human.logs.some(line => line.includes(`+${gain} lors de ce repos`)))
    return { energy: human.energy, learned: human.restKnowledge?.value ?? 0 }
  }
  const drenched = rest(8.5, 85, 32)
  const sheltered = rest(3.5, 85, 32)
  assert.ok(sheltered.energy > drenched.energy && sheltered.learned > drenched.learned)
  assert.ok(drenched.learned > 0)
  assert.ok(rest(8.5, 0, 32).energy > drenched.energy)
  assert.ok(rest(8.5, 85, 0).energy > drenched.energy)
})
