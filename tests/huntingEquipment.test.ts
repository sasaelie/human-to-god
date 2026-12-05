import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { describeThought } from '../src/engine/brain/describeThought'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { WILDLIFE } from '../src/engine/constants'
import { applyGodPower } from '../src/engine/godPowers'
import { effectiveSpeed, effectiveStrength } from '../src/engine/humanLife'
import { implementQuality, validImplementMemory } from '../src/engine/huntingEquipment'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { tryHuntPrey } from '../src/engine/systems/wildlifeSystem'
import type { Animal, World } from '../src/types/simulation'

const spot = { x: 4.5, y: 4.5 }, deliberate = () => 0.94

function clearing(): World {
  const human = createFounder('human-1', 'Ayo', spot, () => 0.5)
  Object.assign(human, { energy: 100, age: 30, hunger: 90, thirst: 0 })
  const world: World = { seed: 1, width: 10, height: 10, elapsedSeconds: 0, randomState: 1, humans: [human],
    islands: [{ id: 'main', name: 'Clairière', ...spot }], resources: [], animals: [], nextHumanId: 2, maxGeneration: 1,
    tiles: Array.from({ length: 100 }, () => ({ biome: 'grass', island: 'main', elevation: 0.5 })), objects: [] }
  depositMaterial(world, 'branch', spot)
  depositMaterial(world, 'fiber', spot)
  return world
}

function assemble(world: World) {
  const brain = new NeuralLearningBrain(), human = world.humans[0]
  for (let turn = 0; turn < 3; turn++) {
    const action = perceive(world, human).implement?.preparation
    assert.ok(action)
    applyDecision(world, human, { type: 'manipulate', action }, brain, deliberate)
  }
  assert.equal(world.objects?.length, 1)
  const tool = world.objects![0]
  assert.equal(tool.parts.length, 2)
  assert.deepEqual(tool.location, { kind: 'carried', humanId: human.id })
  return tool
}

test('la révélation permet de préparer une arme locale, de s’en servir, puis une saisie périmée ne frappe personne', () => {
  const world = clearing(), human = world.humans[0], brain = new NeuralLearningBrain()
  assert.equal(perceive(world, human).implement?.preparation, undefined)
  assert.ok(applyGodPower(world, { power: 'illuminate', humanId: human.id }, deliberate).ok)
  human.hunger = 65
  const tool = assemble(world)
  assert.ok(implementQuality(tool.parts) > implementQuality([tool.parts[0]]))
  const firstQuality = implementQuality(tool.parts)
  const added = depositMaterial(world, 'mineral', spot)
  assert.ok(added)
  for (let turn = 0; turn < 2; turn++) {
    applyDecision(world, human, brain.decide(perceive(world, human), deliberate), brain, deliberate)
  }
  assert.equal(world.objects?.length, 1)
  assert.ok(tool.parts.some(part => part.id === added.id))
  assert.ok(implementQuality(tool.parts) > firstQuality)
  const wolf: Animal = { id: 'animal-1', kind: 'predator', species: 'wolf', ...spot, health: 100 }
  world.animals.push(wolf)
  const intent = brain.decide(perceive(world, human), () => 0)
  assert.deepEqual(intent, { type: 'defend', targetId: wolf.id, objectId: tool.id })
  applyDecision(world, human, intent, brain, () => 0)
  assert.ok(wolf.health! < 100)
  assert.ok(validImplementMemory(human.implementMemory))
  const injured = wolf.health
  wolf.x += 3
  applyDecision(world, human, intent, brain, () => 0)
  assert.equal(wolf.health, injured)
  wolf.x = spot.x
  tool.location = { kind: 'ground', ...spot }
  applyDecision(world, human, intent, brain, () => 0)
  assert.equal(wolf.health, injured)
})

test('après un essai de chasse réussi, une personne ordinaire peut refaire son équipement avec de nouvelles pièces', () => {
  const learned = clearing(), ordinary = learned.humans[0], brain = new NeuralLearningBrain()
  const [first, second] = learned.objects!
  const use = (decision: Parameters<typeof applyDecision>[2]) => applyDecision(learned, ordinary, decision, brain, deliberate)
  use({ type: 'manipulate', action: { gesture: 'take', targetId: first.id } })
  use({ type: 'manipulate', action: { gesture: 'take', targetId: second.id } })
  use({ type: 'manipulate', action: { gesture: 'join', targetId: first.id, otherId: second.id } })
  const prey: Animal = { ...spot, id: 'animal-1', kind: 'prey', species: 'rabbit' }
  learned.animals.push(prey)
  assert.ok(tryHuntPrey(learned, ordinary, prey, () => 0))
  assert.ok(validImplementMemory(ordinary.implementMemory))
  assert.equal(ordinary.implementMemory?.[0].trials, 1)
  assert.equal(ordinary.hunger, 30)
  const next = clearing()
  next.humans[0].implementMemory = structuredClone(ordinary.implementMemory)
  next.objects!.forEach(piece => { piece.parts[0].id = piece.id += '-new' })
  const rebuilt = assemble(next)
  assert.deepEqual(rebuilt.parts.map(part => part.kind).sort(), ['branch', 'fiber'])
})

test('ramasser une pierre brute reste possible et ne change ni l’intention ni le résultat de la chasse', () => {
  const world = clearing(), human = world.humans[0], brain = new NeuralLearningBrain()
  world.objects = []
  assert.ok(applyGodPower(world, { power: 'illuminate', humanId: human.id }, deliberate).ok)
  human.dna = { ...human.dna, strength: 0.2, speed: 0.3 }
  const stone = depositMaterial(world, 'stone', spot)!
  human.implementMemory = [{ parts: ['stone'], trials: 4, value: 1 }]
  assert.equal(perceive(world, human).implement?.preparation, undefined)
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'take', targetId: stone.id } }, brain, deliberate)
  assert.deepEqual(stone.location, { kind: 'carried', humanId: human.id })
  const prey: Animal = { ...spot, id: 'animal-1', kind: 'prey', species: 'rabbit' }
  world.animals.push(prey)
  const view = perceive(world, human), hunt = { type: 'interact' as const, targetId: prey.id }
  assert.equal(view.implement?.huntingLabel, undefined)
  assert.doesNotMatch(describeThought(view, hunt), /pierre|outil/)
  const bareProb = WILDLIFE.huntBaseChance + WILDLIFE.huntStrengthWeight * effectiveStrength(human) +
    WILDLIFE.huntSpeedWeight * effectiveSpeed(human)
  const roll = () => bareProb + 0.02
  const control = structuredClone(world)
  control.objects = []
  const armed = structuredClone(control), hunter = armed.humans[0]
  const branch = depositMaterial(armed, 'branch', spot)!
  applyDecision(armed, hunter, { type: 'manipulate', action: { gesture: 'take', targetId: branch.id } }, brain, deliberate)
  assert.match(describeThought(perceive(armed, hunter), hunt), /branche/)
  applyDecision(world, human, hunt, brain, roll)
  applyDecision(control, control.humans[0], hunt, brain, roll)
  applyDecision(armed, hunter, hunt, brain, roll)
  assert.equal(human.hunger, 90)
  assert.equal(human.hunger, control.humans[0].hunger)
  assert.equal(world.animals.length, control.animals.length)
  assert.deepEqual(human.implementMemory, [{ parts: ['stone'], trials: 4, value: 1 }])
  assert.ok(human.logs.some(line => /proie qui lui a échappé/.test(line)))
  assert.ok(!human.logs.some(line => /proie.+pierre/.test(line)))
  assert.equal(armed.animals.length, 0)
  assert.equal(hunter.hunger, 30)
  assert.ok(hunter.logs.some(line => /proie.+branche/.test(line)))
})

test('sans proie repérée, un humain qui connaît le bâton fait passer la recherche avant la préparation quand sa faim presse', () => {
  const world = clearing(), human = world.humans[0], brain = new NeuralLearningBrain()
  human.implementMemory = [{ parts: ['branch'], trials: 4, value: 1 }]
  human.hunger = 45
  assert.equal(brain.decide(perceive(world, human), deliberate).type, 'manipulate')
  human.hunger = 85
  const searching = brain.decide(perceive(world, human), deliberate)
  assert.equal(searching.type, 'move')
  assert.ok(searching.type === 'move' && searching.reason === 'explore')
})

test('une pierre peut aider à se défendre au contact, tandis que poursuivre un loup exige un bâton façonné', () => {
  const world = clearing(), human = world.humans[0], brain = new NeuralLearningBrain()
  assert.ok(applyGodPower(world, { power: 'illuminate', humanId: human.id }, deliberate).ok)
  const stone = depositMaterial(world, 'stone', spot)!
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'take', targetId: stone.id } }, brain, deliberate)
  const wolf: Animal = { id: 'animal-1', kind: 'predator', species: 'wolf', ...spot, health: 100 }
  world.animals.push(wolf)
  applyDecision(world, human, { type: 'huntPredator', targetId: wolf.id, objectId: stone.id }, brain, () => 0)
  assert.equal(wolf.health, 100)
  const view = perceive(world, human)
  const defend = { type: 'defend' as const, targetId: wolf.id, objectId: stone.id }
  assert.equal(view.implement?.heldId, stone.id)
  assert.match(describeThought(view, defend), /défendre.+pierre/)
  applyDecision(world, human, defend, brain, () => 0)
  assert.ok(wolf.health! < 100)
  assert.ok(human.logs.some(line => /défendre.+pierre/.test(line)))
})
