import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { foodStage, placeMeatFromRemains, updateCooking } from '../src/engine/cooking'
import { createFounder } from '../src/engine/mapGenerator'
import { applyMaterialAction, depositMaterial } from '../src/engine/materials'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

const brain = new NeuralLearningBrain()
const roll = () => 0.99
function clearing() {
  const pos = { x: 2.5, y: 1.5 }
  const human = createFounder('human-1', 'Ayla', pos, () => 0.5)
  human.energy = 50
  human.hunger = 85
  const world: World = { width: 7, height: 3, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 2,
    tiles: Array.from({ length: 21 }, () => ({ biome: 'grass', island: 'main', elevation: 0.2 })),
    islands: [{ id: 'main', name: 'Clairière', ...pos }], humans: [human], animals: [], resources: [], objects: [],
    remains: [{ ...pos, species: 'deer', sourceId: 'animal-1', decay: 0 }], fires: [{ cell: 10, intensity: 1, fuel: 1 }] }
  return { human, world }
}

test('la cuisson transforme une seule portion, interrompue hors du feu puis reprise à la même exposition', () => {
  const { world, human } = clearing()
  const cut = { type: 'cutMeat', targetId: 'animal-1' } as const
  applyDecision(world, human, cut, brain, roll)
  applyDecision(world, human, cut, brain, roll)
  assert.equal(world.remains?.[0].meatTaken, true)
  assert.equal(world.objects?.length, 1)
  const piece = world.objects![0]
  assert.equal(piece.parts[0].sourceId, cut.targetId)
  assert.equal(human.hunger, 85)
  updateCooking(world, 20)
  assert.equal(piece.parts[0].cooked, undefined)
  applyDecision(world, human, { type: 'placeByFire', targetId: piece.id, cell: 10 }, brain, roll)
  assert.equal(piece.location.kind, 'ground')
  updateCooking(world, 2)
  assert.equal(piece.parts[0].cooked, 0.4)
  assert.equal(human.sawMeatCook, undefined)
  const fire = world.fires!.pop()!
  updateCooking(world, 20)
  assert.equal(piece.parts[0].cooked, 0.4)
  world.fires!.push(fire)
  world.tiles[10].freshwater = 'river'
  updateCooking(world, 20)
  assert.equal(piece.parts[0].cooked, 0.4)
  delete world.tiles[10].freshwater
  const rival = createFounder('human-2', 'Iris', human, () => 0.5)
  Object.assign(rival, { x: 6.5, y: 2.5, hunger: 90 })
  world.humans.push(rival)
  updateCooking(world, 3.1)
  assert.equal(foodStage(piece), 'cooked')
  assert.equal(human.sawMeatCook, true)
  assert.equal(rival.sawMeatCook, undefined)
  assert.ok(!Object.hasOwn(human, 'mealKnowledge'))
  const eat = { type: 'eatMeat', targetId: piece.id } as const
  applyDecision(world, rival, eat, brain, roll)
  assert.equal(world.objects?.length, 1)
  applyDecision(world, human, eat, brain, roll)
  assert.equal(human.hunger, 31)
  assert.equal(world.objects?.length, 0)
  assert.ok(human.mealKnowledge?.cooked?.hungerRelief)
  assert.ok(human.neuralMemory?.recent.some(event => event.kind === 'cookedMeat'))
  applyDecision(world, human, eat, brain, roll)
  assert.equal(human.hunger, 31)
})

test('après avoir vu la transformation et goûté les deux portions, la faim peut faire réutiliser le feu', () => {
  const { world, human } = clearing()
  const raw = depositMaterial(world, 'meat', human)!
  const cooked = depositMaterial(world, 'meat', { x: 3.5, y: 1.5 })!
  updateCooking(world, 5)
  applyDecision(world, human, { type: 'eatMeat', targetId: raw.id }, brain, roll)
  assert.equal(human.hunger, 53)
  human.hunger = 85
  applyDecision(world, human, { type: 'eatMeat', targetId: cooked.id }, brain, roll)
  assert.equal(human.hunger, 31)
  const next = depositMaterial(world, 'meat', human)!
  assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: next.id })?.success)
  human.hunger = 85
  const thirst = human.thirst
  human.thirst = 100
  assert.deepEqual(brain.decide(perceive(world, human), roll), { type: 'eatMeat', targetId: next.id })
  human.thirst = thirst
  const decision = brain.decide(perceive(world, human), roll)
  assert.deepEqual(decision, { type: 'placeByFire', targetId: next.id, cell: 10 })
  applyDecision(world, human, decision, brain, roll)
  assert.equal(next.location.kind, 'ground')
  const waiting = brain.decide(perceive(world, human), roll)
  assert.deepEqual(waiting, { type: 'idle', reason: 'mealCooking' })
  human.hunger = 96
  assert.deepEqual(brain.decide(perceive(world, human), roll), { type: 'eatMeat', targetId: next.id })
  human.hunger = 85
  updateCooking(world, 6)
  assert.deepEqual(brain.decide(perceive(world, human), roll), { type: 'eatMeat', targetId: next.id })
})

test('les os et la viande déjà consommée ne fournissent aucune nouvelle portion', () => {
  const { world, human } = clearing()
  const body = world.remains![0]
  const cut = { type: 'cutMeat', targetId: body.sourceId } as const
  body.decay = 0.8
  applyDecision(world, human, cut, brain, roll)
  body.decay = 0
  body.meatTaken = true
  applyDecision(world, human, cut, brain, roll)
  assert.deepEqual(world.objects, [])
})

test('un prélèvement divin et un essai humain se partagent la même portion disponible', () => {
  const { world, human } = clearing()
  const body = world.remains![0]
  assert.equal(placeMeatFromRemains(world, body, { x: -1, y: 0 }), undefined)
  assert.equal(body.meatTaken, undefined)
  const meal = placeMeatFromRemains(world, body, { x: 3.5, y: 1.5 })
  assert.ok(meal)
  applyDecision(world, human, { type: 'cutMeat', targetId: body.sourceId }, brain, roll)
  assert.equal(world.objects?.length, 1)
  updateCooking(world, 6)
  assert.equal(foodStage(meal), 'cooked')
})
