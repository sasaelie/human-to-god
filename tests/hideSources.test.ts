import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

const brain = new LocalLearningBrain()
const rolls = () => 0.99

function meadow() {
  const place = { x: 1.5, y: 1.5 }
  const human = createFounder('human-1', 'Ayla', place, () => 0.5)
  human.thermalLoad = -70
  const world: World = { width: 18, height: 3, seed: 1, randomState: 1, elapsedSeconds: 0,
    maxGeneration: 1, nextHumanId: 2, islands: [{ id: 'main', name: 'Prairie', ...place }],
    tiles: Array.from({ length: 54 }, () => ({ biome: 'grass', island: 'main', elevation: 0.2 })),
    humans: [human], animals: [], resources: [], objects: [], remains: [] }
  return { world, human }
}

test('la recherche vise la peau entière au sol, puis ramasse et porte le même objet', () => {
  const { world, human } = meadow()
  human.hideWarmth = { value: 0.8, confidence: 0.9 }
  const scrap = depositMaterial(world, 'hide', human, 0.2, 'old')!
  Object.assign(scrap.parts[0], { species: 'deer', fragmentOf: 'old-piece' })
  const hide = depositMaterial(world, 'hide', { x: 6.5, y: 1.5 }, 0.5, 'rabbit-1')!
  hide.parts[0].species = 'rabbit'
  const choose = () => brain.decide(perceive(world, human), rolls)
  const approach = choose()
  assert.ok(approach.type === 'move' && approach.reason === 'seekHide' && approach.targetId === hide.id)
  applyDecision(world, human, approach, brain, rolls)
  assert.ok(human.moveDirection && human.moveDirection.x > 0)
  human.x = 6.1
  for (const gesture of ['take', 'wear']) {
    const choice = choose()
    assert.ok(choice.type === 'manipulate' && choice.purpose === 'warmth')
    assert.deepEqual(choice.action, { gesture, targetId: hide.id })
    applyDecision(world, human, choice, brain, rolls)
  }
  assert.equal(human.hide, 'rabbit')
  assert.deepEqual(hide.location, { kind: 'carried', humanId: human.id, worn: true })
  assert.equal(scrap.location.kind, 'ground')
  assert.equal(perceive(world, human).visibleHide, undefined)
  assert.match(human.logs.at(-1) ?? '', /moins froid/)
})

test('la recherche distingue une source hors de vue, séparée par l’eau, déjà prélevée ou trop lourde', () => {
  const { world, human } = meadow()
  human.hideWarmth = { value: 0.8, confidence: 0.9 }
  const body = { x: 16.5, y: 1.5, decay: 0, sourceId: 'animal-2', species: 'rabbit' as const, hideTaken: false }
  world.remains!.push(body)
  assert.equal(perceive(world, human).visibleHide, undefined)
  body.x = 7.5
  const view = perceive(world, human)
  assert.equal(view.visibleHide?.id, body.sourceId)
  const action = brain.decide(view, rolls)
  assert.ok(action.type === 'move' && action.reason === 'seekHide')
  const barrier = world.tiles[world.width + 4]
  barrier.freshwater = 'lake'
  const across = perceive(world, human).visibleHide
  assert.ok(across?.directPathBlocked && !across.inReach)
  applyDecision(world, human, action, brain, rolls)
  assert.equal(human.moveDirection, undefined)
  delete barrier.freshwater
  body.hideTaken = true
  applyDecision(world, human, action, brain, rolls)
  assert.equal(human.moveDirection, undefined)
  const heavyHide = depositMaterial(world, 'hide', human, 30, body.sourceId)!
  heavyHide.parts[0].species = 'deer'
  const heavy = perceive(world, human).visibleHide
  assert.ok(heavy?.id === heavyHide.id && heavy.inReach && heavy.carryBlocked)
})

test('observer le geste augmente les essais sans attribuer au témoin la chaleur ressentie par autrui', () => {
  const { world, human } = meadow()
  world.remains!.push({ x: 7.5, y: 1.5, decay: 0, sourceId: 'animal-2', species: 'deer' })
  const view = perceive(world, human)
  const observed = { ...view, materialKnowledge: [{ gesture: 'wear', material: 'hide', source: 'observation',
    value: 0, confidence: 0.3, change: 1 } as const] }
  let free = 0, withExample = 0, imitations = 0
  for (let i = 0; i < 200; i++) {
    for (const candidate of [view, observed]) {
      const draws = [0, (i + 0.5) / 200]
      const result = brain.decide(candidate, () => draws.shift() ?? 0)
      if (result.type !== 'move' || result.reason !== 'seekHide') continue
      assert.notEqual(result.purpose, 'warmth')
      if (candidate === view) free++
      else withExample++
      if (result.purpose === 'imitation') imitations++
    }
  }
  assert.ok(free > 0 && withExample > free && imitations > 0)
})
