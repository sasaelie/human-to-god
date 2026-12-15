import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Animal, World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { applyDecision } from '../src/engine/systems/interactionSystem'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { TICK_SECONDS } from '../src/engine/constants'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { availableForage } from '../src/engine/forage'
import { depositMaterial } from '../src/engine/materials'
import { ActorMotion } from '../src/renderer/actorMotion'
import { humanSprite, humanSpriteKey, humanUnit } from '../src/renderer/humanIllustration'
import { pickIllustration } from '../src/renderer/entityIllustration'

const random = () => .5
const person = (id = 1) => createFounder('human-' + id, 'Asha', { x: 8.5, y: 6.5 }, random)
function meadow(): World {
  return { width: 18, height: 12, seed: 1, elapsedSeconds: 0, randomState: 42, nextHumanId: 2, maxGeneration: 1,
    tiles: Array.from({ length: 216 }, () => ({ biome: 'grass', island: 'main', elevation: .3 })),
    objects: [], humans: [], animals: [], resources: [], islands: [{ id: 'main', name: 'Prairie', x: 8.5, y: 6.5 }] }
}

test('la marche suit la distance réellement parcourue, le demi-tour, puis le blocage', () => {
  const renderer = new ActorMotion(), human = person()
  const motion = () => renderer.human(human, false)
  const step = { kind: 'move', direction: { x: -1, y: 0 }, position: { x: human.x, y: human.y },
    state: 'walking', distance: 0, at: 0 } as const
  renderer.advance(.25, 1, false, 12)
  human.lastAction = step
  assert.equal(motion().pose, 'stand')
  human.lastAction = { ...step, distance: .25 }
  assert.equal(motion().pose, 'walk')
  assert.ok(motion().left)
  human.lastAction = { ...step, distance: .55, direction: { x: 1, y: 0 } }
  assert.equal(motion().pose, 'run')
  assert.equal(motion().left, false)
  human.lastAction.state = 'blocked'
  assert.equal(motion().pose, 'stand')
  assert.equal(renderer.human(human, true).pose, 'seated')
})

test('le rendu suit la consommation et le résultat de la prise, sans transformer un refus en geste réussi', () => {
  const world = meadow(), human = person(), renderer = new ActorMotion(), brain = new LocalLearningBrain()
  world.humans.push(human)
  const pose = () => renderer.human(human, false).pose
  const berry = { id: 'resource-1', x: human.x, y: human.y, kind: 'berry_safe', regrowthRemaining: 0 } as const
  world.resources.push(berry)
  applyDecision(world, human, { type: 'interact', targetId: berry.id }, brain, random)
  assert.equal(pose(), 'eat')
  applyDecision(world, human, { type: 'interact', targetId: berry.id }, brain, random)
  assert.equal(pose(), 'stand')
  const piece = depositMaterial(world, 'clay', human, .12)
  assert.ok(piece)
  const take = { type: 'manipulate', action: { gesture: 'take', targetId: piece.id } } as const
  applyDecision(world, human, take, brain, random)
  assert.equal(pose(), 'reach')
  applyDecision(world, human, take, brain, random)
  assert.equal(pose(), 'stand')
  human.lastAction = { kind: 'contact', action: 'interact', state: 'performed', at: 0,
    consumption: { source: 'fresh_water', deltaEnergy: 0, deltaHealth: 0, deltaHunger: 0, deltaThirst: -30 } }
  assert.equal(pose(), 'drink')
  human.lastAction = { kind: 'work', action: 'buildHut', state: 'performed', effect: 'frameAdded', at: 0 }
  assert.equal(pose(), 'work')
  renderer.advance(2, 1, false, 10)
  assert.equal(pose(), 'stand')
})

test('la pause, la réduction des mouvements et la vue générale figent les cycles sans modifier la partie', () => {
  const human = person(), renderer = new ActorMotion()
  human.lastAction = { kind: 'move', state: 'walking', at: 0, distance: .14,
    direction: { x: 1, y: 0 }, position: { x: human.x, y: human.y } }
  const before = structuredClone(human)
  const draw = (t: number, speed = 1, reduced = false, scale = 12) => {
    renderer.advance(t, speed, reduced, scale)
    return humanSpriteKey(humanSprite(human, false, renderer.human(human, false)))
  }
  assert.notEqual(draw(.1), draw(.31))
  assert.equal(draw(.31), draw(.31, 0))
  assert.equal(draw(.36, 1, true), draw(.46, 1, true))
  assert.equal(draw(.51, 10), draw(.61, 50))
  assert.equal(draw(.75, 1, false, 2), draw(.95, 1, false, 2))
  assert.deepEqual(human, before)
})

test('la silhouette couchée reste sélectionnable en largeur et libère la place au-dessus', () => {
  const world = meadow(), human = person()
  world.humans.push(human)
  const unit = humanUnit(human, 24)
  const hit = (x: number, y: number) => pickIllustration(world, { x: human.x + unit * x, y: human.y + unit * y }, 24).humanId
  assert.equal(hit(0, -18), human.id)
  human.activity = 'sleeping'
  assert.equal(hit(0, -18), undefined)
  assert.equal(hit(-9, -4), human.id)
  assert.equal(hit(9, -1), human.id)
  const hair = new Set([1, 2, 3, 4].map(n => humanSprite(person(n)).hairstyle))
  assert.ok(hair.size >= 3)
})

test('un herbivore broute seulement après prélèvement, fuit devant un humain puis cesse de courir à l’arrêt', () => {
  const world = meadow(), renderer = new ActorMotion()
  const animal: Animal = { kind: 'prey', species: 'deer', id: 'animal-1', x: 6.5, y: 6.5, hunger: 20,
    thirst: 0, energy: 90, motion: { heading: 0, wanderRemaining: 3, biteCooldown: 0 } }
  world.animals.push(animal)
  function tick() {
    updateWildlife(world, TICK_SECONDS, random)
    world.elapsedSeconds += TICK_SECONDS
    renderer.advance(world.elapsedSeconds, 1, false, 18)
    return renderer.animal(animal)
  }
  const before = availableForage(world, animal)
  assert.equal(tick().pose, 'feed')
  assert.ok(availableForage(world, animal) < before)
  world.humans.push(person())
  const flight = tick()
  assert.equal(flight.pose, 'run')
  assert.equal(flight.left, true)
  renderer.advance(world.elapsedSeconds + TICK_SECONDS, 1, false, 18)
  assert.equal(renderer.animal(animal).pose, 'stand')
  animal.bodyActivity = 'drinking'
  assert.equal(renderer.animal(animal).pose, 'drink')
  animal.bodyActivity = 'resting'
  assert.equal(renderer.animal(animal).pose, 'rest')
  assert.equal(renderer.animal(structuredClone(animal)).pose, 'rest')
})

test('un loup en poursuite baisse la tête, un simple signal ou une proie disparue ne suffisent pas', () => {
  const world = meadow(), renderer = new ActorMotion()
  const wolf: Animal = { kind: 'predator', species: 'wolf', id: 'animal-1', x: 5.5, y: 6.5,
    hunger: 70, thirst: 0, energy: 90, motion: { heading: 0, wanderRemaining: 3, biteCooldown: 0 } }
  world.animals.push(wolf, { kind: 'prey', species: 'deer', id: 'animal-2', x: 9.5, y: 6.5 })
  function step() {
    updateWildlife(world, TICK_SECONDS, random)
    world.elapsedSeconds += TICK_SECONDS
    renderer.advance(world.elapsedSeconds, 1, false, 16)
    return renderer.animal(wolf).pose
  }
  assert.equal(step(), 'chase')
  world.animals.pop()
  wolf.signal = { kind: 'hunt', fromId: 'animal-3', until: 5, x: 11.5, y: 5.5 }
  assert.notEqual(step(), 'chase')
  delete wolf.signal
  assert.notEqual(step(), 'chase')
})
