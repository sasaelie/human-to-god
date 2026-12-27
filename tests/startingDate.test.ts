import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { climateAt, climateOf, seasonAt } from '../src/engine/climate'
import { windDirectionAt } from '../src/engine/wind'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { elapsedAtSeasonalYear, newCalendar, seasonalYearsAt, worldYearsAt } from '../src/engine/time'
import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from '../src/engine/worldUnits'
import { readIslandClock } from '../src/components/worldDate'
import { isValidWorld } from '../src/storage/validateWorld'

test('la date initiale décale le climat, le vent et les cycles du monde sans vieillir les êtres ni tirer un autre terrain', () => {
  const standard = generateWorld(91, 'portrait')
  const later = generateWorld(91, 'portrait', 214)
  assert.deepEqual(newCalendar(), { legacyUntil: 0, version: 2 })
  assert.ok(JSON.stringify({ ...later, calendar: standard.calendar }) === JSON.stringify(standard))
  assert.equal(climateOf(later).season, 'autumn')
  assert.deepEqual(readIslandClock(0, later.calendar), { years: 0, day: 214, hour: 0 })
  const a = new SimulationEngine(standard), b = new SimulationEngine(later)
  a.advance(2)
  b.advance(2)
  assert.equal(standard.humans[0].age, later.humans[0].age)
  assert.equal(worldYearsAt(standard), worldYearsAt(later))
  assert.ok(isValidWorld(JSON.parse(JSON.stringify(later))))
  for (const day of [1, 65, 138, 214, 320, 365]) {
    const calendar = newCalendar(day)
    for (const t of [0, 3.25, 490, 48_000]) {
      const expected = (day - 1) * SECONDS_PER_DAY + t
      assert.deepEqual(climateAt(557, t, calendar), climateAt(557, expected))
      assert.deepEqual(windDirectionAt(557, t, calendar), windDirectionAt(557, expected))
      assert.equal(seasonAt(t, calendar), seasonAt(expected))
      const date = seasonalYearsAt({ calendar, elapsedSeconds: t })
      assert.ok(Math.abs(elapsedAtSeasonalYear({ calendar }, date) - t) < 1e-8)
    }
  }
})

test('après le dernier jour, un an ne s’ajoute à l’âge qu’après 365 jours vécus', () => {
  const calendar = newCalendar(365)
  assert.deepEqual(readIslandClock(SECONDS_PER_DAY, calendar), { day: 1, years: 0, hour: 0 })
  assert.deepEqual(readIslandClock(SECONDS_PER_YEAR, calendar), { day: 365, years: 1, hour: 0 })
  const w = generateWorld(129)
  for (const startDay of [0, -1, 366, 47.8, Infinity]) {
    assert.throws(() => newCalendar(startDay), RangeError)
    w.calendar = { version: 2, legacyUntil: 0, startDay }
    assert.equal(isValidWorld(w), false)
  }
})
