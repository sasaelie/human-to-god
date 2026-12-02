import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { apparitionPerception, frightLevel, GUIDE_MEMORY_SECONDS } from '../src/engine/apparitionExperience'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { fallingAsteroid, lightningSurge, summonTsunami, updateDisasters } from '../src/engine/disasters'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { createFounder } from '../src/engine/mapGenerator'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { DivineApparition, Position, World } from '../src/types/simulation'

const brain = new LocalLearningBrain()
const roll = () => 0.99
const point = { x: 2.5, y: 2.5 }
const targetSite = { x: 6.5, y: 2.5 }
function scene(kind: DivineApparition['kind'], destination: Position = targetSite) {
  const human = createFounder('human-1', 'Ayla', point, () => 0.5)
  Object.assign(human, { energy: 90, hunger: 20, thirst: 20 })
  const sign: DivineApparition = { id: 'apparition-1', kind, x: point.x + 1, y: point.y,
    appearedAt: 0, expiresAt: 250, ...(kind === 'angel' && { destination }) }
  const world: World = { width: 15, height: 6, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 2,
    tiles: Array.from({ length: 90 }, () => ({ biome: 'grass', island: 'main', elevation: 0.2 })),
    islands: [{ id: 'main', name: 'Clairière', ...point }], humans: [human], animals: [], resources: [], objects: [], apparitions: [sign] }
  return { world, human, sign }
}

test('la frayeur exige une observation éveillée, varie selon l’individu, oriente un choix et s’atténue après le départ', () => {
  const { world, human, sign } = scene('dread')
  const before = structuredClone(human)
  assert.ok(perceive(world, human).apparitions?.fright)
  assert.deepEqual(human, before, 'un aperçu ne crée pas de souvenir')
  human.activity = 'sleeping'
  assert.equal(apparitionPerception(world, human, true), undefined)
  human.activity = 'idle'
  sign.x = 14
  assert.equal(apparitionPerception(world, human, true), undefined)
  sign.x = point.x + 1
  const mild = structuredClone(human)
  human.dna.caution = 1
  mild.dna.caution = 0.1
  apparitionPerception(world, human, true)
  apparitionPerception(world, mild, true)
  const peak = frightLevel(human, 0)
  assert.ok(peak > frightLevel(mild, 0))
  const intent = brain.decide(perceive(world, human), roll)
  assert.ok(intent.type === 'move' && intent.reason === 'startled' && intent.direction.x < 0)
  assert.equal(human.health, before.health)
  assert.deepEqual(human.knowledge, before.knowledge)
  assert.equal(human.belief, undefined)
  assert.equal(human.neuralMemory, undefined)
  world.apparitions = []
  world.elapsedSeconds = 18
  assert.equal(frightLevel(human, world.elapsedSeconds), peak / 2)
  assert.ok(perceive(world, human).apparitions?.fright)
  assert.equal(frightLevel(human, 250), 0)
})

test('un ange peut être vu de l’autre rive ; suivre son geste ne téléporte personne et ne confère aucun savoir', () => {
  const { world, human, sign } = scene('angel')
  for (let row = 0; row < world.height; row++) world.tiles[row * world.width + 3].freshwater = 'lake'
  sign.x = 4.5
  const appearance = apparitionPerception(world, human, true)
  assert.equal(appearance?.guide?.response, 'noticed')
  assert.deepEqual(human.apparitionMemory?.guideTrust, undefined)
  assert.ok(appearance?.guide)
  appearance.guide.x = 14
  assert.equal(human.apparitionMemory?.guide?.x, targetSite.x)
  applyDecision(world, human, { type: 'followHint', sourceId: sign.id }, brain, roll)
  assert.equal(human.moveDirection, undefined)
  assert.deepEqual({ x: human.x, y: human.y }, point)
  assert.equal(human.apparitionMemory?.guide?.response, 'noticed')
  applyDecision(world, human, { type: 'idle' }, brain, roll)
  assert.equal(human.apparitionMemory?.guide?.response, 'declined')
  world.tiles[2 * world.width + 3].freshwater = undefined
  applyDecision(world, human, { type: 'followHint', sourceId: sign.id }, brain, roll)
  assert.equal(human.apparitionMemory?.guide?.response, 'followed')
  assert.ok(human.moveDirection)
  assert.deepEqual({ x: human.x, y: human.y }, point)
  assert.equal(human.belief, undefined)
  assert.equal(human.knowledge.berry_safe.confidence, 0)
})

test('le même indice peut être suivi ou ignoré par le cerveau et la confiance change seulement après un essai choisi au bon endroit', () => {
  for (const kind of ['berry_safe', 'berry_toxic'] as const) {
    const { world, human, sign } = scene('angel')
    human.dna.curiosity = 1
    human.dna.caution = 0.1
    apparitionPerception(world, human, true)
    const view = perceive(world, human)
    const decision = brain.decide(view, roll)
    assert.equal(decision.type, 'followHint')
    const skeptical = brain.decide({ ...view, dna: { ...view.dna, curiosity: 0.1, sociability: 0.1, caution: 1 } }, roll)
    assert.notEqual(skeptical.type, 'followHint')
    applyDecision(world, human, decision, brain, roll)
    world.resources.push({ id: 'resource-1', kind, ...point, regrowthRemaining: 0 })
    applyDecision(world, human, { type: 'interact', targetId: 'resource-1' }, brain, roll)
    assert.equal(human.apparitionMemory?.guide?.response, 'followed', 'une expérience loin du lieu indiqué ne juge pas le signe')
    assert.equal(structuredClone(human.apparitionMemory)?.guideTrust, undefined)
    Object.assign(human, { ...targetSite, health: 100, hunger: 70 })
    world.resources.push({ id: 'resource-2', kind, ...targetSite, regrowthRemaining: 0 })
    applyDecision(world, human, { type: 'interact', targetId: 'resource-2' }, brain, roll)
    const trust = human.apparitionMemory?.guideTrust
    assert.ok(trust && trust.confidence > 0)
    assert.equal(human.apparitionMemory?.guide?.response, kind === 'berry_safe' ? 'helped' : 'hurt')
    assert.ok(kind === 'berry_safe' ? trust.value > 0 : trust.value < 0)
    const witness = createFounder('human-2', 'Iris', targetSite, () => 0.5)
    world.humans.push(witness)
    transmitCulture(world, () => 0)
    assert.equal(witness.apparitionMemory, undefined, 'un témoignage ne fabrique pas une expérience personnelle')
    assert.equal(witness.belief, undefined)
    // Iris has left before the second sign. The observer now weighs the guide without a competing invitation.
    world.humans = [human]
    const other = { ...sign, id: 'apparition-2', x: human.x, y: human.y, destination: { x: human.x + 3, y: human.y } }
    world.apparitions = [other]
    apparitionPerception(world, human, true)
    const next = perceive(world, human)
    const undecided = { ...next, nearby: [], spatialMemory: [], materialOptions: [], dna: { ...next.dna, curiosity: 0.5, sociability: 0.5, caution: 0.5 } }
    assert.equal(brain.decide(undecided, roll).type === 'followHint', kind === 'berry_safe')
  }
})

test('en pause, aucun souvenir d’apparition ne commence ni ne vieillit', () => {
  const { world, human } = scene('dread')
  const engine = new SimulationEngine(world, brain)
  engine.setSpeed(0)
  engine.advance(270)
  assert.equal(structuredClone(human.apparitionMemory), undefined)
  engine.setSpeed(1)
  engine.advance(0.05)
  const snapshot = structuredClone(human.apparitionMemory)
  assert.ok(snapshot?.fright)
  engine.setSpeed(0)
  engine.advance(GUIDE_MEMORY_SECONDS)
  assert.deepEqual(human.apparitionMemory, snapshot)
})

test('avec le cerveau de production, la même indication suivie est évaluée à partir des baies réellement trouvées', () => {
  for (const fruit of ['berry_safe', 'berry_toxic'] as const) {
    const { world, human, sign } = scene('angel', { x: 18.5, y: 3.5 })
    world.width = 30
    world.height = 7
    world.tiles = Array.from({ length: 210 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 }))
    Object.assign(human, { x: 4.5, y: 3.5, hunger: 77, thirst: 0 })
    Object.assign(sign, { x: human.x, y: human.y + 0.5 })
    world.resources.push({ id: 'resource-1', kind: fruit, x: 18.5, y: 3.5, regrowthRemaining: 0 })
    assert.deepEqual(perceive(world, human).nearby, [], 'la baie est hors de vue au départ')
    const engine = new SimulationEngine(world)
    const sensed = new Set<string>()
    for (let tick = 0; tick < 380; tick++) {
      engine.advance(0.05)
      const response = human.apparitionMemory?.guide?.response
      if (response) sensed.add(response)
    }
    assert.ok(sensed.has('followed'))
    assert.ok(sensed.has(fruit === 'berry_safe' ? 'helped' : 'hurt'))
    assert.ok(human.knowledge[fruit].confidence > 0)
    assert.equal(human.belief, undefined)
  }
})

test('des blessures différentes marquent le lieu réellement éprouvé et réveillent le blessé sans lui enseigner une cause surnaturelle ou animale', () => {
  for (const cause of ['éclair', 'impact', 'vague'] as const) {
    const { world, human } = scene('dread')
    delete world.apparitions
    const untouched = createFounder('human-2', 'Iris', { x: 10, y: human.y }, () => 0.5)
    world.humans.push(untouched)
    human.activity = 'sleeping'
    human.restStartEnergy = 30
    human.restStartContext = { time: 0, hunger: 0, energy: 30, thirst: 0 }
    let at = 0
    if (cause === 'éclair') lightningSurge(world, human, 0.2)
    if (cause === 'impact') {
      assert.ok(fallingAsteroid(world, { x: human.x + 2.5, y: human.y }, 0).ok)
      at = 1.2
      updateDisasters(world, at)
    }
    if (cause === 'vague') {
      const coast = { x: human.x - 1, y: human.y }
      for (const tile of world.tiles) tile.elevation = 0.01
      world.tiles[2 * world.width + 1] = { biome: 'shallow_water', island: null, elevation: -0.02 }
      assert.ok(summonTsunami(world, coast, 0.1).ok)
      at = 0.25
      updateDisasters(world, at)
    }
    assert.ok(human.health > 0 && human.health < 100)
    assert.equal(human.activity, 'idle')
    assert.equal(human.nextDecisionAt, at)
    assert.equal(human.moveDirection, undefined, 'la physique ne choisit pas sa réaction')
    assert.equal(human.restStartContext, undefined)
    assert.equal(human.restStartEnergy, undefined)
    assert.deepEqual(human.spatialMemory, [{ x: human.x, y: human.y, kind: 'danger', timestamp: at,
      strength: Math.min(1, (100 - human.health) / 30) }])
    assert.equal(human.knowledge.predator.confidence, 0)
    assert.equal(human.belief, undefined)
    assert.equal(human.neuralMemory, undefined)
    assert.deepEqual(untouched.spatialMemory, [])
    assert.equal(untouched.knowledge.predator.confidence, 0)
    assert.ok(world.journal?.some(e => e.category === 'human' && e.humanId === human.id && e.at === at))
  }
})
