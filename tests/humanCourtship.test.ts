import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Human, World } from '../src/types/simulation'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { caveAt, caveOccupancy, refreshCaveResidents, shelteredCave } from '../src/engine/caves'
import { PHYSIOLOGY, TICK_SECONDS } from '../src/engine/constants'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'
import { isValidWorld } from '../src/storage/validateWorld'
import { requestMeeting } from './courtshipFixture'
import { newCalendar } from '../src/engine/time'
import { readyToMeet } from '../src/engine/humanCourtship'

const brain = new NeuralLearningBrain()
const draw = () => 0.99

function clearing(gap = 0): World {
  const home = { x: 4.5, y: 5.5 }
  const first = createFounder('human-1', 'Ayo', home, () => 0.5)
  const second = createFounder('human-2', 'Uma', { ...home, x: home.x + gap }, () => 0.5)
  return { width: 18, height: 12, seed: 1, elapsedSeconds: 0, randomState: 1,
    tiles: Array.from({ length: 216 }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 })),
    islands: [{ id: 'main', name: 'Clairière', ...home }],
    humans: [first, second], animals: [], resources: [], nextHumanId: 3, maxGeneration: 1 }
}

function tick(world: World): void {
  updatePhysiology(world, TICK_SECONDS, draw)
  world.elapsedSeconds += TICK_SECONDS
  resolveHumanBirths(world, draw)
}

test('la proximité et une seule invitation ne suffisent pas, et un adulte peut changer de décision', () => {
  const world = clearing(), [first, second] = world.humans
  tick(world)
  assert.equal(world.humans.length, 2)
  applyDecision(world, first, { type: 'court', targetId: second.id }, brain, draw)
  tick(world)
  assert.equal(world.humans.length, 2)
  applyDecision(world, second, { type: 'court', targetId: first.id }, brain, draw)
  applyDecision(world, first, { type: 'sleep' }, brain, draw)
  tick(world)
  assert.equal(world.humans.length, 2)
  assert.equal(first.courtship, undefined)
})

test('deux gestes récents gardent leur priorité sur un essai aléatoire, jamais sur une urgence ou un retrait', () => {
  const world = clearing(8), [a, b] = world.humans
  requestMeeting(world, a, b)
  const view = perceive(world, a)
  assert.equal(view.courtship?.reciprocal, true)
  assert.deepEqual(brain.decide(view, () => 0), { type: 'court', targetId: b.id })
  a.thermalLoad = -19
  assert.notEqual(brain.decide(perceive(world, a), () => 0).type, 'court')
  a.thermalLoad = 0
  applyDecision(world, b, { type: 'idle' }, brain, draw)
  assert.equal(perceive(world, a).courtship?.reciprocal, undefined)
  assert.notEqual(brain.decide(perceive(world, a), () => 0).type, 'court')
})

test('un adulte ordinaire laisse aussi du temps après une invitation sans réponse', () => {
  const world = clearing(1), [a, b] = world.humans
  for (let second = 0; second <= 3; second++) {
    world.elapsedSeconds = second
    applyDecision(world, a, { type: 'court', targetId: b.id }, brain, draw)
  }
  assert.ok((a.courtshipAttempt?.retryAt ?? 0) > world.elapsedSeconds)
  assert.equal(perceive(world, a).courtship, undefined)
  applyDecision(world, b, { type: 'court', targetId: a.id }, brain, draw)
  assert.equal(perceive(world, a).courtship?.invited, true)
  assert.equal(perceive(world, a).courtship?.reciprocal, undefined)
  tick(world)
  assert.equal(world.humans.length, 2)
})

test('à distance identique le temps disponible dépend du climat et le déplacement prend du temps', () => {
  function observe(day: number) {
    const world = clearing(11), [a, b] = world.humans
    world.calendar = newCalendar(day)
    let lastReady = 0
    for (let i = 0; i < 140 && world.humans.length === 2; i++) {
      if (!readyToMeet(world, a) || !readyToMeet(world, b)) break
      lastReady = world.elapsedSeconds
      if (i % 20 === 0) for (const adult of [a, b]) {
        const d = brain.decide(perceive(world, adult), i === 0 ? draw : () => 0)
        applyDecision(world, adult, d, brain, draw)
      }
      tick(world)
    }
    return { lastReady, people: world.humans.length, remaining: Math.abs(a.x - b.x) }
  }
  const cold = observe(1), mild = observe(214)
  assert.ok(cold.lastReady < mild.lastReady && cold.remaining > PHYSIOLOGY.reproductionRadius)
  assert.equal(cold.people, 2)
  assert.equal(mild.people, 3)
})

test('deux adultes novices choisissent de se rencontrer, avancent réellement et deviennent parents au contact', () => {
  const world = clearing(6), [first, second] = world.humans
  for (let i = 0; i < 80 && world.humans.length === 2; i++) {
    if (i % 20 === 0) for (const adult of [first, second]) {
      const decision = brain.decide(perceive(world, adult), draw)
      assert.equal(decision.type, 'court')
      applyDecision(world, adult, decision, brain, draw)
    }
    if (i === 0) {
      resolveHumanBirths(world, draw)
      assert.equal(world.humans.length, 2)
    }
    tick(world)
  }
  const child = world.humans[2]
  assert.ok(child)
  assert.ok(first.x > 4.5 && second.x < 10.5 && Math.abs(first.x - second.x) <= PHYSIOLOGY.reproductionRadius)
  assert.deepEqual(child.parentIds, [first.id, second.id])
  assert.equal(child.age, 0)
  assert.equal(child.courtship, undefined)
  assert.equal(first.reproductionCooldown, PHYSIOLOGY.reproductionCooldown)
  assert.equal(second.reproductionCooldown, first.reproductionCooldown)
  assert.equal(perceive(world, child).courtship, undefined)
})

test('une nouvelle urgence, une blessure, la peur ou un obstacle peuvent interrompre une rencontre', () => {
  for (const change of ['thirst', 'hunger', 'injury', 'fright', 'warning', 'wolf', 'lake', 'ridge'] as const) {
    const world = clearing(1.9), [first, second] = world.humans
    requestMeeting(world, first, second)
    assert.ok(first.courtship && second.courtship)
    if (change === 'thirst') first.thirst = 95
    if (change === 'hunger') first.hunger = 85
    if (change === 'injury') first.health -= 1
    if (change === 'fright') first.apparitionMemory = { fright: { at: 0, x: first.x, y: first.y, sourceId: 'dread-1', strength: 1 } }
    if (change === 'warning') first.cooperation = { warning: { predatorId: 'animal-1', fromId: second.id,
      x: second.x, y: second.y, at: world.elapsedSeconds, strength: 0.8 } }
    if (change === 'wolf') {
      first.knowledge.predator = { value: -1, confidence: 1 }
      world.animals.push({ id: 'animal-1', kind: 'predator', species: 'wolf', x: second.x + 1, y: second.y })
    }
    const between = Math.floor(first.y) * world.width + Math.floor(first.x) + 1
    if (change === 'lake') world.tiles[between].freshwater = 'lake'
    if (change === 'ridge') world.tiles[between].elevation = 1
    resolveHumanBirths(world, draw)
    assert.equal(world.humans.length, 2, change)
    tick(world)
    assert.equal(first.courtship, undefined, change)
  }
})

test('les liens parent-enfant et de fratrie ainsi que l’âge et la maladie excluent la naissance', () => {
  const changes: ((a: Human, b: Human) => void)[] = [
    (a, b) => { a.parentIds = [b.id, 'human-40'] },
    (a, b) => { b.parentIds = [a.id, 'human-40'] },
    (a, b) => { a.parentIds = ['human-41', 'human-40']; b.parentIds = ['human-41', 'human-42'] },
    a => { a.age = 10 },
    a => { a.health = 60 },
    a => { a.slowRemaining = 3 },
  ]
  for (const change of changes) {
    const world = clearing(), [a, b] = world.humans
    change(a, b)
    assert.equal(perceive(world, a).courtship, undefined)
    requestMeeting(world, a, b)
    tick(world)
    assert.equal(world.humans.length, 2)
  }
})

test('un emplacement libre dans la grotte abrite le bébé et une grotte pleine diffère la naissance', () => {
  for (const count of [19, 20]) {
    const world = clearing(), [first, second] = world.humans
    const cell = Math.floor(first.y) * world.width + Math.floor(first.x)
    world.tiles[cell] = { biome: 'rock', island: 'main', elevation: 0.7 }
    for (let i = 2; i < count; i++) world.humans.push(createFounder(`human-${i + 1}`, 'Voisin', { x: first.x, y: first.y }, draw))
    world.nextHumanId = count + 1
    refreshCaveResidents(world)
    const cave = caveAt(world, first.x, first.y)
    assert.ok(cave)
    requestMeeting(world, first, second)
    tick(world)
    assert.equal(world.humans.length, 20)
    assert.equal(caveOccupancy(world, cave), 20)
    if (count === 19) assert.equal(shelteredCave(world, world.humans[19])?.id, cave.id)
    else assert.equal(world.humans.some(h => h.parentIds), false)
  }
})

test('une rencontre en cours se recharge, une ancienne sauvegarde sans geste reste neutre', () => {
  const world = generateWorld(42091)
  world.humans.length = 2
  world.animals = []
  const [first, second] = world.humans
  Object.assign(second, { x: first.x, y: first.y })
  assert.ok(isValidWorld(world))
  resolveHumanBirths(world, draw)
  assert.equal(world.humans.length, 2)
  requestMeeting(world, first, second)
  const saved = structuredClone(world)
  assert.ok(isValidWorld(saved))
  resolveHumanBirths(saved, draw)
  assert.deepEqual(saved.humans[2].parentIds, [first.id, second.id])
  first.courtship = { targetId: first.id, at: 0, healthAtChoice: 100 }
  assert.equal(isValidWorld(world), false)
})

test('un loup inconnu ne révèle pas son danger et un risque appris exige une menace accessible', () => {
  const world = clearing(), [first, second] = world.humans
  world.animals.push({ id: 'animal-1', kind: 'predator', species: 'wolf', x: first.x + 4, y: first.y })
  assert.equal(perceive(world, first).courtship?.targetId, second.id)
  first.knowledge.predator = { value: -1, confidence: 1 }
  assert.equal(perceive(world, first).courtship, undefined)
  const between = Math.floor(first.y) * world.width + Math.floor(first.x) + 2
  world.tiles[between] = { biome: 'deep_water', island: null, elevation: -0.5 }
  const behindWater = perceive(world, first)
  assert.equal(behindWater.courtship?.targetId, second.id)
  assert.equal(brain.decide(behindWater, draw).type, 'court')
  requestMeeting(world, first, second)
  resolveHumanBirths(world, draw)
  assert.equal(world.humans.length, 3)
})
