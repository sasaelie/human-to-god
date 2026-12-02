import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { applyGodPower } from '../src/engine/godPowers'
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
  depositMaterial(world, 'mineral', spot)
  depositMaterial(world, 'hide', spot)
  return world
}

function assemble(world: World) {
  const brain = new NeuralLearningBrain(), human = world.humans[0]
  for (let turn = 0; turn < 3; turn++) {
    const view = perceive(world, human)
    const intent = brain.decide(view, deliberate)
    assert.equal(intent.type, 'manipulate')
    applyDecision(world, human, intent, brain, deliberate)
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
  assert.deepEqual(rebuilt.parts.map(part => part.kind).sort(), ['hide', 'mineral'])
})
