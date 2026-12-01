import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { PHYSIOLOGY } from '../src/engine/constants'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { WorldTimeline } from '../src/engine/worldTimeline'
import { formatWorldYear, SIMULATED_SECONDS_PER_YEAR, worldAgeYears, YEARS_BEFORE_PRESENT_AT_START } from '../src/engine/time'
import type { WorldEvent } from '../src/types/simulation'

const start = Date.UTC(2026, 10, 30, 21)

test('le rattrapage borné reproduit les ticks, le hasard et les événements à chaque vitesse', () => {
  for (const speed of [1, 3, 10, 50] as const) {
    const direct = new SimulationEngine(generateWorld(42091))
    const elder = direct.world.humans[0]
    elder.age = PHYSIOLOGY.maxAge
    direct.advance(0.017)
    direct.setSpeed(speed)
    const replay = new SimulationEngine(structuredClone(direct.world), undefined, direct.clock)
    const timeline = new WorldTimeline(replay, start)
    const directEvents: WorldEvent[] = [], replayEvents: WorldEvent[] = []
    direct.subscribeEvents(event => directEvents.push(event))
    replay.subscribeEvents(event => replayEvents.push(event))

    const target = start + (speed === 50 ? 1013 : 9413)
    const expectedTicks = direct.advance((target - start) / 1000)
    let totalTicks = 0
    while (timeline.simulatedThrough < target) {
      const previous = timeline.simulatedThrough
      const slice = timeline.advanceToward(target, 100_000)
      assert.ok(slice.ticks <= 40)
      assert.ok(slice.consumedWallMs > 0 && Number.isInteger(slice.consumedWallMs))
      assert.equal(timeline.simulatedThrough, previous + slice.consumedWallMs)
      assert.equal(slice.remainingWallMs, target - timeline.simulatedThrough)
      totalTicks += slice.ticks
    }
    assert.equal(totalTicks, expectedTicks)
    assert.equal(replay.speed, speed)
    // The two floating-point accumulations can differ below a picosecond.
    assert.ok(Math.abs(replay.clock.remainder - direct.clock.remainder) < 1e-12)
    assert.deepEqual(replay.world, direct.world)
    if (speed === 1) {
      const remains = replay.world.remains?.find(body => body.sourceId === elder.id)
      assert.ok(remains && remains.decay > 0, 'la dépouille vieillit aussi pendant le rattrapage')
    }
    assert.deepEqual(replayEvents, directEvents)
  }
})

test('le calendrier compte les années écoulées depuis 2 500 000 ans avant le présent, puis franchit le présent', () => {
  const year = SIMULATED_SECONDS_PER_YEAR
  assert.equal(worldAgeYears(0), 0)
  assert.equal(worldAgeYears(year - 0.05), 0)
  assert.equal(worldAgeYears(year - 1e-11), 1)
  assert.equal(formatWorldYear(0).replace(/\s/gu, ' '), '2 500 000 ans avant le présent')
  const origin = YEARS_BEFORE_PRESENT_AT_START * year
  assert.equal(formatWorldYear(worldAgeYears(origin - 0.05)), '1 an avant le présent')
  assert.equal(formatWorldYear(worldAgeYears(origin)), 'Présent')
  assert.equal(formatWorldYear(worldAgeYears(origin + year)), '1 an après le présent')
  assert.equal(formatWorldYear(worldAgeYears(origin + year), true), '+1 an')
})

test('une pause consomme même une longue absence sans toucher au reliquat du moteur', () => {
  const engine = new SimulationEngine(generateWorld(12))
  engine.advance(0.017)
  engine.setSpeed(0)
  const timeline = new WorldTimeline(engine, start)
  const snapshot = structuredClone({ world: engine.world, clock: engine.clock })
  const absence = 30 * 86400 * 1000
  assert.equal(timeline.remaining(start + absence), absence)
  assert.deepEqual(timeline.advanceToward(start + absence), {
    ticks: 0, consumedWallMs: absence, remainingWallMs: 0,
  })
  assert.deepEqual({ world: engine.world, clock: engine.clock }, snapshot)
  engine.setSpeed(3)
  assert.equal(timeline.advanceToward(start + absence + 11).ticks, 1)
})

test('un recul de l’horloge et les cibles fractionnaires ne recomptent aucune milliseconde', () => {
  const engine = new SimulationEngine(generateWorld(29))
  const timeline = new WorldTimeline(engine, start)
  engine.setSpeed(10)
  const next = start + 200
  assert.equal(timeline.advanceToward(next + 0.75).ticks, 40)
  const previous = structuredClone(engine.world)
  for (const target of [start - 60_000, next - 1, next, next + 0.999]) {
    assert.equal(timeline.remaining(target), 0)
    assert.deepEqual(timeline.advanceToward(target), { ticks: 0, consumedWallMs: 0, remainingWallMs: 0 })
    assert.equal(timeline.simulatedThrough, next)
  }
  assert.deepEqual(engine.world, previous)
  assert.equal(timeline.advanceToward(next + 5).ticks, 1)
})

test('un point de reprise intermédiaire inclut le temps réellement traité à ×3', () => {
  const original = new SimulationEngine(generateWorld(86, 'portrait'))
  original.setSpeed(3)
  const first = new WorldTimeline(original, start)
  const target = start + 7097
  const partial = first.advanceToward(target, 0.25)
  assert.equal(partial.consumedWallMs, 83)
  assert.equal(partial.remainingWallMs, 7014)
  const restored = new SimulationEngine(structuredClone(original.world), undefined, original.clock)
  const second = new WorldTimeline(restored, first.simulatedThrough)
  while (first.remaining(target) > 0) {
    assert.deepEqual(first.advanceToward(target), second.advanceToward(target))
  }
  assert.equal(second.simulatedThrough, target)
  assert.deepEqual(restored.clock, original.clock)
  assert.deepEqual(restored.world, original.world)
})
