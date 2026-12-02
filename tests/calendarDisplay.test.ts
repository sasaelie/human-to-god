import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { formatIslandDate, readIslandClock } from '../src/components/worldDate'

test('l’horloge du HUD avance dès le premier jour et change de jour et d’année à minuit', () => {
  const calendar = { version: 2, legacyUntil: 0 } as const
  assert.deepEqual(readIslandClock(0, calendar), { years: 0, day: 1, hour: 0 })
  assert.deepEqual(readIslandClock(5, calendar), { years: 0, day: 1, hour: 1 })
  assert.deepEqual(readIslandClock(119.95, calendar), { years: 0, day: 1, hour: 23 })
  assert.deepEqual(readIslandClock(120, calendar), { years: 0, day: 2, hour: 0 })
  assert.deepEqual(readIslandClock(43800, calendar), { years: 1, day: 1, hour: 0 })
  assert.match(formatIslandDate(125, calendar), /avant le présent · Jour 2 · 1 h$/u)
})

test('la date affichée pour une ancienne observation conserve son année après migration', () => {
  const calendar = { version: 2, legacyUntil: 100 } as const
  assert.deepEqual(readIslandClock(50, calendar), { years: 1, day: 1, hour: 0 })
  assert.deepEqual(readIslandClock(100, calendar), { years: 2, day: 1, hour: 0 })
  assert.deepEqual(readIslandClock(220, calendar), { years: 2, day: 2, hour: 0 })
  assert.notEqual(formatIslandDate(50, calendar), formatIslandDate(50, { version: 2, legacyUntil: 0 }))
})
