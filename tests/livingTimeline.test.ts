import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { inspectAnimalBreeding } from '../src/engine/animalSociety'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { PHYSIOLOGY, WILDLIFE } from '../src/engine/constants'
import { isFlooded } from '../src/engine/disasterTerrain'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import type { Animal, World } from '../src/types/simulation'

function prairie(): World {
  const width = 50, height = 12
  return {
    width, height, tiles: Array.from({ length: width * height }, () => ({ island: 'main', biome: 'grass', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Prairie', x: 5.5, y: 4.5 }], seed: 1, elapsedSeconds: 0, randomState: 99,
    nextHumanId: 1, maxGeneration: 1, humans: [], animals: [], resources: [], objects: [], weatherControl: 'dry',
  }
}

function pursuit(moving: boolean, crowd: boolean, needs: { starveAt?: number; weakWolf?: number; speed?: 1 | 50 } = {}) {
  const world = prairie()
  const human = createFounder('human-1', 'Ayla', { x: 6.25, y: 4.5 }, () => 0.5)
  human.dna.speed = 1
  human.dna.strength = 0.1
  if (needs.starveAt !== undefined) {
    human.hunger = 100
    human.health = needs.starveAt * PHYSIOLOGY.starvationDamagePerSecond
  }
  world.humans.push(human)
  if (crowd) {
    for (let i = 0; i < 91; i++) {
      const place = { x: 30.5 + i % 11, y: 0.5 + Math.floor(i / 11) }
      world.humans.push(createFounder(`human-${i + 2}`, `Témoin ${i + 2}`, place, () => 0.5))
    }
  }
  world.nextHumanId = world.humans.length + 1
  for (let i = 0; i < (crowd ? 2 : 1); i++) {
    world.animals.push({ kind: 'predator', species: 'wolf', id: `animal-${i + 1}`, x: 5, y: 4.5 + i * 0.01,
      age: 3, hunger: needs.weakWolf === undefined ? 80 : 100, thirst: 0, energy: 100, health: needs.weakWolf ?? 100,
      motion: { heading: 0, wanderRemaining: 2, biteCooldown: 0 } })
  }
  const brain: AgentBrain = {
    decide: view => moving && view.id === human.id ? { type: 'move', direction: { x: 1, y: 0 }, reason: 'explore' } : { type: 'idle' },
    learn: prior => prior,
  }
  const engine = new SimulationEngine(world, brain)
  const speed = needs.speed ?? 1
  engine.setSpeed(speed)
  engine.advance(0.05 / speed)
  return { world, human }
}

test('la poursuite compare les positions des deux corps au même instant du déplacement', () => {
  for (const crowd of [false, true]) {
    const running = pursuit(true, crowd)
    assert.ok(running.world.animals.every(wolf => Math.hypot(wolf.x - running.human.x, wolf.y - running.human.y) > WILDLIFE.contactRange))
    assert.equal(running.human.health, 100)
    const still = pursuit(false, crowd)
    assert.ok(still.world.animals.every(wolf => Math.hypot(wolf.x - still.human.x, wolf.y - still.human.y) <= WILDLIFE.contactRange))
    assert.ok(still.human.health < 100)
  }
})

test('deux morsures portent des doses distinctes dans le corps et dans les deux journaux', () => {
  const { world, human } = pursuit(false, true)
  assert.equal(human.health, 50)
  const bites = human.logs.filter(text => text.includes('morsure')).map(text => Number(/perdu (\d+)/u.exec(text)?.[1]))
  assert.deepEqual(bites, [25, 25])
  assert.equal(world.journal?.filter(entry => entry.humanId === human.id && entry.message.includes('morsure')).length, 2)
})

test('un loup ne mord plus une cible déjà morte au moment où il entre en contact', () => {
  for (const speed of [1, 50] as const) {
    const early = pursuit(false, false, { starveAt: 0.02, speed })
    const later = pursuit(false, false, { starveAt: 0.04, speed })
    const death = early.world.familyArchive?.find(person => person.id === early.human.id)?.death
    assert.equal(death?.cause, 'de faim')
    assert.ok(death && Math.abs(death.at - 0.02) < 1e-8)
    assert.equal(early.human.logs.some(text => text.includes('morsure')), false)
    assert.equal(early.world.remains?.length, 1)
    assert.match(later.world.familyArchive?.find(person => person.id === later.human.id)?.death?.cause ?? '', /morsure/u)
    assert.equal(later.human.logs.some(text => text.includes('morsure')), true)
    assert.equal(later.world.remains?.length, 1)
  }
})

test('un loup qui meurt avant le contact ne mord pas, un contact antérieur reste une morsure', () => {
  for (const speed of [1, 50] as const) {
    const early = pursuit(false, false, { weakWolf: 0.006, speed })
    const later = pursuit(false, false, { weakWolf: 0.012, speed })
    assert.equal(early.human.health, 100)
    assert.equal(later.human.health, 75)
    assert.equal(early.world.animals.length, 0)
    assert.equal(later.world.animals.length, 0)
    assert.equal(early.world.remains?.length, 1)
    assert.equal(later.world.remains?.length, 1)
    assert.match(early.world.familyArchive?.find(animal => animal.id === 'animal-1')?.death?.cause ?? '', /faim/u)
  }
})

test('une flamme au contact et la faim concourent au décès de la même proie', () => {
  function run(lit: boolean) {
    const world = prairie()
    world.animals.push({ id: 'animal-1', kind: 'prey', species: 'deer', x: 5.5, y: 4.5, age: 2, health: 0.01, hunger: 100, thirst: 0 })
    if (lit) world.fires = [{ cell: 4 * world.width + 5, intensity: 1, fuel: 1, hearth: true }]
    new SimulationEngine(world).advance(0.05)
    assert.equal(world.animals.length, 0)
    assert.equal(world.remains?.length, 1)
    const death = world.familyArchive?.[0].death
    assert.ok(death)
    return death
  }
  const hunger = run(false), burning = run(true)
  assert.match(hunger.cause, /faim/u)
  assert.match(burning.cause, /brûlures/u)
  assert.ok(burning.at < 0.001 && hunger.at > 0.03)
})

function rabbits(world: World, resting = false): [Animal, Animal] {
  const adult = (n: number): Animal => ({ id: `animal-${n}`, kind: 'prey', species: 'rabbit', age: 2,
    x: 5.5 + 0.03 * n, y: 4.5, health: 90, hunger: 20, thirst: 0, energy: 35,
    ...(resting && { bodyActivity: 'resting' }) })
  const adults: [Animal, Animal] = [adult(1), adult(2)]
  world.animals.push(...adults)
  return adults
}

test('fiche et naissance tiennent compte du repos déjà engagé et de la submersion active', () => {
  for (const kind of ['dry', 'rest', 'wave'] as const) {
    const world = prairie(), [adult] = rabbits(world, kind === 'rest')
    const cell = 4 * world.width + 5
    if (kind === 'wave') {
      world.elapsedSeconds = 0.95
      world.tsunamis = [{ x: 2.5, y: 4.5, charge: 0.8, startedAt: 0.1, step: 3, front: [cell], visited: [cell - 3, cell - 2, cell - 1, cell] }]
      assert.equal(isFlooded(world, cell), true)
    }
    const detail = inspectAnimalBreeding(world, adult)
    if (kind === 'dry') {
      assert.ok(detail.partner)
      assert.deepEqual(detail.reasons, [])
    } else assert.match(detail.reasons.join(' '), kind === 'rest' ? /repos/u : /eau|submerg/u)
    new SimulationEngine(world).advance(0.05)
    assert.equal(world.animals.some(animal => animal.parentIds), kind === 'dry')
  }
})

test('la foudre de zone laisse une trace des dégâts réellement subis par chaque victime', () => {
  const world = prairie(), spot = { x: 5.5, y: 4.5 }
  const human = createFounder('human-1', 'Ayla', spot, () => 0.5)
  const animal: Animal = { ...spot, id: 'animal-1', kind: 'prey', species: 'rabbit', age: 2, health: 100 }
  world.humans.push(human)
  world.animals.push(animal)
  world.nextHumanId = 2
  const engine = new SimulationEngine(world)
  engine.setSpeed(0)
  assert.ok(engine.usePower({ power: 'smite', point: spot, charge: 0.5, terrainOnly: true, radius: 0 }).ok)
  assert.equal(human.health, animal.health)
  assert.match(human.logs.join(' '), /foudre/u)
  assert.match(animal.logs?.join(' ') ?? '', /foudre/u)
})
