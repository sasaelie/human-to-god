import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { climateAt, seasonAt } from '../src/engine/climate'
import { PHYSIOLOGY, TICK_SECONDS } from '../src/engine/constants'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { completedAgeMonths, completedAgeYears, hasReachedAge, worldAgeYears } from '../src/engine/time'

test('une même personne initialement âgée de 25 ans atteint 30 ans après cinq années à chaque vitesse', () => {
  for (const speed of [1, 3, 10, 50] as const) {
    const engine = new SimulationEngine(generateWorld(42091))
    const id = 'human-2'
    assert.equal(engine.world.humans.find(person => person.id === id)?.age, 25)
    engine.setSpeed(speed)
    assert.equal(engine.advance(250 / speed), 5000)
    const observed = engine.world.humans.find(person => person.id === id)
    assert.ok(observed && Math.abs(observed.age - 30) < 1e-8, `âge à ×${speed}`)
    assert.equal(worldAgeYears(engine.world.elapsedSeconds), 5)
    assert.equal(completedAgeYears(observed.age), 30)
    assert.equal(completedAgeMonths(observed.age), 360)
  }
})

test('âges et saisons franchissent leur borne au même pas malgré les arrondis des sauvegardes', () => {
  let now = 0
  for (let tick = 1; tick <= 1000; tick++) now += TICK_SECONDS
  assert.ok(now < 50)
  for (const boundary of [now, 499999.9999194877]) {
    const expected = boundary < 51 ? 1 : 10000
    assert.equal(worldAgeYears(boundary - TICK_SECONDS), expected - 1)
    assert.equal(climateAt(1, boundary - TICK_SECONDS).season, 'winter')
    assert.equal(worldAgeYears(boundary), expected)
    assert.equal(climateAt(1, boundary).season, 'spring')
    assert.equal(seasonAt(boundary), 'spring')
  }
  assert.equal(worldAgeYears(49.9999), 0)
  assert.equal(completedAgeYears(25.999), 25)
  assert.equal(completedAgeMonths(25.999), 311)
  assert.equal(completedAgeMonths(1 / 12 - 1e-12), 1)
  assert.equal(hasReachedAge(0.499, 0.5), false)
  assert.equal(hasReachedAge(0.5 - 1e-12, 0.5), true)
})

test('la naissance à la fin de l’hiver porte la même date que le premier instant vécu par l’enfant', () => {
  const world = generateWorld(42091)
  world.elapsedSeconds = 49.95
  world.animals = []
  world.humans.length = 2
  const [first, second] = world.humans
  Object.assign(second, { x: first.x, y: first.y })
  first.age = PHYSIOLOGY.adultAge - TICK_SECONDS * PHYSIOLOGY.yearsPerSecond - 1e-12
  first.nextDecisionAt = second.nextDecisionAt = 60
  const engine = new SimulationEngine(world)
  engine.advance(TICK_SECONDS)
  const child = world.humans[2]
  assert.ok(child)
  const entry = world.journal?.find(record => record.newbornId === child.id)
  assert.equal(entry?.at, world.elapsedSeconds)
  assert.equal(worldAgeYears(entry.at), 1)
  assert.equal(seasonAt(entry.at), 'spring')
  assert.equal(child.age, 0)
  assert.equal(completedAgeYears(first.age), 18)
})

test('une morsure fatale précède le temps de vieillissement, et le journal conserve cet ordre', () => {
  const world = generateWorld(42091)
  world.elapsedSeconds = 49.95
  world.humans.length = 2
  const [elder, bitten] = world.humans
  elder.age = PHYSIOLOGY.maxAge - TICK_SECONDS * PHYSIOLOGY.yearsPerSecond - 1e-12
  bitten.health = 0
  bitten.age = 25.999
  updatePhysiology(world, TICK_SECONDS, () => 0.5, undefined, [
    { humanId: bitten.id, predatorId: 'animal-15', damage: 1, fatal: true },
  ])
  const entries = world.journal?.filter(entry => entry.message.includes('succombé'))
  assert.deepEqual(entries?.map(entry => [entry.humanId, entry.at]), [[bitten.id, 49.95], [elder.id, 50]])
  assert.equal(elder.age, 85)
  assert.match(entries![0].message, /morsure.+25 ans/u)
  assert.match(entries![1].message, /vieillesse à 85 ans/u)
})

test('naissance et mort de vieillesse animales datent du terme du pas qui fait progresser leur âge', () => {
  const world = generateWorld(42091)
  world.humans = []
  const initial = world.animals.find(animal => animal.species === 'rabbit')!
  world.animals = ['animal-1', 'animal-2', 'animal-3'].map((id, i) => ({
    ...initial, id, age: i === 2 ? 6 - 0.001 : 1, x: initial.x, y: initial.y, breedingReserve: 1, reproductionCooldown: 0,
  }))
  world.elapsedSeconds = 49.95
  updateWildlife(world, TICK_SECONDS, () => 0.5)
  const death = world.journal?.find(entry => entry.message.includes('mort de vieillesse'))
  const birth = world.journal?.find(entry => entry.newbornId)
  assert.equal(death?.at, 50)
  assert.equal(birth?.at, 50)
  assert.equal(world.animals.find(animal => animal.id === birth.newbornId)?.age, 0)
})

test('le louveteau peut commencer une poursuite adulte après le pas où il atteint deux ans', () => {
  const world = generateWorld(42091)
  const person = world.humans[0]
  world.humans = [person]
  world.animals = [{
    id: 'animal-12', species: 'wolf', kind: 'predator', x: person.x, y: person.y,
    age: 2 - TICK_SECONDS * PHYSIOLOGY.yearsPerSecond, hunger: 100,
  }]
  assert.equal(updateWildlife(world, TICK_SECONDS, () => 0).length, 0)
  assert.ok(hasReachedAge(world.animals[0].age!, 2))
  world.elapsedSeconds += TICK_SECONDS
  const next = updateWildlife(world, TICK_SECONDS, () => 0)
  assert.equal(next[0]?.humanId, person.id)
})
