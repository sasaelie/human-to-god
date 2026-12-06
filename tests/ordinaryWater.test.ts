import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { PHYSIOLOGY } from '../src/engine/constants'
import { addSpring } from '../src/engine/hydrology'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

function clearing() {
  const width = 25
  const human = createFounder('human-1', 'Ayla', { x: 7.5, y: 7.5 }, () => 0.5)
  const world: World = { width, height: width, seed: 91, elapsedSeconds: 0, randomState: 99,
    tiles: Array.from({ length: width ** 2 }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
    islands: [{ id: 'main', name: 'Clairière', x: 7.5, y: 7.5 }], nextHumanId: 2, maxGeneration: 1,
    humans: [human], animals: [], resources: [], objects: [], weatherControl: 'dry' }
  return { world, human }
}

test('la soif avant le seuil critique motive un essai à portée, malgré le repos, la curiosité ou une invitation', () => {
  const { world, human } = clearing()
  assert.ok(addSpring(world, { x: 8.5, y: 7.5 }))
  Object.assign(human, { thirst: 67, hunger: 0, energy: 7, restKnowledge: { value: 1, confidence: 1 } })
  human.dna.curiosity = 1
  world.resources.push({ id: 'resource-1', kind: 'berry_toxic', x: 7.5, y: 8.5, regrowthRemaining: 0 })
  const brain = new LocalLearningBrain()
  const view = perceive(world, human)
  assert.deepEqual(view.waterKnowledge?.fresh_water, { value: 0, confidence: 0 })
  const decision = brain.decide({ ...view, courtship: { targetId: 'invitation', invited: true, distance: 0 } }, () => 0)
  assert.deepEqual(decision, { type: 'interact', targetId: 'water:fresh_water:8:7' })
  assert.equal(human.thirst, 67)
  applyDecision(world, human, decision, brain, () => 0)
  assert.equal(human.thirst, 27)
  assert.ok((human.waterKnowledge?.fresh_water.thirstRelief ?? 0) > 0)
})

test('une fatigue élevée laisse rejoindre une berge hors axe et boire avant le seuil critique', () => {
  const { world, human } = clearing()
  Object.assign(human, { thirst: 67, hunger: 0, energy: 2, restKnowledge: { value: 1, confidence: 1 } })
  const lake = { x: 12.5, y: 9.5 }
  world.tiles[9 * world.width + 12].freshwater = 'lake'
  const engine = new SimulationEngine(world)
  const initial = perceive(world, human).nearby.find(entity => entity.kind === 'fresh_water')
  assert.ok(initial?.contact && !initial.inReach)
  let drank = false
  for (let second = 0; second < 16; second++) {
    const before = human.thirst ?? 0
    engine.advance(1)
    if ((human.thirst ?? 100) < before - 20) {
      drank = true
      assert.ok(before < PHYSIOLOGY.criticalNeed)
      assert.ok(Math.hypot(lake.x - human.x, lake.y - human.y) <= 2)
      break
    }
    assert.equal(human.waterKnowledge?.fresh_water.confidence ?? 0, 0)
  }
  assert.equal(drank, true)
  assert.ok(human.spatialMemory.some(memory => memory.kind === 'water'))
})

test('le geste revalide le point choisi et accepte la source encore à portée quand une plus proche apparaît', () => {
  const { world, human } = clearing()
  const point = { x: 9.5, y: 7.5 }
  assert.ok(addSpring(world, point))
  const brain = new LocalLearningBrain()
  const source = perceive(world, human).nearby.find(entity => entity.kind === 'fresh_water')
  assert.ok(source?.inReach)
  const action = { type: 'interact', targetId: source.id } as const
  assert.ok(addSpring(world, { x: 8.5, y: 7.5 }))
  human.thirst = 70
  applyDecision(world, human, action, brain, () => 0)
  assert.equal(human.thirst, 30)
  const confidence = human.waterKnowledge?.fresh_water.confidence
  delete world.tiles[7 * world.width + 9].freshwater
  human.thirst = 70
  applyDecision(world, human, action, brain, () => 0)
  assert.equal(human.thirst, 70)
  assert.equal(human.waterKnowledge?.fresh_water.confidence, confidence)
  assert.ok(human.lastAction?.kind === 'contact' && human.lastAction.state === 'refused')
})

test('avec la même distance, la soif seule ne distingue pas deux effets inconnus', () => {
  const { world, human } = clearing()
  assert.ok(addSpring(world, { x: 8.5, y: 7.5 }))
  world.tiles[7 * world.width + 6] = { biome: 'shallow_water', elevation: -0.1, island: null }
  const brain = new LocalLearningBrain()
  for (const thirst of [93, 70]) {
    human.thirst = thirst
    const view = perceive(world, human)
    const choices = [0, 0.99].map(value => brain.decide(view, () => value))
    assert.deepEqual(new Set(choices.map(action => 'targetId' in action ? action.targetId : undefined)),
      new Set(['water:fresh_water:8:7', 'water:salt_water:6:7']))
  }
  applyDecision(world, human, { type: 'interact', targetId: 'water:salt_water:6:7' }, brain, () => 0)
  assert.ok((human.waterKnowledge?.salt_water.value ?? 0) < 0)
  assert.equal(human.thirst, 90)
  assert.deepEqual(brain.decide(perceive(world, human), () => 0), { type: 'interact', targetId: 'water:fresh_water:8:7' })
})

test('la faim précritique donne suite à une baie mûre visible puis tient compte de l’effet réellement découvert', () => {
  for (const kind of ['berry_safe', 'berry_toxic'] as const) {
    const { world, human } = clearing(), brain = new LocalLearningBrain()
    const berry = { id: 'resource-1', x: 11.5, y: 9.5, kind, regrowthRemaining: 0 }
    world.resources.push(berry)
    Object.assign(human, { hunger: 69, thirst: 0, energy: 30, restKnowledge: { value: 1, confidence: 1 } })
    const first = brain.decide(perceive(world, human), () => 0)
    assert.ok(first.type === 'move' && first.targetId === berry.id)
    assert.equal(human.knowledge[kind].confidence, 0)
    const engine = new SimulationEngine(world)
    for (let second = 0; second < 9 && berry.regrowthRemaining === 0; second++) engine.advance(1)
    assert.ok(berry.regrowthRemaining > 0)
    assert.ok(human.knowledge[kind].confidence > 0)
    if (kind === 'berry_safe') assert.ok(human.hunger < 50)
    else assert.equal(human.health, 70)
  }
})

test('un détour visible mène à une source ou un fruit, et un chenal sans passage bloque le geste', () => {
  for (const resource of ['spring', 'berry'] as const) for (const open of [true, false]) {
    const { world, human } = clearing()
    const destination = { x: 9.5, y: 7.5 }
    const targetId = resource === 'spring' ? 'water:fresh_water:9:7' : 'resource-1'
    if (resource === 'spring') assert.ok(addSpring(world, destination))
    else world.resources.push({ id: targetId, ...destination, kind: 'berry_safe', regrowthRemaining: 0 })
    for (let row = 0; row < world.height; row++) if (!open || row === 7) {
      world.tiles[row * world.width + 8] = { biome: 'deep_water', elevation: -1, island: null }
    }
    Object.assign(human, { hunger: resource === 'berry' ? 70 : 0, thirst: resource === 'spring' ? 70 : 0,
      waterKnowledge: { fresh_water: { value: 0, confidence: 0 }, salt_water: { value: -1, confidence: 1 } } })
    const brain = new LocalLearningBrain()
    const view = perceive(world, human)
    assert.ok(view.nearby.find(entity => entity.id === targetId)?.directPathBlocked)
    const decision = brain.decide(view, () => 0.99)
    if (open) assert.ok(decision.type === 'move' && decision.targetId === targetId && decision.waypoint)
    else assert.ok(!('targetId' in decision) || decision.targetId !== targetId)
    // A forged decision across the channel still cannot reach the resource.
    applyDecision(world, human, { type: 'interact', targetId }, brain, () => 0)
    assert.equal(resource === 'spring' ? human.thirst : human.hunger, 70)
    const engine = new SimulationEngine(world)
    for (let second = 0; second < 8; second++) engine.advance(1)
    assert.equal(resource === 'spring' ? (human.waterKnowledge?.fresh_water.confidence ?? 0) > 0
      : human.knowledge.berry_safe.confidence > 0, open)
    assert.notEqual(world.tiles[Math.floor(human.y) * world.width + Math.floor(human.x)].biome, 'deep_water')
  }
})

test('une déshydratation dommageable évite le détour pour une faim modérée et conserve une bouchée à portée', () => {
  const { world, human } = clearing()
  Object.assign(human, { hunger: 70, thirst: 100, energy: 15, health: 28 })
  human.knowledge.berry_safe = { value: 1, confidence: 1, hungerRelief: 0.35 }
  const berry = { id: 'resource-1', x: 13.5, y: 7.5, kind: 'berry_safe' as const, regrowthRemaining: 0 }
  world.resources.push(berry)
  const brain = new LocalLearningBrain()
  const decide = () => brain.decide(perceive(world, human), () => 0.99)
  const search = decide()
  assert.ok(search.type === 'move' && search.reason === 'explore')
  human.thirst = 0
  const withoutDehydration = decide()
  assert.ok(withoutDehydration.type === 'move' && withoutDehydration.targetId === berry.id)
  human.thirst = human.hunger = 100
  const twoNeeds = decide()
  assert.ok(twoNeeds.type === 'move' && twoNeeds.targetId === berry.id)
  human.hunger = 70
  berry.x = 8.5
  assert.deepEqual(decide(), { type: 'interact', targetId: berry.id })
})
