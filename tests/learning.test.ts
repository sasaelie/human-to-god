import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain, AgentDecision, AgentPerception, Experience } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { tryHuntPrey } from '../src/engine/systems/wildlifeSystem'
import { effectiveSpeed } from '../src/engine/humanLife'
import { updateBodyExposure } from '../src/engine/exposure'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import { HYDRATION, RESOURCES, TICK_SECONDS, WILDLIFE } from '../src/engine/constants'
import { generateWorld } from '../src/engine/mapGenerator'
import { SeededRandom } from '../src/engine/random'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, learnFromRest, perceive } from '../src/engine/systems/interactionSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'
import type { BerryKind, Human, Position, World } from '../src/types/simulation'

type Subject = BerryKind | 'predator'
const controlledDraw = () => 0.5

// One rested, hungry founder on flat ground. Only the specimen varies between controls.
function encounter(kind: Subject, offset: number, targetId = 'specimen'): World {
  const world = generateWorld(42091)
  world.width = world.height = 32
  world.tiles = Array.from({ length: world.width * world.height }, () => ({
    biome: 'grass', island: 'main', elevation: 0.3,
  }))
  world.islands = [{ id: 'main', name: 'Plaine', x: 12, y: 12 }]
  world.humans.length = 1
  const human = world.humans[0]
  Object.assign(human, {
    x: 12.5, y: 12.5, health: 100, hunger: 75, energy: 80,
    dna: { curiosity: 0.5, caution: 0.5, speed: 0.5, strength: 0.5, sociability: 0.5 },
  })
  const target = { id: targetId, x: human.x + offset, y: human.y }
  world.animals = kind === 'predator' ? [{ ...target, kind, species: 'wolf' }] : []
  world.resources = kind === 'predator' ? [] : [{ ...target, kind, regrowthRemaining: 0 }]
  return world
}

function distance(a: Position, b: Position): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

// Resolve the real decision and its physical movement. Positive means the person moved away.
function changeInDistance(world: World, target: Position): number {
  const brain = new LocalLearningBrain()
  const human = world.humans[0]
  const before = distance(human, target)
  const decision = brain.decide(perceive(world, human), controlledDraw)
  applyDecision(world, human, decision, brain, controlledDraw)
  updatePhysiology(world, TICK_SECONDS, controlledDraw)
  return distance(human, target) - before
}

test('réutiliser les distances et préférences conserve les choix et les tirages, même au changement d’époque', () => {
  const world = encounter('berry_safe', 3)
  const source = world.resources[0]
  world.resources.push({ ...source, id: 'resource-other', x: source.x - 6 })
  const human = world.humans[0]
  const cached = new LocalLearningBrain()
  for (const at of [0, 7, 8, 13.9, 14, 14.5, 28, 7]) {
    world.elapsedSeconds = at
    const view = perceive(world, human)
    const withCoordinates = { ...view, nearby: view.nearby.map(({ distance: measured, ...point }) => {
      assert.equal(measured, distance(view, point))
      return point
    }) }
    for (let seed = 0; seed < 16; seed++) {
      const draws = new SeededRandom(seed), replay = new SeededRandom(seed)
      const decision = cached.decide(view, draws.next)
      assert.deepEqual(decision, new LocalLearningBrain().decide(withCoordinates, replay.next))
      assert.equal(draws.state, replay.state)
    }
  }
})

function assertAcquiredAvoidance(kind: 'predator', trained: Human): void {
  assert.ok(trained.knowledge[kind].value < 0)
  assert.ok(trained.knowledge[kind].confidence > 0)
  // Present a new specimen on the opposite side. Only the acquired knowledge differs:
  // identical senses, hunger, health, DNA, spatial memory, and random draws.
  const naive = encounter(kind, -4, 'new-specimen')
  const replay = structuredClone(naive)
  replay.humans[0].knowledge = structuredClone(trained.knowledge)
  const target = naive.animals[0]
  assert.ok(changeInDistance(naive, target) < 0, 'avant le contact, l’humain approche')
  assert.ok(changeInDistance(replay, target) > 0, 'après le contact, il s’éloigne du nouveau spécimen')
}

test('un humain ignorant explore de la même façon une baie ambre, une baie pourpre et un loup', () => {
  for (const kind of ['berry_safe', 'berry_toxic', 'predator'] as const) {
    const world = encounter(kind, 4)
    assert.deepEqual(world.humans[0].knowledge[kind], { value: 0, confidence: 0 })
    const target = world.resources[0] ?? world.animals[0]
    assert.ok(changeInDistance(world, target) < 0, kind)
    assert.deepEqual(world.humans[0].knowledge[kind], { value: 0, confidence: 0 })
  }
})

test('le cerveau par défaut goûte une baie pourpre et apprend à éviter les autres', () => {
  const world = encounter('berry_toxic', 0.75)
  const human = world.humans[0]
  const plant = world.resources[0]
  const engine = new SimulationEngine(world)
  for (let i = 0; i < 3 / TICK_SECONDS && plant.regrowthRemaining === 0; i++) {
    engine.advance(TICK_SECONDS)
  }
  assert.ok(plant.regrowthRemaining > 0, 'une baie a réellement été récoltée')
  assert.equal(human.health, 70, 'effet physique de l’ingestion')
  assert.deepEqual(human.knowledge.berry_safe, { value: 0, confidence: 0 })
  assert.ok(human.knowledge.berry_toxic.value < 0 && human.knowledge.berry_toxic.confidence > 0)
  assert.ok(human.spatialMemory.some(memory => memory.kind === 'ingestionRisk' && memory.consumedKind === 'berry_toxic'))
  assert.ok(!human.spatialMemory.some(memory => memory.kind === 'danger'))
  const next = encounter('berry_toxic', 0.75, 'buisson-voisin')
  const adult = next.humans[0]
  adult.knowledge = structuredClone(human.knowledge)
  const brain = new LocalLearningBrain()
  for (const draw of [0, 0.5, 0.99]) {
    const decision = brain.decide(perceive(next, adult), () => draw)
    assert.ok(decision.type !== 'interact' || decision.targetId !== next.resources[0].id)
    assert.ok(decision.type !== 'move' || decision.reason !== 'avoid')
  }
})

test('une morsure réelle apprend à la victime à fuir un autre loup', () => {
  const world = encounter('predator', 0.75)
  const human = world.humans[0]
  const engine = new SimulationEngine(world)
  for (let i = 0; i < 5 / TICK_SECONDS && human.health === 100; i++) {
    engine.advance(TICK_SECONDS)
  }
  assert.equal(human.health, 75, 'une seule morsure effective dans le moteur')
  assertAcquiredAvoidance('predator', human)
})

test('le moteur attribue le soulagement de la faim à la baie ambre et le savoir guide le choix suivant', () => {
  const world = encounter('berry_safe', 0.75)
  const human = world.humans[0]
  const local = new LocalLearningBrain()
  const observed: Experience[] = []
  // An interchangeable brain asks for one physical interaction and records its consequences.
  const observer: AgentBrain = {
    decide: view => ({ type: 'interact', targetId: view.nearby[0].id }),
    learn(previous, experience) {
      observed.push(experience)
      return local.learn(previous, experience)
    },
  }
  const engine = new SimulationEngine(world, observer)
  engine.advance(TICK_SECONDS)
  assert.equal(observed.length, 1)
  assert.equal(observed[0].kind, 'berry_safe')
  assert.equal(observed[0].deltaHunger, -35)
  assert.equal(observed[0].deltaHealth, 0)
  assert.ok(human.hunger > 75 - 35, 'la faim a aussi augmenté pendant le tick')
  assert.ok(human.knowledge.berry_safe.value > 0)
  assert.ok(human.knowledge.berry_safe.confidence > 0)

  const choice = encounter('berry_safe', -4, 'known-food')
  const food = choice.resources[0]
  // The untested berry is nearer, on the opposite side.
  choice.resources.unshift({ id: 'unknown', kind: 'berry_toxic', x: 15.5, y: 12.5, regrowthRemaining: 0 })
  const replay = structuredClone(choice)
  replay.humans[0].knowledge = structuredClone(human.knowledge)
  assert.ok(changeInDistance(choice, food) > 0, 'sans expérience, l’humain explore la baie la plus proche')
  assert.ok(changeInDistance(replay, food) < 0, 'après ingestion, il préfère l’aliment bénéfique connu')
})

test('une intention hors de portée produit zéro ingestion et zéro apprentissage', () => {
  const world = encounter('berry_toxic', 4)
  let decisions = 0
  const substitute: AgentBrain = {
    decide(view) {
      decisions++
      const distantPlant = view.nearby[0]
      assert.equal(distantPlant.inReach, false)
      return { type: 'interact', targetId: distantPlant.id }
    },
    learn: () => assert.fail('une intention inachevée ne fournit aucune récompense'),
  }
  new SimulationEngine(world, substitute).advance(TICK_SECONDS)
  assert.equal(decisions, 1)
  assert.equal(world.humans[0].health, 100)
  assert.equal(world.resources[0].regrowthRemaining, 0)
  assert.deepEqual(world.humans[0].knowledge.berry_toxic, { value: 0, confidence: 0 })
})

test('une expérience réelle du sommeil rend le repos plus attractif à fatigue identique', () => {
  const original = encounter('berry_safe', 4)
  original.humans[0].energy = 15
  const local = new LocalLearningBrain()
  const seeds = Array.from({ length: 128 }, (_, i) => i + 1)
  const choose = (view: AgentPerception, seed: number) => local.decide(view, new SeededRandom(seed).next)
  const naiveView = perceive(original, original.humans[0])
  assert.deepEqual(naiveView.restKnowledge, { value: 0, confidence: 0 })
  const naiveTrials = seeds.filter(seed => choose(naiveView, seed).type === 'sleep')
  assert.ok(naiveTrials.length > 0 && naiveTrials.length < seeds.length, 'le repos peut être essayé librement')

  // Replay a draw on which the ignorant local brain itself tried resting.
  const practice = structuredClone(original)
  const learner = practice.humans[0]
  const observations: Experience[] = []
  const engine = new SimulationEngine(practice, {
    decide: view => choose(view, naiveTrials[0]),
    learn(previous, experience) {
      observations.push(experience)
      return local.learn(previous, experience)
    },
  })
  for (let i = 0; i < 5 / TICK_SECONDS && observations.length === 0; i++) engine.advance(TICK_SECONDS)
  const rest = observations[0]
  assert.ok(rest && rest.action === 'rest' && rest.deltaEnergy > 0, 'le sommeil a réellement rendu de l’énergie')
  assert.ok(learner.energy > original.humans[0].energy)
  assert.deepEqual(learner.knowledge, original.humans[0].knowledge)
  assert.ok(learner.restKnowledge && learner.restKnowledge.value > 0 && learner.restKnowledge.confidence > 0)

  // Replay the choice between resting and investigating with identical needs, senses, and draws.
  const replay = structuredClone(original)
  replay.humans[0].restKnowledge = { ...learner.restKnowledge }
  const practicedView = perceive(replay, replay.humans[0])
  const practicedTrials = seeds.filter(seed => choose(practicedView, seed).type === 'sleep')
  assert.ok(practicedTrials.length > naiveTrials.length, 'l’expérience change le choix autonome du repos')
})

test('hors de vue, le souvenir d’une vraie récolte oriente le trajet vers son emplacement', () => {
  // Opposite remembered locations rule out wandering in a single fortunate direction.
  for (const plantX of [3, 29.5]) {
    const world = encounter('berry_safe', 0.75)
    const human = world.humans[0]
    const plant = world.resources[0]
    human.x = plantX - 0.75
    plant.x = plantX
    const engine = new SimulationEngine(world)
    for (let i = 0; i < 3 / TICK_SECONDS && plant.regrowthRemaining === 0; i++) {
      engine.advance(TICK_SECONDS)
    }
    assert.ok(human.spatialMemory.some(place => place.kind === 'food'))

    human.x = 16.5
    human.hunger = 75
    human.activity = 'idle'
    delete human.moveDirection
    plant.regrowthRemaining = 0
    assert.deepEqual(perceive(world, human).nearby, [], 'la plante est mûre et hors de portée des sens')
    assert.ok(changeInDistance(world, plant) < 0, 'à perceptions identiques, le trajet suit le souvenir')
  }
})

test('un humain découvre seul, après une chasse réussie, qu’une proie le nourrit', () => {
  const world = encounter('predator', 0.6)
  const human = world.humans[0]
  world.animals = [{ id: 'lapin', kind: 'prey', species: 'rabbit', x: human.x + 0.6, y: human.y }]
  assert.equal(human.knowledge.prey.confidence, 0)
  const brain = new LocalLearningBrain()
  const decision = brain.decide(perceive(world, human), controlledDraw)
  assert.deepEqual(decision, { type: 'interact', targetId: 'lapin' })
  const before = human.hunger
  applyDecision(world, human, decision, brain, () => 0)
  assert.equal(human.hunger, before - 60)
  assert.equal(world.animals.length, 0)
  assert.ok(human.knowledge.prey.value > 0 && human.knowledge.prey.confidence > 0)
  assert.ok(world.journal?.some(entry => entry.humanId === human.id && entry.category === 'human'))
})

test('un humain assoiffé boit près d’un buisson nocif connu mais interrompt ce geste devant un prédateur reconnu', () => {
  const world = encounter('berry_toxic', 0.75)
  const human = world.humans[0], brain = new NeuralLearningBrain()
  const bank = Math.floor(human.y) * world.width + Math.floor(human.x) - 1
  world.tiles[bank].freshwater = 'spring'
  human.thirst = 100
  const water = perceive(world, human).nearby.find(entity => entity.kind === 'fresh_water')
  assert.ok(water?.inReach)
  applyDecision(world, human, { type: 'interact', targetId: water.id }, brain, controlledDraw)
  applyDecision(world, human, { type: 'interact', targetId: world.resources[0].id }, brain, controlledDraw)
  world.resources[0].regrowthRemaining = 0
  human.thirst = 100
  const choose = () => brain.decide(perceive(world, human), () => 0)
  const decision = choose()
  assert.deepEqual(decision, { type: 'interact', targetId: water.id })
  applyDecision(world, human, decision, brain, controlledDraw)
  assert.equal(human.thirst, 60)
  human.thirst = 100
  human.knowledge.predator = { value: -1, confidence: 1 }
  world.animals.push({ id: 'animal-99', kind: 'predator', species: 'wolf', x: human.x + 1, y: human.y })
  const escape = choose()
  assert.ok(escape.type === 'move' && escape.reason === 'avoid')
  const wolf = world.animals[0]
  wolf.x += 2
  const channel = Math.floor(human.x) + 1
  for (let y = 0; y < world.height; y++) {
    world.tiles[y * world.width + channel] = { island: null, biome: 'deep_water', elevation: -1 }
  }
  const visibleWolf = perceive(world, human).nearby.find(entity => entity.id === wolf.id)
  assert.ok(visibleWolf?.directPathBlocked)
  assert.deepEqual(choose(), { type: 'interact', targetId: water.id })
})

test('la faim critique fait tester une baie visible avant un autre geste, quelle que soit sa couleur inconnue', () => {
  for (const kind of ['berry_safe', 'berry_toxic'] as const) {
    const world = encounter(kind, 6)
    const human = world.humans[0], berry = world.resources[0]
    Object.assign(human, { hunger: 98, thirst: 0 })
    const brain = new LocalLearningBrain()
    const view = perceive(world, human)
    assert.deepEqual(human.knowledge[kind], { value: 0, confidence: 0 })
    assert.deepEqual(brain.decide({ ...view, courtship: { targetId: 'invitation', invited: true, distance: 0 } }, () => 0),
      { type: 'move', reason: 'approach', direction: { x: 1, y: 0 }, targetId: berry.id })
    assert.equal(human.health, 100)
    assert.equal(human.hunger, 98)
    assert.equal(berry.regrowthRemaining, 0)

    const engine = new SimulationEngine(world)
    for (let second = 0; second < 10 && berry.regrowthRemaining === 0; second++) engine.advance(1)
    assert.ok(berry.regrowthRemaining > 0)
    assert.ok(human.knowledge[kind].confidence > 0)
    if (kind === 'berry_safe') {
      assert.ok(human.hunger < 75)
      assert.ok(human.health > 99)
    } else {
      assert.ok(human.health <= 70)
      assert.ok(human.knowledge[kind].value < 0)
      berry.regrowthRemaining = 0
      const after = brain.decide(perceive(world, human), () => 0)
      assert.ok(!('targetId' in after) || after.targetId !== berry.id)
    }
  }
})

test('un repas reconnu sur le trajet prime sur une expérience et sur une baie dont l’effet est inconnu', () => {
  const world = encounter('berry_safe', 6, 'fruit-appris')
  const human = world.humans[0]
  Object.assign(human, { hunger: 98, thirst: 0 })
  human.knowledge.berry_safe = { value: 0.1, confidence: 0.8, hungerRelief: 0.5 }
  world.resources.push({ id: 'fruit-inconnu', kind: 'berry_toxic', x: human.x - 0.75, y: human.y, regrowthRemaining: 0 })
  const action = new LocalLearningBrain().decide(perceive(world, human), () => 0)
  assert.ok(action.type === 'move' && action.targetId === 'fruit-appris')
  human.knowledge.berry_safe = { value: 0.1, confidence: 0.8 }
  const legacy = new LocalLearningBrain().decide(perceive(world, human), () => 0)
  assert.ok(legacy.type === 'move' && legacy.targetId === 'fruit-appris')
})

test('faim et soif critiques, les soulagements éprouvés orientent deux prises plutôt qu’une expérience', () => {
  const world = encounter('berry_safe', 0.75)
  const human = world.humans[0], brain = new LocalLearningBrain()
  world.tiles[12 * world.width + 11].freshwater = 'spring'
  Object.assign(human, { hunger: 98, thirst: 98 })
  human.knowledge.berry_safe = { value: 0.7, confidence: 0.8, hungerRelief: 0.5 }
  const fresh = perceive(world, human).nearby.find(entity => entity.kind === 'fresh_water')
  assert.ok(fresh?.inReach)
  applyDecision(world, human, { type: 'interact', targetId: fresh.id }, brain, controlledDraw)
  human.thirst = 98
  const drink = brain.decide(perceive(world, human), () => 0)
  assert.deepEqual(drink, { type: 'interact', targetId: fresh.id })
  applyDecision(world, human, drink, brain, controlledDraw)
  const meal = brain.decide(perceive(world, human), () => 0)
  assert.deepEqual(meal, { type: 'interact', targetId: world.resources[0].id })
  applyDecision(world, human, meal, brain, controlledDraw)
  assert.ok(human.hunger < 65 && (human.thirst ?? 100) < 60)
})

test('sans aliment visible, une faim critique donne suite à un souvenir lointain avant une invitation', () => {
  const world = encounter('berry_safe', 3)
  world.resources = []
  const human = world.humans[0], brain = new LocalLearningBrain()
  Object.assign(human, { hunger: 98, thirst: 0, energy: 90 })
  const choose = () => brain.decide({ ...perceive(world, human),
    courtship: { targetId: 'invitation', invited: true, distance: 0 } }, () => 0)
  const wandering = choose()
  assert.ok(wandering.type === 'move' && wandering.reason === 'explore')
  human.spatialMemory.push({ kind: 'food', x: human.x + 14, y: human.y, timestamp: world.elapsedSeconds, strength: 0.8 })
  const recall = choose()
  assert.ok(recall.type === 'move' && recall.reason === 'recall' && recall.direction.x > 0)
})

test('la fatigue limite la marche et la chasse, et l’énergie revient pendant le repos', () => {
  const world = encounter('berry_safe', 3)
  const human = world.humans[0]
  human.age = 25
  const next = structuredClone(world), rested = next.humans[0]
  const start = human.x
  const walk: AgentDecision = { type: 'move', direction: { x: 1, y: 0 }, reason: 'explore' }
  const route: AgentBrain = { decide: () => walk, learn: previous => ({ ...previous }) }
  human.energy = 0
  rested.energy = 100
  new SimulationEngine(world, route).advance(1)
  new SimulationEngine(next, route).advance(1)
  assert.ok(human.x > start && human.x - start < (rested.x - start) / 2)
  const rabbit = { id: 'rabbit', kind: 'prey', species: 'rabbit', x: human.x, y: human.y } as const
  world.animals = [rabbit]
  assert.equal(tryHuntPrey(world, human, rabbit, () => 0), false)
  assert.equal(world.animals.length, 1)
  const tiredSpeed = effectiveSpeed(human)
  human.activity = 'sleeping'
  updatePhysiology(world, 4, controlledDraw)
  assert.ok(effectiveSpeed(human) > tiredSpeed)
  const energy = human.energy
  assert.ok(tryHuntPrey(world, human, rabbit, () => 0))
  assert.ok(human.energy < energy)
})

test('une blessure récupère progressivement au repos si le corps est hydraté, nourri et à l’abri des agressions', () => {
  const world = encounter('berry_safe', 4)
  const human = world.humans[0]
  Object.assign(human, { health: 64.5, hunger: 10, thirst: 10, activity: 'sleeping' })
  const dry = structuredClone(world), bitten = structuredClone(world)
  dry.humans[0].thirst = 100
  const mild = { temperature: 18, season: 'summer', weather: 'clear', windKph: 0, relativeHumidity: 50 } as const
  updatePhysiology(world, 10, controlledDraw, mild)
  updatePhysiology(dry, 10, controlledDraw, mild)
  updatePhysiology(bitten, 10, controlledDraw, mild, [{ humanId: human.id, predatorId: 'wolf', damage: 1 }])
  assert.ok(human.health > 65 && human.health < 66)
  assert.ok(dry.humans[0].health < 64.5)
  assert.equal(bitten.humans[0].health, 64.5)
  human.health = 99.95
  updatePhysiology(world, 10, controlledDraw, mild)
  assert.equal(human.health, 100)
})

test('la récupération réellement éprouvée pendant le sommeil change le choix d’un blessé même si son énergie est pleine', () => {
  const world = encounter('berry_safe', 4)
  world.resources = []
  const human = world.humans[0], brain = new LocalLearningBrain()
  Object.assign(human, { health: 25, hunger: 10, thirst: 10, energy: 100 })
  const mild = { temperature: 18, season: 'summer', weather: 'clear', windKph: 0, relativeHumidity: 50 } as const
  assert.notEqual(brain.decide(perceive(world, human), () => 0.99).type, 'sleep')
  for (let i = 0; i < 4; i++) {
    applyDecision(world, human, { type: 'sleep' }, brain, controlledDraw)
    updatePhysiology(world, 1, controlledDraw, mild)
    learnFromRest(world, human, brain)
  }
  assert.ok((human.restKnowledge?.healthRelief ?? 0) > 0)
  assert.equal(human.restKnowledge?.energyRelief ?? 0, 0)
  const observed = { ...perceive(world, human), isSleeping: false }
  assert.equal(brain.decide(observed, () => 0.99).type, 'sleep')
  assert.notEqual(brain.decide({ ...observed, health: 100 }, () => 0.99).type, 'sleep')
})

const temperate = { temperature: 18, season: 'spring', weather: 'clear', windKph: 0, relativeHumidity: 50 } as const
const closeGauge = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`)

test('deux repas et trois boissons durant une journée modifient les réserves réelles de la même personne', () => {
  function oneDay(supplied: boolean) {
    const world = encounter('berry_safe', 0.75)
    const human = world.humans[0], brain = new LocalLearningBrain()
    const first = world.resources[0]
    world.resources.push({ ...first, id: 'seconde-plante' })
    world.tiles[Math.floor(human.y) * world.width + Math.floor(human.x) - 1].freshwater = 'spring'
    Object.assign(human, { hunger: 0, thirst: 0, energy: 80, activity: 'acting' })
    const water = perceive(world, human).nearby.find(entity => entity.kind === 'fresh_water')
    assert.ok(water?.inReach)
    // Four intervals of four waking hours, followed by eight hours of sleep.
    for (let interval = 0; interval < 4; interval++) {
      human.activity = 'acting'
      updatePhysiology(world, SECONDS_PER_DAY / 6, controlledDraw, temperate)
      if (supplied && interval >= 1) applyDecision(world, human, { type: 'interact', targetId: water.id }, brain, controlledDraw)
      if (supplied && (interval === 1 || interval === 3)) {
        const shrub = world.resources[interval === 1 ? 0 : 1]
        applyDecision(world, human, { type: 'interact', targetId: shrub.id }, brain, controlledDraw)
        assert.ok(shrub.regrowthRemaining > 0)
      }
    }
    const beforeSleep = human.energy
    human.activity = 'sleeping'
    updatePhysiology(world, SECONDS_PER_DAY / 3, controlledDraw, temperate)
    return { human, beforeSleep }
  }
  const supplied = oneDay(true), deprived = oneDay(false)
  closeGauge(deprived.human.hunger, 84)
  closeGauge(deprived.beforeSleep, 20)
  // Sleep is still restorative under deprivation, but a full 60-point gain needs supplies.
  const gain = deprived.human.energy - deprived.beforeSleep
  assert.ok(gain > 0 && gain < 60)
  closeGauge(supplied.human.energy, Math.min(100, supplied.beforeSleep + 60))
  assert.equal(deprived.human.thirst, 100)
  assert.ok(deprived.human.health > 80 && deprived.human.health < 100)
  assert.equal(supplied.human.health, 100)
  assert.ok(supplied.human.hunger <= 22 && supplied.human.thirst! <= 35)
})

test('après la saturation des jauges les dommages dépendent du temps de privation, la soif blesse plus vite que la faim', () => {
  function deprived(hunger: number, thirst: number, hours: number[]) {
    const world = encounter('berry_safe', 4), human = world.humans[0]
    Object.assign(human, { activity: 'idle', hunger, thirst })
    for (const duration of hours) updatePhysiology(world, duration * SECONDS_PER_DAY / 24, controlledDraw, temperate)
    return human
  }
  closeGauge(deprived(100, 0, [8]).health, 100 - 4 / 3)
  closeGauge(deprived(0, 100, [8]).health, 85)
  // 85/100 thirst takes three hours at 120 units per day to reach the damaging threshold.
  closeGauge(deprived(0, 85, [3]).health, 100)
  closeGauge(deprived(0, 85, [11]).health, 85)
  closeGauge(deprived(0, 85, [2, 1, 4, 4]).health, 85)
})

test('un corps atteint progressivement une charge thermique dangereuse, et seule la durée au-delà du seuil le blesse', () => {
  const hot = { ...temperate, temperature: 50 }
  function heatDose(seconds: number[], initial: number) {
    const world = encounter('berry_safe', 4), human = world.humans[0]
    human.thermalLoad = initial
    return seconds.reduce((sum, duration) => sum + updateBodyExposure(world, human, hot, duration).healthLoss, 0)
  }
  assert.equal(heatDose([4], 0), 0)
  assert.ok(heatDose([20], 0) > 0)
  // Beginning under severe cold also tests the transition through the harmless zone before heat injury.
  for (const initial of [0, -95]) closeGauge(heatDose([20], initial), heatDose(Array<number>(20).fill(1), initial))
  const transition = (intervals: number[]) => {
    const world = encounter('berry_safe', 4), human = world.humans[0]
    Object.assign(human, { activity: 'idle', wetness: 0, thermalLoad: -95, hunger: 0, thirst: 0, energy: 90 })
    for (const interval of intervals) updatePhysiology(world, interval, controlledDraw, hot)
    return human
  }
  const whole = transition([20]), parts = transition(Array<number>(20).fill(1))
  closeGauge(whole.hunger, parts.hunger)
  closeGauge(whole.thirst!, parts.thirst!)
  closeGauge(whole.energy, parts.energy)
  closeGauge(whole.health, parts.health)
})

test('la portion du sommeil encore nourrie répare une blessure, puis le repos continue à rendre de l’énergie', () => {
  function nap(intervals: number[]) {
    const world = encounter('berry_safe', 4), human = world.humans[0]
    Object.assign(human, { health: 50, hunger: 37.5, thirst: 0, energy: 0, activity: 'sleeping', slowRemaining: 2 })
    for (const interval of intervals) updatePhysiology(world, interval, controlledDraw, temperate)
    return human
  }
  // Two seconds under the toxin, then three restorative seconds before hunger reaches 40.
  const continuous = nap([10]), split = nap([2, 3, 5])
  closeGauge(continuous.health, 50.3)
  closeGauge(continuous.energy, 15)
  closeGauge(split.health, continuous.health)
  closeGauge(split.energy, continuous.energy)
})

test('un contact à la limite du rayon se perçoit et se réalise malgré l’arrondi, jamais à distance réelle', () => {
  for (const kind of ['prey', 'berry_safe', 'fresh_water'] as const) {
    for (const error of [-5e-14, 5e-14, 1e-6]) {
      const expected = error < 1e-6
      const world = encounter('berry_safe', 2)
      const human = world.humans[0]
      const x = 14.5, y = 12.5
      const range = kind === 'prey' ? WILDLIFE.contactRange :
        kind === 'berry_safe' ? RESOURCES.eatRadius : HYDRATION.drinkRadius
      human.x = x - range - error
      human.thirst = 80
      if (kind !== 'berry_safe') world.resources.length = 0
      if (kind === 'prey') world.animals.push({ kind, species: 'rabbit', id: 'animal-2', x, y })
      if (kind === 'fresh_water') world.tiles[12 * world.width + 14].freshwater = 'spring'
      const entity = perceive(world, human).nearby.find(it => it.kind === kind)
      assert.ok(entity)
      assert.equal(entity.inReach, expected, kind + ' au bord du contact')
      applyDecision(world, human, { type: 'interact', targetId: entity.id }, new LocalLearningBrain(), () => 0)
      assert.equal(kind === 'fresh_water' ? human.thirst < 80 : human.hunger < 75, expected, kind + ' après le geste')
    }
  }
})
