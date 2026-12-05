import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentPerception } from '../src/engine/brain/AgentBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial, tearWornHide } from '../src/engine/materials'
import { leaveRemains } from '../src/engine/remains'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from '../src/engine/worldUnits'
import type { World } from '../src/types/simulation'

// Observe real choices without selecting actions or changing the random stream.
class ClothingObserver extends NeuralLearningBrain {
  soughtForWarmth = false
  feltReliefWhileWearing = false

  override decide(view: AgentPerception, random: () => number) {
    if (view.hideWarmth && view.wornHideId) this.feltReliefWhileWearing = true
    const choice = super.decide(view, random)
    if (choice.type === 'move' && choice.reason === 'seekHide' && choice.purpose === 'warmth') {
      this.soughtForWarmth = true
    }
    return choice
  }
}

function winterIsland(seed: number): World {
  const firstSite = { x: 2.5, y: 0.5 }
  const human = createFounder('human-1', 'Ayla', firstSite, () => 0.5)
  Object.assign(human, { hunger: 0, thirst: 0, thermalLoad: -80 })
  human.dna.curiosity = 1
  const world: World = {
    seed, randomState: seed, width: 52, height: 1, elapsedSeconds: SECONDS_PER_YEAR * 0.875, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Ouest', ...firstSite }, { id: 'southeast', name: 'Est', x: 40.5, y: 0.5 }],
    tiles: Array.from({ length: 52 }, (_, x) => x >= 18 && x < 22
      ? { biome: 'deep_water', island: null, elevation: -1 }
      : { biome: 'grass', island: x < 18 ? 'main' : 'southeast', elevation: 0.2 }),
    humans: [human], animals: [], resources: [], objects: [], nextHumanId: 2, maxGeneration: 1,
  }
  leaveRemains(world, { id: 'animal-1', kind: 'prey', species: 'deer', ...firstSite })
  return world
}

function tryAgain(world: World) {
  const human = world.humans[0]
  const observer = new ClothingObserver()
  const engine = new SimulationEngine(world, observer)
  for (let second = 0; second < 12 && !human.hide && world.humans.includes(human); second++) engine.advance(1)
  const equipped = world.objects?.some(object => object.location.kind === 'carried' && object.location.worn &&
    object.location.humanId === human.id && object.parts[0].sourceId === 'animal-2') ?? false
  return { sought: observer.soughtForWarmth, equipped }
}

test('après avoir ressenti un soulagement sous une peau, un habitant en recherche une autre sur une île inconnue', t => {
  let learned = 0, secondSiteTrials = 0, soughtAndWore = 0, woreAgain = 0, controlsWore = 0
  for (let seed = 1; seed <= 24; seed++) {
    const world = winterIsland(seed), human = world.humans[0]
    const observer = new ClothingObserver()
    const simulation = new SimulationEngine(world, observer)
    for (let second = 0; second < 20 && !human.hideWarmth; second++) simulation.advance(1)
    if (!human.hideWarmth) continue
    assert.ok(human.hideWarmth.value > 0 && human.hideWarmth.confidence > 0)
    assert.ok(observer.feltReliefWhileWearing)
    learned++
    if (!human.hide) continue
    assert.equal(human.hide, 'deer')

    // Both replays start from this person's own memories at the second, unfamiliar winter site.
    // The broken garment and its fragments stay at the original site on the other island.
    tearWornHide(world, human)
    assert.equal(human.hide, undefined)
    simulation.advance(SECONDS_PER_DAY / 12)
    if (!world.humans.includes(human) || (human.thermalLoad ?? 0) > -25) continue
    secondSiteTrials++
    human.x = 40.5
    leaveRemains(world, { id: 'animal-2', kind: 'prey', species: 'rabbit', x: 45.5, y: 0.5 })
    const control = structuredClone(world)
    delete control.humans[0].hideWarmth
    const retained = tryAgain(world)
    const forgotten = tryAgain(control)
    if (retained.sought && retained.equipped) soughtAndWore++
    if (retained.equipped) woreAgain++
    if (forgotten.equipped) controlsWore++
    assert.equal(forgotten.sought, false)
  }
  t.diagnostic(`Sur 24 mondes : ${learned} découvertes. Sur le second site en hiver, ${secondSiteTrials} humains transis comparés. Nouvelle peau portée : ${woreAgain} avec souvenir, dont ${soughtAndWore} après une recherche motivée, ${controlsWore} chez les témoins.`)
  assert.ok(secondSiteTrials >= 8, 'plusieurs habitants doivent survivre et expérimenter les deux sites hivernaux')
  assert.ok(soughtAndWore >= secondSiteTrials / 2, 'le bénéfice découvert doit orienter les recherches ultérieures')
  assert.ok(woreAgain > controlsWore, 'le souvenir doit augmenter le nombre de nouveaux vêtements effectivement portés')
})

test('la révélation permet de chercher une dépouille visible avant le premier essai vestimentaire', () => {
  const world = winterIsland(15), human = world.humans[0]
  human.x = 40.5
  leaveRemains(world, { id: 'animal-2', kind: 'prey', species: 'rabbit', x: 45.5, y: 0.5 })
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  assert.equal(human.hideWarmth, undefined)
  assert.deepEqual(tryAgain(world), { sought: true, equipped: true })
})

test('un novice en danger de froid essaie une peau accessible, la porte et en apprend l’effet', () => {
  const world = winterIsland(15), human = world.humans[0]
  world.remains = []
  const hide = depositMaterial(world, 'hide', { x: 5.2, y: human.y }, 0.5)!
  hide.parts[0].species = 'rabbit'
  human.health = 32
  const control = structuredClone(world)
  control.objects = []
  const bare = control.humans[0]
  const engine = new SimulationEngine(world), bareEngine = new SimulationEngine(control)
  const view = perceive(world, human)
  const brain = new NeuralLearningBrain()
  const choice = brain.decide(view, () => 0.99)
  assert.ok(choice.type === 'move' && choice.reason === 'seekHide' && choice.purpose === 'warmthTrial')
  assert.equal(view.hideWarmth, undefined)
  const mild = brain.decide({ ...view, thermalLoad: -10 }, () => 0.99)
  assert.ok(mild.type !== 'move' || mild.reason !== 'seekHide')
  engine.advance(8)
  bareEngine.advance(8)
  assert.equal(human.hide, 'rabbit')
  assert.deepEqual(hide.location, { kind: 'carried', humanId: human.id, worn: true })
  assert.ok((human.hideWarmth?.value ?? 0) > 0)
  assert.ok(human.thermalLoad! > bare.thermalLoad! && human.health > bare.health)
})

test('l’Illuminée qui cherche à manger peut mettre une peau à portée quand le froid la blesse', () => {
  const world = winterIsland(15), human = world.humans[0]
  world.remains = []
  const hide = depositMaterial(world, 'hide', human, 0.5)!
  hide.parts[0].species = 'rabbit'
  human.hunger = 85
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  const decision = new NeuralLearningBrain().decide(perceive(world, human), () => 0.99)
  assert.ok(decision.type === 'manipulate' && decision.action.gesture === 'take' && decision.purpose === 'warmth')
  engine.advance(2)
  assert.equal(human.hide, 'rabbit')
})

test('un humain dont le froid menace la santé privilégie un abri connu aux manipulations facultatives', () => {
  const world = winterIsland(15), human = world.humans[0]
  world.remains = []
  world.weatherControl = 'wet'
  Object.assign(human, { health: 40, wetness: 100 })
  const hut = { id: 'hut-6', x: 6.5, y: human.y, builderId: human.id, coverKg: 1, frameKg: 4, residents: [] }
  world.huts = [hut]
  const branch = depositMaterial(world, 'branch', human, 0.5)!
  const brain = new NeuralLearningBrain()
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'take', targetId: branch.id } }, brain, () => 0)
  human.materialKnowledge = [{ gesture: 'drop', material: 'branch', value: 1, confidence: 1, change: 1, source: 'experience' }]
  const view = perceive(world, human)
  const mild = brain.decide({ ...view, thermalLoad: -10 }, () => 0.99)
  assert.ok(mild.type === 'manipulate' && mild.action.gesture === 'drop')
  const unfamiliar = brain.decide(view, () => 0.99)
  assert.notEqual(unfamiliar.type, 'manipulate')
  human.spatialMemory.push({ x: hut.x, y: hut.y, kind: 'coldRelief', strength: 0.7, timestamp: world.elapsedSeconds })
  const recalled = brain.decide(perceive(world, human), () => 0.99)
  assert.ok(recalled.type === 'move' && recalled.reason === 'thermalRecall' && recalled.direction.x > 0)
  const engine = new SimulationEngine(world)
  engine.advance(4)
  assert.ok(Math.abs(human.x - hut.x) < 1.25)
  assert.ok(branch.location.kind === 'carried')
})
