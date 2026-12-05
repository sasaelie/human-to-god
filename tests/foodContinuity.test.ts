import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { updateChemistry } from '../src/engine/chemistry'
import { canHarvestMeat, foodStage, placeMeatFromRemains, resolveMeal, updateCooking } from '../src/engine/cooking'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { applyMaterialAction, depositMaterial, materialLabel } from '../src/engine/materials'
import { updateRemains } from '../src/engine/remains'
import { advanceScents, scentResponse } from '../src/engine/scent'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { isValidWorld } from '../src/storage/validateWorld'
import type { Animal, Remains, World } from '../src/types/simulation'

const spot = { x: 5.5, y: 5.5 }
const dry = { season: 'summer', weather: 'clear', temperature: 15, windKph: 0 } as const
const fox = (id: string): Extract<Animal, { kind: 'predator' }> => ({ ...spot, id, species: 'fox', kind: 'predator', age: 3, health: 100, hunger: 80 })
const body = (): Remains => ({ ...spot, sourceId: 'animal-10', species: 'deer', decay: 0.1 })

function meadow(): World {
  return { width: 12, height: 12, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 1,
    tiles: Array.from({ length: 144 }, () => ({ biome: 'grass', island: 'main', elevation: .2 })),
    islands: [{ id: 'main', name: 'Prairie', ...spot }], humans: [], animals: [], resources: [], objects: [],
    remains: [body()], brinePools: [] }
}

test('même chair sur le cadavre ou au même point au sol : un seul renard en tire le même repas', () => {
  function run(detached: boolean) {
    const world = meadow(), carcass = world.remains![0], first = fox('animal-1'), second = fox('animal-2')
    world.animals.push(first, second)
    const piece = detached ? placeMeatFromRemains(world, carcass, spot) : undefined
    if (detached) assert.ok(piece && piece.parts[0].decay === carcass.decay)
    new SimulationEngine(world).advance(0.05)
    assert.ok((first.hunger ?? 100) < 55 && (second.hunger ?? 0) >= 80)
    assert.equal(canHarvestMeat(carcass), false)
    assert.equal(world.objects?.some(object => foodStage(object)), false)
    return first.hunger
  }
  assert.equal(run(false), run(true))
})

test('un loup affamé peut manger la viande, même sur sa propre trace, et épuise la portion commune', () => {
  for (const detached of [false, true]) {
    const world = meadow(), carcass = world.remains![0], second = fox('animal-2')
    const wolf: Animal = { ...fox('animal-1'), species: 'wolf' }
    world.animals.push(wolf, second)
    if (detached) placeMeatFromRemains(world, carcass, spot)
    const field = advanceScents(world, dry, .05)
    assert.ok(field.marks.length > 0)
    wolf.x += 1.8
    assert.equal(scentResponse(world, wolf, field, true), undefined)
    assert.equal(wolf.logs, undefined)
    wolf.x = spot.x
    assert.equal(scentResponse(world, wolf, field, true)?.step, 0)
    assert.equal(wolf.hunger, 45)
    scentResponse(world, second, field)
    assert.equal(second.hunger, 80)
    assert.equal(canHarvestMeat(carcass), false)
    assert.equal(world.objects?.some(object => foodStage(object)), false)
  }
})

test('portage, dépôt et intention périmée ne laissent jamais deux mangeurs prendre une portion', () => {
  const world = meadow(), scavenger = fox('animal-1')
  world.animals.push(scavenger)
  const human = createFounder('human-1', 'Ayla', spot, () => .5)
  human.hunger = 85
  world.humans.push(human)
  const piece = placeMeatFromRemains(world, world.remains![0], spot)!
  const field = advanceScents(world, dry, .05)
  assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: piece.id })?.success)
  assert.equal(scentResponse(world, scavenger, field), undefined)
  assert.equal(scavenger.hunger, 80)
  assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: piece.id })?.success)
  assert.ok(resolveMeal(world, human, { type: 'eatMeat', targetId: piece.id }))
  assert.equal(human.hunger, 53)
  assert.equal(scentResponse(world, scavenger, field), undefined)
  assert.equal(scavenger.hunger, 80)
})

test('la viande vue de loin peut être rejointe et consommée par un humain ordinaire, tant qu’elle reste disponible', () => {
  const world = meadow(), human = createFounder('human-1', 'Ayla', spot, () => .5)
  Object.assign(human, { hunger: 97, thirst: 0, energy: 100 })
  world.humans.push(human)
  world.remains = []
  const place = { x: spot.x + 5, y: spot.y - 2 }
  const piece = depositMaterial(world, 'meat', place)!
  const brain = new LocalLearningBrain()
  const view = perceive(world, human)
  assert.ok(view.meals?.visiblePortions?.some(item => item.id === piece.id))
  assert.deepEqual(view.meals?.portions, [])
  const decision = brain.decide(view, () => 0)
  assert.ok(decision.type === 'move' && decision.reason === 'seekMeal')
  piece.location = { kind: 'carried', humanId: 'human-2' }
  applyDecision(world, human, decision, brain, () => 0)
  assert.equal(human.activity, 'idle')
  piece.location = { kind: 'ground', ...place }

  const engine = new SimulationEngine(world)
  for (let second = 0; second < 8 && world.objects?.includes(piece); second++) engine.advance(1)
  assert.equal(world.objects?.includes(piece), false)
  assert.ok(human.hunger < 75 && (human.mealKnowledge?.raw?.hungerRelief ?? 0) > 0)
})

test('une pièce plus lourde qu’une portion laisse au suivant la masse et la fraîcheur restantes', () => {
  const world = meadow(), scavenger = fox('animal-1')
  world.remains = []
  world.animals.push(scavenger)
  const piece = depositMaterial(world, 'meat', spot, .45)!
  piece.parts[0].decay = .15
  const human = createFounder('human-1', 'Ayla', spot, () => .5)
  human.hunger = 85
  world.humans.push(human)
  assert.ok(resolveMeal(world, human, { type: 'eatMeat', targetId: piece.id }))
  assert.equal(human.hunger, 53)
  assert.ok(Math.abs(piece.parts[0].mass - .15) < 1e-10)
  assert.equal(piece.parts[0].decay, .15)
  world.humans = []
  assert.equal(scentResponse(world, scavenger, advanceScents(world, dry, .05))?.step, 0)
  assert.ok(Math.abs((scavenger.hunger ?? 100) - 62.5) < 1e-10)
  assert.equal(world.objects?.includes(piece), false)
})

test('fraîcheur commune : prendre, reposer ou cuire une viande ne remet pas son âge à zéro', () => {
  for (const temperature of [-5, 25]) {
    const world = meadow(), carcass = world.remains![0], human = createFounder('human-1', 'Iris', spot, () => .5)
    world.humans.push(human)
    const piece = placeMeatFromRemains(world, carcass, spot)!
    world.fires = [{ cell: 65, intensity: 1, fuel: 1, hearth: true }]
    updateCooking(world, 6)
    assert.equal(foodStage(piece), 'cooked')
    assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: piece.id })?.success)
    updateChemistry(world, 20, { ...dry, temperature })
    updateRemains(world, 20, temperature)
    assert.equal(piece.parts[0].decay, carcass.decay)
    assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: piece.id })?.success)
    if (temperature < 0) assert.equal(foodStage(piece), 'cooked')
    else {
      assert.equal(foodStage(piece), 'cooked') // 0.1 + 20 × 1.3 / 120 < 0.32
      updateChemistry(world, 1, { ...dry, temperature })
      assert.equal(foodStage(piece), undefined)
      assert.equal(materialLabel(piece), 'viande avariée')
      assert.equal(resolveMeal(world, human, { type: 'eatMeat', targetId: piece.id }), undefined)
      updateCooking(world, 10)
      assert.equal(foodStage(piece), undefined)
    }
    updateChemistry(world, 500, { ...dry, temperature })
    assert.equal(world.objects?.includes(piece), false)
  }
})

test('vieille sauvegarde, reprise et assemblage : seul le morceau décomposé disparaît', () => {
  const world = generateWorld(42), human = world.humans[0]
  const meat = depositMaterial(world, 'meat', human)!
  const fiber = depositMaterial(world, 'fiber', human)!
  meat.parts.push(fiber.parts[0])
  world.objects!.splice(world.objects!.indexOf(fiber), 1)
  assert.equal(meat.parts[0].decay, undefined)
  assert.ok(isValidWorld(world))
  updateChemistry(world, 5, dry)
  assert.ok(meat.parts[0].decay! > 0)
  const resumed = structuredClone(world)
  assert.ok(isValidWorld(resumed))
  const invalidPiece = resumed.objects!.find(item => item.id === meat.id)!
  invalidPiece.parts[0].decay = 2
  assert.equal(isValidWorld(resumed), false)
  invalidPiece.parts[0].decay = meat.parts[0].decay
  for (const simulation of [world, resumed]) {
    updateChemistry(simulation, 120, dry)
    const remaining = simulation.objects!.find(item => item.id === fiber.id)
    assert.deepEqual(remaining?.parts, [fiber.parts[0]])
    assert.ok(isValidWorld(simulation))
  }
})
