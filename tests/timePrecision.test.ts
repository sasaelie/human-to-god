import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { TICK_SECONDS } from '../src/engine/constants'
import { ageAfter, completedAgeYears, nextWorldTick } from '../src/engine/time'
import { SECONDS_PER_YEAR } from '../src/engine/worldUnits'

test('les pas successifs du calendrier et du corps gardent le même anniversaire après 200 ans', () => {
  const ticks = SECONDS_PER_YEAR / TICK_SECONDS
  let age = 200
  let elapsed = 200 * SECONDS_PER_YEAR
  for (let i = 1; i < ticks; i++) {
    age = ageAfter(age, TICK_SECONDS)
    elapsed = nextWorldTick(elapsed)
  }
  assert.equal(completedAgeYears(age), 200)
  assert.equal(nextWorldTick(elapsed), 201 * SECONDS_PER_YEAR)
  assert.equal(ageAfter(age, TICK_SECONDS), 201)
})

test('un instant réellement situé entre deux pas garde sa fraction à la reprise', () => {
  const start = 10 + 0.25 * TICK_SECONDS
  assert.ok(Math.abs(nextWorldTick(start) - start - TICK_SECONDS) < 1e-12)
  const age = 18 - 1.5 * TICK_SECONDS / SECONDS_PER_YEAR
  assert.equal(completedAgeYears(ageAfter(age, TICK_SECONDS)), 17)
  assert.equal(completedAgeYears(ageAfter(age, 2 * TICK_SECONDS)), 18)
})
