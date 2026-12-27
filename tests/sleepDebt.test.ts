import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deleteDB } from 'idb'
import type { World } from '../src/types/simulation'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { TICK_SECONDS } from '../src/engine/constants'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import { perceive } from '../src/engine/systems/interactionSystem'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'
import { isValidWorld } from '../src/storage/validateWorld'
import { WorldStorage } from '../src/storage/worldStorage'
import { requestMeeting } from './courtshipFixture'

const temperate = { season: 'spring', weather: 'clear', temperature: 18 } as const
const noDraw = (): never => assert.fail('La dette de sommeil ne consomme aucun tirage.')
const near = (debt: number | undefined, expected: number) =>
  assert.ok(debt !== undefined && Math.abs(debt - expected) < 1e-8, `${debt} ≠ ${expected}`)

function clearing(): World {
  const place = { x: 2.5, y: 2.5 }
  const human = createFounder('human-1', 'Ayo', place, () => 0.5)
  return { width: 5, height: 5, seed: 1, elapsedSeconds: 0, randomState: 1,
    tiles: Array.from({ length: 25 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Clairière', ...place }],
    humans: [human], animals: [], resources: [], nextHumanId: 2, maxGeneration: 1 }
}

test('un trajet suivi d’une attente compte une seule fois, même fractionné et à jeun', () => {
  const whole = clearing(), steps = clearing()
  const duration = SECONDS_PER_DAY / 4
  const person = whole.humans[0], hungry = steps.humans[0]
  person.activity = 'acting'
  updatePhysiology(whole, duration, noDraw, temperate, [], { walkingSeconds: new Map([[person, duration / 3]]) })
  hungry.hunger = 100
  hungry.activity = 'idle'
  for (let i = 0; i < duration / TICK_SECONDS; i++) updatePhysiology(steps, TICK_SECONDS, noDraw, temperate)
  near(person.sleepDebt, 25)
  near(hungry.sleepDebt, 25)
  assert.notEqual(person.energy, hungry.energy)
})

test('veille et sommeil réel bornent la dette même si l’énergie est déjà pleine', () => {
  const world = clearing(), person = world.humans[0]
  updatePhysiology(world, SECONDS_PER_DAY * 1.1, noDraw, temperate)
  assert.equal(person.sleepDebt, 100)
  person.activity = 'sleeping'
  person.energy = 100
  updatePhysiology(world, SECONDS_PER_DAY / 4, noDraw, temperate)
  near(person.sleepDebt, 50)
  updatePhysiology(world, SECONDS_PER_DAY / 2, noDraw, temperate)
  assert.equal(person.sleepDebt, 0)
  person.activity = 'idle'
  updatePhysiology(world, SECONDS_PER_DAY / 100, noDraw, temperate)
  near(person.sleepDebt, 1)
})

test('le nouveau-né ne reçoit la dette de sommeil d’aucun des deux parents', () => {
  const world = clearing(), first = world.humans[0]
  const second = createFounder('human-2', 'Uma', first, () => 0.5)
  first.sex = 'male'
  second.sex = 'female'
  first.sleepDebt = 40
  second.sleepDebt = 25
  world.humans.push(second)
  world.nextHumanId++
  requestMeeting(world, first, second)
  resolveHumanBirths(world, () => 0.5)
  const child = world.humans[2]
  assert.equal(child.sleepDebt, 0)
  assert.equal(perceive(world, child).sleepDebt, 0)
})

test('une ancienne partie part sans dette, les deux signaux sont perçus puis conservés à la reprise', async t => {
  const world = generateWorld(2403), person = world.humans[0]
  delete person.sleepDebt
  delete person.smokeLoad
  assert.ok(isValidWorld(world))
  const initial = perceive(world, person)
  assert.equal(initial.sleepDebt, 0)
  assert.equal(initial.smokeLoad, 0)
  for (const invalid of [-0.01, 100.01, Infinity, NaN]) {
    person.sleepDebt = invalid
    assert.equal(isValidWorld(world), false)
  }
  person.sleepDebt = 62.75
  person.smokeLoad = 0.35
  const name = 'sleep-debt-' + t.name, db = new WorldStorage(name)
  t.after(async () => { await db.close(); await deleteDB(name) })
  await db.load()
  await db.save({ world, clock: { speed: 0, remainder: 0 } })
  const saved = await db.load()
  assert.ok(saved)
  const resumed = new SimulationEngine(saved.world, undefined, saved.clock)
  assert.equal(resumed.advance(500), 0)
  const body = resumed.world.humans[0], view = perceive(resumed.world, body)
  assert.equal(view.sleepDebt, 62.75)
  assert.equal(view.smokeLoad, 0.35)
  assert.equal(initial.sleepDebt, 0)
  assert.equal(initial.smokeLoad, 0)
})
