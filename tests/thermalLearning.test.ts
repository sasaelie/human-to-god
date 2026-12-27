import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentDecision } from '../src/engine/brain/AgentBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { prepareNeuralPrediction } from '../src/engine/brain/neuralMemory'
import { recallStrength, thermalStopRadius } from '../src/engine/brain/refugeMemory'
import { ordinaryRouteTo } from '../src/engine/illumination/routes'
import type { WeatherConditions } from '../src/engine/climate'
import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from '../src/engine/worldUnits'
import { worldCaves } from '../src/engine/caves'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { learnFromExposure, perceive, senseContext } from '../src/engine/systems/interactionSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'
import type { Position, Tile } from '../src/types/simulation'

const heat: WeatherConditions = { season: 'summer', weather: 'clear', temperature: 36, relativeHumidity: 50, windKph: 0 }
const cold: WeatherConditions = { season: 'winter', weather: 'snow', temperature: -13, relativeHumidity: 85, windKph: 32 }
const high = () => 0.99

function clearing() {
  const world = generateWorld(7)
  world.width = 16
  world.height = 9
  world.tiles = Array.from({ length: 144 }, (): Tile => ({ biome: 'grass', island: 'main', elevation: 0.1 }))
  world.animals = []
  world.resources = []
  world.objects = []
  world.plantedTrees = []
  world.forestRecruits = [{ id: 'tree-young-1', species: 'oak', x: 4.5, y: 4.5, bornAt: 0,
    parentIds: ['tree-1', 'tree-2'], generation: 2 }]
  world.elapsedSeconds = 2 * SECONDS_PER_YEAR
  world.humans.length = 1
  const human = world.humans[0]
  Object.assign(human, { x: 11.5, y: 4.5, activity: 'idle', energy: 90, hunger: 10, thirst: 10 })
  return { world, human }
}

test('à température égale le couvert et l’humidité changent la fatigue thermique, la soif et la santé', () => {
  const trial = (weather: WeatherConditions, underTree = false, wetness = 0) => {
    const { world, human } = clearing()
    if (underTree) human.x = 4.5
    human.wetness = wetness
    for (let second = 0; second < 20; second++) updatePhysiology(world, 1, high, weather)
    return human
  }
  const inSun = trial(heat), beneathTree = trial(heat, true)
  assert.ok(inSun.thermalLoad! > beneathTree.thermalLoad! && inSun.thirst! > beneathTree.thirst!)
  assert.ok(inSun.health < beneathTree.health)
  assert.ok(trial({ ...heat, relativeHumidity: 90 }).thermalLoad! > trial({ ...heat, relativeHumidity: 20 }).thermalLoad!)
  const wet = trial(cold, false, 85), sheltered = trial(cold, true, 85)
  assert.ok(wet.thermalLoad! < sheltered.thermalLoad! && wet.health < sheltered.health)
  assert.ok(wet.hunger > sheltered.hunger)
  assert.ok(trial({ ...cold, weather: 'clear', windKph: 0 }).health > wet.health)
  assert.ok(inSun.thermalLoad! <= 100 && wet.thermalLoad! >= -100)
})

test('après un soulagement mesuré à l’ombre, le cerveau peut revenir vers ce lieu uniquement pour la même sensation', () => {
  const { world, human } = clearing()
  const brain = new NeuralLearningBrain()
  const view = () => perceive(world, human, senseContext(world, human, heat.temperature))
  for (let i = 0; i < 50; i++) updatePhysiology(world, 1, high, heat)
  const before = human.thermalLoad!
  assert.ok(before > 55)
  assert.ok(!human.neuralMemory && !human.spatialMemory.length)
  human.x = 4.5
  learnFromExposure(world, human, brain, senseContext(world, human, heat.temperature))
  updatePhysiology(world, 2, high, heat)
  world.elapsedSeconds += 2
  learnFromExposure(world, human, brain, senseContext(world, human, heat.temperature))
  assert.ok(human.thermalLoad! < before)
  const site = human.spatialMemory.find(memory => memory.kind === 'heatRelief')
  assert.ok(site && site.x === 4.5 && site.observedAir === 36)
  const predicted = prepareNeuralPrediction(human.neuralMemory, view().neuralContext!)
  assert.ok(predicted('heatExposure') > 0)
  assert.equal(predicted('coldExposure'), 0)
  human.x = 9.5
  const hot = view()
  const choice = brain.decide(hot, high)
  assert.ok(choice.type === 'move' && choice.reason === 'thermalRecall' && choice.direction.x < 0)
  for (const other of [{ ...hot, thermalLoad: -60 }, { ...hot, thermalLoad: 0 },
    { ...hot, spatialMemory: [], neuralMemory: undefined }]) {
    const intention = brain.decide(other, high)
    assert.ok(intention.type !== 'move' || intention.reason !== 'thermalRecall')
  }
  // With the canopy gone, staying on that very spot now aggravates the same person's heat.
  world.forestRecruits = []
  human.x = 4.5
  human.thermalLoad = 40
  human.previousThermalLoad = 40
  for (let comparison = 0; comparison < 2; comparison++) {
    updatePhysiology(world, 4, high, heat)
    world.elapsedSeconds += 4
    learnFromExposure(world, human, brain, senseContext(world, human, heat.temperature))
  }
  assert.equal(human.spatialMemory.some(memory => memory.kind === 'heatRelief'), false)
  assert.ok(human.spatialMemory.some(memory => memory.kind === 'heatStress'))
})

test('sans déplacement ni savoir imposés, les habitants de plusieurs cartes mémorisent leur ressenti et certains reviennent', () => {
  let worldsRevisiting = 0
  for (const seed of [7, 11, 42]) {
    const world = generateWorld(seed)
    world.elapsedSeconds = SECONDS_PER_YEAR * 0.875
    world.humans.length = 1
    const cave = worldCaves(world).find(site => site.id === 'main')
    assert.ok(cave)
    Object.assign(world.humans[0], { x: cave.x, y: cave.y, thermalLoad: -60 })
    world.resources = []
    world.animals = []
    let arrived = false, felt = false
    let sought: (Position & { radius: number })[] = []
    const neural = new NeuralLearningBrain()
    const engine = new SimulationEngine(world, {
      learn: neural.learn.bind(neural), observeOutcome: neural.observeOutcome,
      decide(view, random): AgentDecision {
        arrived ||= sought.some(place => Math.hypot(view.x - place.x, view.y - place.y) < place.radius)
        sought = []
        const choice = neural.decide(view, random)
        if (choice.type === 'move' && choice.reason === 'thermalRecall') {
          sought = view.spatialMemory.filter(place => place.kind === ((view.thermalLoad ?? 0) > 0 ? 'heatRelief' : 'coldRelief') &&
            Math.hypot(view.x - place.x, view.y - place.y) >= thermalStopRadius &&
            (place.x - view.x) * choice.direction.x + (place.y - view.y) * choice.direction.y > 0)
            .map(place => ({ ...place, radius: thermalStopRadius }))
          // A short-lived impression can expire before the tested refuge does.
          // Require a previously visited site and the actual leg of its route.
          for (const site of view.refuges ?? []) {
            if (site.at >= view.time || recallStrength(view, site) < 0.15) continue
            const route = ordinaryRouteTo(view, site)
            if (route?.complete && !route.dangerSeconds && route.distance >= 0.45 &&
                choice.direction.x === route.direction.x && choice.direction.y === route.direction.y &&
                choice.waypoint?.x === route.waypoint?.x && choice.waypoint?.y === route.waypoint?.y) {
              sought.push({ ...site, radius: 0.45 })
            }
          }
          assert.ok(sought.length > 0)
        }
        felt ||= view.spatialMemory.some(place => place.kind === 'heatStress' || place.kind === 'coldStress')
        return choice
      },
    })
    // Start in midwinter and let the resident encounter the local conditions without a lesson.
    engine.advance(2 * SECONDS_PER_DAY)
    assert.ok(felt)
    if (arrived) worldsRevisiting++
  }
  assert.ok(worldsRevisiting >= 1)
})
