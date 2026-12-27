import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import type { AgentPerception } from '../src/engine/brain/AgentBrain'
import { bodySignals, injuryForecast, needPressure, walkingDuration } from '../src/engine/brain/bodySignals'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { canAdjustRoute } from '../src/engine/brain/routeLearning'
import { shelterChoice } from '../src/engine/brain/shelterLearning'
import { HYDRATION, PHYSIOLOGY } from '../src/engine/constants'
import { chooseSurvival } from '../src/engine/illumination/survival'
import { travelTimeToProvision } from '../src/engine/illumination/knownProvisions'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { reserveDisplay, reserveLevel, vitalAlerts, vitalSigns } from '../src/engine/vitals'

function site(illuminated = true) {
  const pos = { x: 4.5, y: 4.5 }
  const human = createFounder('human-1', 'Ayo', pos, () => 0.6)
  Object.assign(human, { energy: 90, hunger: 0, thirst: 0, health: 100 })
  const world: World = { width: 18, height: 12, seed: 36, randomState: 44, elapsedSeconds: 0,
    humans: [human], islands: [{ id: 'main', name: 'Rive', ...pos }], resources: [], animals: [],
    nextHumanId: 2, maxGeneration: 1, weatherControl: 'wet', objects: [],
    tiles: Array.from({ length: 216 }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 })) }
  const brain = new NeuralLearningBrain()
  const engine = new SimulationEngine(world, brain)
  if (illuminated) assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { world, human, read: () => perceive(world, human), decide: (v: AgentPerception) => brain.decide(v, () => 0.99) }
}

test('la fiche et les décisions interprètent les réserves du même côté sans déclarer mort un blessé', () => {
  const body = { health: 32, hunger: 98, thirst: 8, energy: 0, thermalLoad: -73, smokeLoad: 0 }
  assert.deepEqual(vitalSigns(body), { health: 32, nutrition: 2, hydration: 92, energy: 0 })
  assert.deepEqual(vitalAlerts(body).slice(0, 3), ['Froid dangereux', 'Faim critique', 'Épuisement'])
  assert.equal(reserveDisplay(0.01), 1)
  assert.equal(reserveDisplay(0), 0)
  assert.equal(reserveLevel('health', 0.01), 'critical')
  assert.equal(reserveLevel('nutrition', 10), 'critical')
  assert.equal(reserveLevel('hydration', 92), 'stable')
})

test('le coût d’un trajet additionne les agressions seulement pendant leur durée effective', () => {
  const state = bodySignals({ health: 32, hunger: 98, thirst: 8, energy: 12, thermalLoad: -73, isSleeping: false })
  const cost = injuryForecast(state, 10)
  assert.equal(cost.dehydration, 0)
  assert.equal(cost.exposure, 4)
  assert.equal(cost.starvation, (10 - 2 / state.hungerRate) * PHYSIOLOGY.starvationDamagePerSecond)
  assert.ok(walkingDuration(state, 10) > 10)
  assert.equal(walkingDuration({ ...state, signs: { ...state.signs, energy: 90 } }, 10), 10)
  assert.equal(walkingDuration({ ...state, signs: { ...state.signs, energy: 0 } }, 10), 10)
  assert.ok(needPressure(state, false) > needPressure(state, true))
  const both = { ...state, waterTime: 0 }
  assert.equal(injuryForecast(both, 10).dehydration, 10 * HYDRATION.dehydrationDamagePerSecond)
  assert.ok(needPressure(both, true) > needPressure(both, false))
})

test('à épuisement simultané, un humain ordinaire choisit selon les effets appris et le danger de chaque privation', () => {
  const { read, decide } = site(false)
  const base = read()
  const view: AgentPerception = { ...base, hunger: 100, thirst: 100, health: 32,
    nearby: [{ id: 'fruit', kind: 'berry_safe', x: base.x, y: base.y, inReach: true },
      { id: 'source', kind: 'fresh_water', x: base.x, y: base.y, inReach: true }],
    knowledge: { ...base.knowledge, berry_safe: { confidence: 1, value: 1, hungerRelief: 0.8 } },
    waterKnowledge: { fresh_water: { value: 1, confidence: 1, thirstRelief: 0.7 }, salt_water: { value: 0, confidence: 0 } } }
  assert.deepEqual(decide(view), { type: 'interact', targetId: 'source' })
  assert.deepEqual(decide({ ...view, thirst: 0 }), { type: 'interact', targetId: 'fruit' })
})

test('le manque de sommeil peut interrompre un projet même après un repas énergétique, sans bloquer un secours', () => {
  for (const illuminated of [false, true]) {
    const { read, decide } = site(illuminated)
    const awake = { ...read(), energy: 95, sleepDebt: 76 }
    assert.equal(canAdjustRoute(awake), false)
    assert.equal(decide(awake).type, 'sleep')
    assert.equal(decide({ ...awake, isSleeping: true, sleepDebt: 50 }).type, 'sleep')
    assert.notEqual(decide({ ...awake, isSleeping: true, sleepDebt: 20 }).type, 'sleep')
    assert.notEqual(decide({ ...awake, onBurningGround: true,
      anticipatedRelief: { score: 1, direction: { x: 1, y: 0 } } }).type, 'sleep')
    assert.deepEqual(decide({ ...awake, thirst: 100,
      nearby: [{ id: 'source', kind: 'fresh_water', x: awake.x, y: awake.y, inReach: true }] }),
    { type: 'interact', targetId: 'source' })
  }
})

test('un toit utilisable sur place ne peut pas être repris et reposé tout le long d’un trajet', () => {
  const { world, human, read, decide } = site()
  world.tiles[4 * world.width + 10].freshwater = 'spring'
  Object.assign(human, { energy: 60, hunger: 0, thirst: 62, thermalLoad: -71, wetness: 100 })
  const view: AgentPerception = { ...read(),
    shelter: { materials: ['branch', 'fiber', 'fiber'], source: 'revelation', held: [], expectedRelief: 0.55,
      pickups: [{ id: 'roof', kinds: ['branch', 'fiber', 'fiber'] }] },
    materialOptions: [{ gesture: 'take', targetId: 'roof', material: 'branch' }] }
  assert.ok(shelterChoice(view))
  const route = chooseSurvival(view)
  assert.ok(route && !route.urgent && route.decision.type === 'move')
  assert.deepEqual(decide(view), route.decision)
  assert.equal(decide({ ...view, thirst: 0 }).type, 'manipulate')
  assert.equal(shelterChoice({ ...view, energy: 0.4 }), undefined)
  const coat = { x: view.x, y: view.y, kind: 'held' as const, id: 'skin', inReach: true }
  assert.deepEqual(decide({ ...view, visibleHide: coat }), {
    type: 'manipulate', action: { gesture: 'wear', targetId: 'skin' }, purpose: 'warmth' })
})

test('le froid décourage une longue attente pour une chasse hypothétique, une prise à portée peut justifier une courte halte', () => {
  const { read } = site()
  const view: AgentPerception = { ...read(), hunger: 95, health: 15, energy: 0, thermalLoad: -78,
    restHere: { sleepRate: 0.5, damageRate: 0.55, relievesStrain: false } }
  const rabbit = { id: 'rabbit', x: view.x, y: view.y, kind: 'prey' as const, inReach: true }
  assert.equal(chooseSurvival(view)?.decision.type, 'move')
  assert.equal(chooseSurvival({ ...view, nearby: [rabbit] })?.decision.type, 'sleep')
  assert.notEqual(chooseSurvival({ ...view, nearby: [rabbit], health: 0.1 })?.decision.type, 'sleep')
  assert.notEqual(chooseSurvival({ ...view, nearby: [{ ...rabbit, x: view.x + 7, inReach: false }] })?.decision.type, 'sleep')
})

test('un refuge visible au-delà de huit cases compte pour un corps en danger, sans révéler un toit hors de vue', () => {
  const { world, human, read } = site()
  Object.assign(human, { energy: 40, thermalLoad: -72, wetness: 100 })
  const hut = { id: 'hut-1', x: human.x + 10, y: human.y, builderId: human.id, coverKg: 1, frameKg: 4, residents: [] }
  world.huts = [hut]
  assert.ok(read().restSites?.some(s => s.x === hut.x && s.y === hut.y))
  hut.x += 3
  assert.ok(!read().restSites?.some(s => s.x === hut.x && s.y === hut.y))
})

test('un foyer visible peut servir au repos malgré la fatigue, à condition de brûler encore à l’arrivée', () => {
  const { world, human, read, decide } = site()
  Object.assign(human, { energy: 7, thermalLoad: -80, wetness: 100 })
  const cell = 4 * world.width + 10
  world.fires = [{ cell, hearth: true, fuel: 0.6, intensity: 1 }]
  const view = read()
  const margins = view.restSites?.filter(place => place.warmthSeconds)
  assert.ok(margins?.length)
  assert.ok(margins.every(place => place.warmthSeconds === 100 &&
    Math.floor(place.y) * world.width + Math.floor(place.x) !== cell))
  const toward = decide(view)
  assert.ok(toward.type === 'move' && toward.reason === 'anticipateExposure' && toward.direction.x > 0)
  assert.ok(toward.waypoint && margins.some(p => p.x === toward.waypoint?.x && p.y === toward.waypoint.y))
  world.fires[0].fuel = 0.0006
  const weak = decide(read())
  assert.ok(weak.type !== 'move' || weak.reason !== 'anticipateExposure' ||
    !margins.some(p => p.x === weak.waypoint?.x && p.y === weak.waypoint.y))
  world.fires = []
  assert.ok(!read().restSites?.some(place => place.warmthSeconds))
})

test('un repas à découper reste une possibilité à énergie nulle, sans le compter comme un repas prêt', () => {
  const { world, human, read, decide } = site()
  Object.assign(human, { energy: 0, hunger: 98, thirst: 10, health: 85, thermalLoad: -73 })
  world.remains = [{ x: human.x, y: human.y, species: 'deer', decay: 0.1, sourceId: 'animal-12' }]
  const view = read()
  assert.equal(view.meals?.bodyId, undefined)
  assert.equal(travelTimeToProvision(view, 'food'), undefined, 'la découpe encore impossible ne finance pas une autre sortie')
  assert.equal(chooseSurvival(view)?.decision.type, 'sleep')
  assert.equal(decide(view).type, 'sleep')
  assert.notEqual(chooseSurvival({ ...view, health: 0.01 })?.decision.type, 'sleep')
  const berry = { id: 'fruit', kind: 'berry_safe' as const, x: human.x, y: human.y, inReach: true }
  assert.deepEqual(chooseSurvival({ ...view, nearby: [berry] })?.decision, { type: 'interact', targetId: 'fruit' })
  const g = new SimulationEngine(world)
  g.advance(1)
  assert.ok(human.energy > 0 && !human.hide)
  g.advance(8)
  assert.ok(human.hunger < 90)
  world.remains = []
  assert.notEqual(chooseSurvival(read())?.decision.type, 'cutMeat')
})

test('le temps de trajet et les forces nécessaires pour utiliser une protection comptent avant le départ', () => {
  const { human, read, decide } = site()
  Object.assign(human, { energy: 0, thermalLoad: -81 })
  const view = read()
  const hide = { id: 'animal-6', kind: 'remains' as const, x: 13.5, y: human.y, inReach: false }
  const action = decide({ ...view, visibleHide: hide })
  assert.ok(action.type === 'move' && action.reason === 'seekHide')
  const late = decide({ ...view, visibleHide: hide, health: 0.5 })
  assert.ok(late.type !== 'move' || late.reason !== 'seekHide')
})

test('une réserve critique déclenche la recherche même sous le seuil de fatigue, sans enseigner de destination', () => {
  const { read, decide } = site(false)
  const base = read()
  for (const energy of [0, PHYSIOLOGY.fatigueThreshold - 0.1, PHYSIOLOGY.fatigueThreshold + 0.1]) {
    for (const [hunger, thirst] of [[100, 10], [10, 100], [100, 100]]) {
      const view: AgentPerception = { ...base, health: 15, hunger, thirst, energy, thermalLoad: -80,
        isSleeping: true, restKnowledge: { value: 0.02, confidence: 1 } }
      const result = decide(view)
      assert.ok(result.type === 'move' && result.reason === 'explore',
        JSON.stringify({ hunger, thirst, energy, result }))
      assert.equal(result.targetId, undefined)
    }
  }
})

test('après le traitement de la privation, la fatigue peut de nouveau justifier un repos', () => {
  const { read, decide } = site(false)
  const view: AgentPerception = { ...read(), energy: 7, thermalLoad: 0,
    isSleeping: true, restKnowledge: { value: 0.02, confidence: 1 } }
  assert.equal(decide(view).type, 'sleep')
})
