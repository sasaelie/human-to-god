import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { APPARITION_DURATION_SECONDS, MAX_APPARITIONS, placeApparition, updateApparitions } from '../src/engine/divinePresence'
import { generateWorld } from '../src/engine/mapGenerator'

test('une indication divine choisie reste un lieu, sans révéler de savoir ni forcer une décision', () => {
  const world = generateWorld(42)
  const people = structuredClone(world.humans)
  const result = placeApparition(world, 'angel', { x: 20, y: 20 }, { x: 24, y: 24 })
  assert.equal(result.ok, true)
  assert.deepEqual(world.apparitions?.[0].destination, { x: 24, y: 24 })
  assert.deepEqual(world.humans, people)
  assert.equal(placeApparition(world, 'angel', { x: 20, y: 20 }).ok, false)
  assert.equal(placeApparition(world, 'dread', { x: 20, y: 20 }, { x: 24, y: 24 }).ok, false)
  assert.equal(world.apparitions?.length, 1)
})

test('une apparition expire selon le temps simulé, conserve son identité et ne renaît pas à la reprise', () => {
  const world = generateWorld(42)
  assert.equal(placeApparition(world, 'dread', { x: 20, y: 20 }).apparitionId, 'apparition-1')
  updateApparitions(world)
  assert.equal(world.apparitions?.length, 1)
  world.elapsedSeconds += APPARITION_DURATION_SECONDS
  updateApparitions(world)
  assert.equal(world.apparitions?.length, 0)
  assert.equal(world.journal?.at(-1)?.message, 'Une apparition inquiétante disparaît.')
  assert.equal(placeApparition(world, 'dread', { x: 20, y: 20 }).apparitionId, 'apparition-2')
})

test('la limite et les coordonnées erronées ne modifient pas les présences enregistrées', () => {
  const world = generateWorld(42)
  for (let n = 0; n < MAX_APPARITIONS; n++) assert.equal(placeApparition(world, 'dread', { x: 20 + n, y: 20 }).ok, true)
  const before = structuredClone(world.apparitions)
  assert.equal(placeApparition(world, 'dread', { x: 30, y: 20 }).ok, false)
  assert.equal(placeApparition(world, 'angel', { x: 10, y: 10 }, { x: Infinity, y: 10 }).ok, false)
  assert.deepEqual(world.apparitions, before)
})
