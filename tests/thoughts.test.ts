import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { describeThought } from '../src/engine/brain/describeThought'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { PerceptionIndex } from '../src/engine/systems/perceptionIndex'
import { routeTo } from '../src/engine/illumination/routes'
import { depositMaterial } from '../src/engine/materials'
import { isValidWorld } from '../src/storage/validateWorld'
import type { World } from '../src/types/simulation'

test('la pensée décrit l’intention du cerveau, même en cas d’essai infructueux', () => {
  const world = generateWorld(17), person = world.humans[0]
  assert.equal(person.thought, undefined)
  const brain: AgentBrain = { decide: () => ({ type: 'eatStored' }), learn: previous => ({ ...previous }) }
  const engine = new SimulationEngine(world, brain)
  engine.advance(0.05)
  assert.deepEqual(person.thought, { at: 0, text: 'Je cherche si j’ai de quoi manger. Je n’ai pas pu effectuer ce geste.' })
  assert.deepEqual(person.lastAction, { at: 0, kind: 'contact', action: 'eatStored', state: 'refused' })
  assert.equal(person.basket, undefined)
  assert.equal(person.belief, undefined)
  engine.setSpeed(0)
  engine.advance(10)
  assert.ok(isValidWorld(structuredClone(world)))
  const legacy = structuredClone(world)
  delete legacy.humans[0].lastAction
  assert.ok(isValidWorld(legacy))
  const invalidAction = structuredClone(world)
  invalidAction.humans[0].lastAction!.at = 1e9
  assert.equal(isValidWorld(invalidAction), false)
  const invalid = structuredClone(world)
  invalid.humans[0].thought!.at = 1e9
  assert.equal(isValidWorld(invalid), false)
})

function clearing(): World {
  const width = 17, height = 13, position = { x: 4.5, y: 6.5 }
  return { width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 2, maxGeneration: 1,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', elevation: 0.1, island: 'main' })),
    islands: [{ id: 'main', name: 'Clairière', ...position }], humans: [createFounder('human-1', 'Uma', position, () => 1)],
    animals: [], resources: [], objects: [], weatherControl: 'dry' }
}

test('la marche enregistre la distance parcourue puis le blocage, sans raconter chaque pas', () => {
  const world = clearing(), person = world.humans[0]
  const brain: AgentBrain = { decide: () => ({ type: 'move', direction: { x: 1, y: 0 }, reason: 'explore' }), learn: previous => ({ ...previous }) }
  const engine = new SimulationEngine(world, brain)
  engine.advance(0.05)
  const underway = perceive(world, person).lastAction
  assert.ok(underway?.kind === 'move' && underway.state === 'walking' && underway.distance > 0)
  assert.ok(person.lastAction?.kind === 'move')
  assert.notEqual(underway.position, person.lastAction.position)
  assert.notEqual(underway.direction, person.lastAction.direction)
  world.tiles[6 * world.width + 5].freshwater = 'lake'
  engine.advance(0.9)
  const stopped = person.lastAction
  assert.ok(stopped?.kind === 'move' && stopped.state === 'blocked')
  assert.ok(Math.abs(stopped.distance - 0.5) < 1e-8)
  assert.equal(stopped.position.x, person.x)
  assert.equal(person.logs.filter(line => line.includes('passage s’est bloqué')).length, 1)
  assert.match(person.thought?.text ?? '', /J’ai avancé, puis le passage s’est bloqué/u)
  assert.ok(underway.state === 'walking', 'la perception initiale est détachée du mouvement ultérieur')
})

test('un arrêt vécu change le premier pas du trajet depuis le même endroit, y compris après clonage', () => {
  const world = clearing(), person = world.humans[0]
  person.illuminatedAtAge = person.age
  const target = { x: 8.5, y: person.y }
  const normal = routeTo(perceive(world, person), target)
  assert.ok(normal?.complete && normal.direction.y === 0)
  person.lastAction = { kind: 'move', state: 'blocked', at: 0, distance: 0.25, position: { x: person.x, y: person.y }, direction: { x: 1, y: 0 } }
  const copy = structuredClone(world)
  const alternative = routeTo(perceive(copy, copy.humans[0]), target)
  assert.ok(alternative?.complete && alternative.direction.y !== 0)
  assert.deepEqual(alternative, routeTo(perceive(world, person), target))
})

test('une tentative de manipulation sans effet reste distincte d’un geste empêché', () => {
  const world = clearing(), person = world.humans[0], brain = new LocalLearningBrain()
  const first = depositMaterial(world, 'stone', person)!, second = depositMaterial(world, 'stone', person)!
  const act = (decision: Parameters<typeof applyDecision>[2]) => applyDecision(world, person, decision, brain, () => 0.5)
  act({ type: 'manipulate', action: { gesture: 'take', targetId: first.id } })
  act({ type: 'manipulate', action: { gesture: 'take', targetId: second.id } })
  const action = { gesture: 'join', targetId: first.id, otherId: second.id } as const
  act({ type: 'manipulate', action })
  assert.ok(person.lastAction?.kind === 'manipulate' && person.lastAction.effect?.success === false)
  assert.equal(person.lastAction.effect.energySpent, 1)
  const learned = structuredClone(person.materialKnowledge)
  act({ type: 'manipulate', action: { ...action, otherId: 'absent' } })
  assert.ok(person.lastAction?.kind === 'manipulate' && person.lastAction.effect === undefined)
  assert.deepEqual(person.materialKnowledge, learned)
})

test('les gestes proposés par la perception produisent un résultat valide en sauvegarde', () => {
  const world = generateWorld(17), person = world.humans[0], brain = new LocalLearningBrain()
  person.illuminatedAtAge = person.age
  const stone = depositMaterial(world, 'stone', person)!, branch = depositMaterial(world, 'branch', person)!
  for (const [piece, kind] of [[stone, 'stone'], [branch, 'branch']] as const) {
    const option = perceive(world, person).materialOptions?.find(action => action.gesture === 'take' && action.targetId === piece.id)
    assert.equal(option?.material, kind)
    assert.ok(option)
    applyDecision(world, person, { type: 'manipulate', action: option }, brain, () => 0.5)
    assert.deepEqual(person.lastAction?.kind === 'manipulate' && person.lastAction.action, { gesture: 'take', targetId: piece.id })
    assert.ok(isValidWorld(structuredClone(world)))
  }
  const option = perceive(world, person).materialOptions?.find(action => action.gesture === 'join' && action.targetId === stone.id)
  assert.ok(option && option.otherMaterial === 'branch' && typeof option.revealedChange === 'boolean')
  applyDecision(world, person, { type: 'manipulate', action: option }, brain, () => 0.5)
  assert.deepEqual(person.lastAction?.kind === 'manipulate' && person.lastAction.action,
    { gesture: 'join', targetId: stone.id, otherId: branch.id })
  assert.ok(isValidWorld(structuredClone(world)))
})

test('le moteur constate un repas consommé même si les jauges sont déjà rassasiées', () => {
  const world = clearing(), person = world.humans[0]
  person.hunger = 0
  person.energy = 100
  const berry = { id: 'resource-1', kind: 'berry_safe' as const, x: person.x, y: person.y, regrowthRemaining: 0 }
  world.resources.push(berry)
  const brain: AgentBrain = { decide: () => ({ type: 'interact', targetId: berry.id }), learn: previous => ({ ...previous }) }
  new SimulationEngine(world, brain).advance(0.05)
  assert.ok(berry.regrowthRemaining > 0)
  assert.deepEqual(person.lastAction, { at: 0, kind: 'contact', action: 'interact', targetId: berry.id, state: 'performed',
    consumption: { source: 'berry_safe', deltaHunger: 0, deltaThirst: 0, deltaEnergy: 0, deltaHealth: 0 } })
  const meal = perceive(world, person).lastAction
  assert.ok(meal?.kind === 'contact' && person.lastAction?.kind === 'contact')
  assert.notEqual(meal.consumption, person.lastAction.consumption)
  assert.match(person.thought?.text ?? '', /J’ai mangé\./u)
})

test('la lecture d’une pensée ne révèle pas la toxicité d’une baie inconnue', () => {
  const world = generateWorld(17), human = world.humans[0]
  world.resources.push({ id: 'purple', kind: 'berry_toxic', x: human.x, y: human.y, regrowthRemaining: 0 })
  const view = perceive(world, human)
  const text = describeThought(view, { type: 'interact', targetId: 'purple' })
  assert.match(text, /goûter une baie pourpre/)
  assert.doesNotMatch(text, /danger|toxique/)
  assert.deepEqual(human.knowledge.berry_toxic, { value: 0, confidence: 0 })
})

test('la perception indexée conserve portée, obstacles, ordre des ex æquo et disparitions pendant une décision', () => {
  const world = generateWorld(17), human = world.humans[0]
  const others = Array.from({ length: 92 }, (_, i) => ({
    ...human, id: `test-${i}`, x: human.x + (i % 7) - 3, y: human.y + Math.floor(i / 10) - 3,
  }))
  world.humans.push(...others)
  world.resources.push({id: 'same-position', kind: 'berry_safe', x: human.x, y: human.y, regrowthRemaining: 0})
  const index = new PerceptionIndex(world)
  const compare = () => {
    for (const person of world.humans) assert.deepEqual(perceive(world, person, undefined, index), perceive(world, person))
  }
  compare()
  world.animals.splice(0, 1)
  world.resources.at(-1)!.regrowthRemaining = 20
  world.humans[1].health = 0
  compare()
})
