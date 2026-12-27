import { depositMaterial } from '../src/engine/materials'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { actionProgressed } from '../src/engine/actionOutcome'
import { RESOURCES, TICK_SECONDS, WILDLIFE } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { applyDecision, learnFromBites, perceive } from '../src/engine/systems/interactionSystem'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { consumeBerry } from '../src/engine/systems/resourceSystem'
import type { BerryKind, Resource, Tile, World } from '../src/types/simulation'

const brain = new LocalLearningBrain()
const exploit = () => 0.99

function grove() {
  const spot = { x: 2.5, y: 2.5 }
  const human = createFounder('human-1', 'Ayla', spot, () => 0.5)
  human.energy = 100
  const world: World = {
    seed: 1, elapsedSeconds: 0, randomState: 1, width: 10, height: 6,
    tiles: Array.from({ length: 60 }, (): Tile => ({ biome: 'forest', elevation: 0.4, island: 'main' })),
    islands: [{ id: 'main', name: 'Bois', ...spot }], humans: [human], resources: [], animals: [],
    nextHumanId: 2, maxGeneration: 1,
  }
  return { world, human }
}

function shrub(world: World, kind: BerryKind, id = 'arbuste'): Resource {
  const plant = { id, kind, x: 3.5, y: 2.5, regrowthRemaining: 0 }
  world.resources.push(plant)
  return plant
}

test('la vannerie peut être découverte en forêt et une technique acquise change les choix et la réussite', () => {
  const { world, human } = grove()
  depositMaterial(world, 'fiber', human)
  const original = perceive(world, human)
  assert.deepEqual(original.craftKnowledge, { value: 0, confidence: 0 })
  assert.notEqual(brain.decide(original, exploit).type, 'weave')
  const draws = [0, 0.36]
  const trial = brain.decide(original, () => draws.shift() ?? 0)
  assert.deepEqual(trial, { type: 'weave' })
  applyDecision(world, human, trial, brain, () => 0.5)
  assert.equal(human.basket, undefined, 'les premières fibres se défont')
  assert.equal(human.energy, 94)
  assert.deepEqual(human.lastAction, { kind: 'work', action: 'weave', at: 0, state: 'performed',
    effect: 'unsuccessful', energySpent: 6 })
  assert.equal(actionProgressed(human.lastAction!), false)
  assert.ok((human.craftKnowledge?.value ?? 0) < 0)

  const experienced = grove()
  depositMaterial(experienced.world, 'fiber', experienced.human)
  applyDecision(experienced.world, experienced.human, trial, brain, () => 0.2)
  assert.deepEqual(experienced.human.basket, {})
  assert.equal(actionProgressed(experienced.human.lastAction!), true)
  assert.equal(experienced.human.energy, human.energy)
  const firstTrial = experienced.human.craftKnowledge
  assert.ok(firstTrial && firstTrial.fluency === 1 && firstTrial.value < 0, 'fabriquer a demandé un effort')
  const plant = shrub(experienced.world, 'berry_safe')
  experienced.human.hunger = 75
  applyDecision(experienced.world, experienced.human, { type: 'storeBerry', targetId: plant.id }, brain, exploit)
  assert.deepEqual(experienced.human.lastAction, { kind: 'work', action: 'storeBerry', at: 0, state: 'performed',
    effect: 'stored', targetId: plant.id })
  assert.deepEqual(experienced.human.craftKnowledge, firstTrial, 'mettre une baie en réserve ne nourrit personne')
  experienced.human.x = 8.5
  applyDecision(experienced.world, experienced.human, { type: 'eatStored' }, brain, exploit)
  const acquired = experienced.human.craftKnowledge
  assert.ok(acquired && acquired.value > 0 && acquired.confidence > 0)
  human.craftKnowledge = { ...acquired }
  const learned = brain.decide(perceive(world, human), exploit)
  assert.deepEqual(learned, trial)
  applyDecision(world, human, learned, brain, () => 0.5)
  assert.deepEqual(human.basket, {}, 'au même tirage, la technique acquise permet de réussir')
  assert.equal(human.energy, 88)
  applyDecision(world, human, learned, brain, () => 0)
  assert.equal(human.energy, 88, 'un second panier ne peut pas se superposer au premier')
  assert.ok(world.journal?.some(entry => entry.humanId === human.id && /tressé un panier/.test(entry.message)))
})

test('le cerveau réserve une portion quand il est rassasié et la mange loin de la plante avec la faim', () => {
  const { world, human } = grove()
  human.basket = {}
  human.hunger = 0
  human.knowledge.berry_safe = { value: 0.8, confidence: 0.9 }
  const plant = shrub(world, 'berry_safe')
  const other = shrub(world, 'berry_toxic', 'autre')
  const chosen = brain.decide(perceive(world, human), exploit)
  assert.deepEqual(chosen, { type: 'storeBerry', targetId: plant.id })
  applyDecision(world, human, chosen, brain, exploit)
  assert.deepEqual(human.basket, { berry: 'berry_safe' })
  assert.equal(human.hunger, 0)
  assert.equal(plant.regrowthRemaining, RESOURCES.regrowthSeconds)
  assert.equal(consumeBerry(world, human.id, plant.id), false)
  applyDecision(world, human, { type: 'storeBerry', targetId: other.id }, brain, exploit)
  assert.equal(other.regrowthRemaining, 0, 'un panier plein laisse intacte la seconde plante')
  human.x = 9.5
  human.hunger = 80
  human.energy = 30
  const meal = brain.decide(perceive(world, human), exploit)
  assert.deepEqual(meal, { type: 'eatStored' })
  applyDecision(world, human, meal, brain, exploit)
  assert.equal(human.hunger, 45)
  assert.equal(human.energy, 40)
  assert.deepEqual(human.basket, {})
  assert.deepEqual(human.spatialMemory, [], 'la baie transportée ne localise pas un buisson à cet endroit')
  applyDecision(world, human, meal, brain, exploit)
  assert.equal(human.hunger, 45)
  assert.ok(world.journal?.some(entry => /panier et a apaisé sa faim/.test(entry.message)))
})

test('une baie pourpre peut être transportée sans danger et ne révèle ses effets qu’à la dégustation', () => {
  const { world, human } = grove()
  human.basket = {}
  const plant = shrub(world, 'berry_toxic')
  applyDecision(world, human, { type: 'storeBerry', targetId: plant.id }, brain, exploit)
  assert.equal(human.basket.berry, 'berry_toxic')
  assert.equal(human.health, 100)
  assert.equal(human.knowledge.berry_toxic.confidence, 0)
  human.hunger = 85
  const meal = brain.decide(perceive(world, human), exploit)
  assert.deepEqual(meal, { type: 'eatStored' })
  applyDecision(world, human, meal, brain, exploit)
  assert.equal(human.health, 70)
  assert.equal(human.hunger, 85)
  assert.equal(human.slowRemaining, RESOURCES.toxicSlowSeconds)
  assert.ok(human.knowledge.berry_toxic.value < 0)
  assert.equal(human.spatialMemory.length, 0)
})

test('un savoir acquis après la cueillette permet de libérer le panier sans goûter à la baie', () => {
  const { world, human } = grove()
  human.basket = { berry: 'berry_toxic' }
  human.knowledge.berry_toxic = { value: -1, confidence: 0.9 }
  human.hunger = 85
  const refusal = brain.decide(perceive(world, human), exploit)
  assert.deepEqual(refusal, { type: 'discardStored' })
  applyDecision(world, human, refusal, brain, exploit)
  assert.deepEqual(human.basket, {})
  assert.equal(human.health, 100)
  assert.equal(human.hunger, 85)
})

test('la résolution exige des fibres, de l’énergie et un arbuste mûr accessible', () => {
  const { world, human } = grove()
  world.tiles[22].biome = 'grass'
  applyDecision(world, human, { type: 'weave' }, brain, () => 0)
  assert.equal(human.energy, 100)
  assert.equal(human.craftKnowledge, undefined)
  world.tiles[22].biome = 'forest'
  world.burnScars = [22]
  world.burnRevision = 1
  applyDecision(world, human, { type: 'weave' }, brain, () => 0)
  assert.equal(perceive(world, human).fibresHere, false)
  assert.equal(human.basket, undefined, 'la forêt carbonisée ne fournit plus de fibres')
  world.burnScars = []
  world.burnRevision = 2
  depositMaterial(world, 'fiber', human)
  human.energy = 2
  applyDecision(world, human, { type: 'weave' }, brain, () => 0)
  assert.equal(human.basket, undefined)
  assert.equal(human.energy, 2)

  human.basket = {}
  const plant = shrub(world, 'berry_safe')
  human.x = 1.99
  world.tiles[22] = { biome: 'deep_water', elevation: -1, island: null }
  applyDecision(world, human, { type: 'storeBerry', targetId: plant.id }, brain, exploit)
  assert.deepEqual(human.basket, {})
  assert.equal(plant.regrowthRemaining, 0)
})

test('le brassard est une expérience distincte et protège contre une seule morsure qui aurait touché', () => {
  const { world, human } = grove()
  depositMaterial(world, 'branch', human)
  const view = perceive(world, human)
  assert.deepEqual(view.guardKnowledge, { value: 0, confidence: 0 })
  const draws = [0, 0.33]
  const trial = brain.decide(view, () => draws.shift() ?? 0)
  assert.deepEqual(trial, { type: 'makeGuard' })
  applyDecision(world, human, trial, brain, () => 0.2)
  assert.equal(human.barkGuard, true)
  assert.equal(human.basket, undefined)
  assert.equal(human.craftKnowledge, undefined)
  assert.equal(human.energy, 92)
  const technique = human.guardKnowledge
  assert.ok(technique && technique.fluency === 1 && technique.value < 0)

  world.animals.push({ kind: 'predator', species: 'wolf', id: 'loup', x: human.x, y: human.y })
  assert.deepEqual(updateWildlife(world, TICK_SECONDS, exploit), [])
  assert.equal(human.barkGuard, true, 'une attaque esquivée ne brise rien')
  const blocked = updateWildlife(world, WILDLIFE.biteCooldown, () => 0)
  const contact = { x: human.x, y: human.y }
  const at = WILDLIFE.biteCooldown - TICK_SECONDS
  assert.deepEqual(blocked, [{ predatorId: 'loup', humanId: human.id, damage: 0, intercepted: true, at,
    predatorPosition: contact, victimPosition: contact }])
  learnFromBites(world, blocked, brain)
  assert.equal(human.health, 100)
  assert.equal(human.barkGuard, undefined)
  assert.ok((human.guardKnowledge?.confidence ?? 0) > technique.confidence)
  assert.ok((human.guardKnowledge?.value ?? 0) > 0, 'la première interception rend la protection utile')
  assert.deepEqual(human.knowledge.predator, { value: 0, confidence: 0 }, 'aucune blessure à attribuer au loup')
  assert.ok(world.journal?.some(entry => entry.humanId === human.id && entry.at === at && /brassard.*brisé/.test(entry.message)))
  const bite = updateWildlife(world, WILDLIFE.biteCooldown, () => 0)
  learnFromBites(world, bite, brain)
  assert.equal(bite[0].damage, WILDLIFE.biteDamage)
  assert.equal(human.health, 75)
  assert.ok(human.knowledge.predator.value < 0)
})
