import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { TICK_SECONDS } from '../src/engine/constants'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { WorldPlayback } from '../src/hooks/worldPlayback'

// Supply the cost of each engine batch independently of the test machine.
function mockPlaybackDevice(t: TestContext, engine: SimulationEngine, wall: number, cost: (ticks: number) => number = () => 10) {
  const state = { wall, monotonic: 0 }
  let task: (() => void) | undefined
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const channel = Object.getOwnPropertyDescriptor(globalThis, 'MessageChannel')
  class Channel {
    port1 = { onmessage: () => {}, close() { task = undefined } }
    port2 = { postMessage: () => { task = () => this.port1.onmessage() }, close() {} }
  }
  Object.defineProperty(globalThis, 'MessageChannel', { configurable: true, value: Channel })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    requestAnimationFrame(callback: FrameRequestCallback) { task = () => callback(state.monotonic); return 1 },
    cancelAnimationFrame() { task = undefined },
  } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
    if (channel) Object.defineProperty(globalThis, 'MessageChannel', channel)
    else Reflect.deleteProperty(globalThis, 'MessageChannel')
  })
  t.mock.method(Date, 'now', () => state.wall)
  t.mock.method(performance, 'now', () => state.monotonic)
  const advance = engine.advance.bind(engine)
  t.mock.method(engine, 'advance', (seconds: number) => {
    const ticks = advance(seconds)
    state.monotonic += cost(ticks)
    return ticks
  })
  return { state, next() {
    const run = task
    assert.ok(run)
    task = undefined
    run()
  } }
}

test('seule l’ancienne absence choisie est rejouée, même après réflexion et interruption du calcul', t => {
  const start = 80_000
  const engine = new SimulationEngine(generateWorld(210))
  const reference = new SimulationEngine(structuredClone(engine.world))
  engine.setSpeed(0)
  const { state, next } = mockPlaybackDevice(t, engine, start + 2_000)
  let secondsSimulated = 0
  const playback = new WorldPlayback(engine, start, {
    frame() {}, progress() {}, caughtUp(summary) { secondsSimulated = summary.seconds },
  }, 2_000)
  playback.start()
  state.wall += 5_000
  assert.deepEqual(playback.pendingAbsence, { seconds: 2, speed: 1 })
  assert.equal(engine.world.elapsedSeconds, 0)
  assert.equal(playback.settleForInput(), false)
  assert.ok(playback.resolveAbsence(true))
  next()
  const outstanding = playback.remainingReplayMs
  assert.ok(outstanding > 0 && outstanding < 2_000)
  playback.stop()
  assert.equal(engine.speed, 0)
  state.wall += 1_000
  playback.start()
  assert.equal(playback.pendingAbsence?.seconds, outstanding / 1000)
  assert.ok(playback.resolveAbsence(true))
  for (let turn = 0; !secondsSimulated && turn < 100; turn++) {
    state.wall += 250
    next()
  }
  assert.equal(secondsSimulated, outstanding / 1000)
  reference.advance(2)
  assert.deepEqual(engine.world, reference.world)
  assert.equal(playback.timeline.simulatedThrough, state.wall)
  assert.equal(engine.speed, 0)
  assert.equal(playback.remainingReplayMs, 0)
  playback.stop()
})

test('le joueur peut interrompre une longue absence au point atteint et reprendre en pause', t => {
  const engine = new SimulationEngine(generateWorld(211))
  engine.advance(0.013)
  engine.setSpeed(50)
  engine.setSpeed(0)
  const { state, next } = mockPlaybackDevice(t, engine, 28_801_000)
  const replay = new WorldPlayback(engine, 1_000, {
    frame() {}, progress() {}, caughtUp() { assert.fail('L’absence a été interrompue.') },
  }, 28_800_000)
  replay.start()
  assert.ok(replay.resolveAbsence(true))
  next()
  const before = structuredClone(engine.world)
  const remainder = engine.clock.remainder
  assert.ok(engine.world.elapsedSeconds > 0)
  state.wall += 5_000
  assert.ok(replay.playNowPaused())
  assert.equal(replay.playNowPaused(), false)
  assert.equal(engine.speed, 0)
  assert.equal(engine.resumeSpeed, 50)
  assert.equal(replay.checkpointThrough, state.wall)
  assert.equal(engine.clock.remainder, remainder)
  assert.deepEqual(engine.world, before)
  assert.ok(replay.settleForInput())
  replay.stop()
})

test('en quittant la carte le monde est figé, sa vitesse et son reliquat sont conservés sans dette au retour', t => {
  const engine = new SimulationEngine(generateWorld(213))
  engine.setSpeed(10)
  const { state, next } = mockPlaybackDevice(t, engine, 1_000)
  const driver = new WorldPlayback(engine, state.wall, {
    frame() {}, progress() { assert.fail() }, caughtUp() { assert.fail() },
  })
  driver.start()
  state.wall += 11
  next()
  driver.stop()
  const before = structuredClone(engine.world)
  const clock = engine.clock
  assert.equal(clock.speed, 0)
  assert.equal(clock.resumeSpeed, 10)
  state.wall += 86_400_000
  driver.start()
  driver.start() // focus and pageshow can arrive together.
  assert.equal(driver.pendingAbsence, null)
  assert.equal(driver.checkpointThrough, state.wall)
  assert.ok(driver.settleForInput())
  assert.deepEqual(engine.world, before)
  assert.deepEqual(engine.clock, clock)
  engine.setSpeed(engine.resumeSpeed)
  driver.start()
  state.wall += 20
  next()
  assert.ok(engine.world.elapsedSeconds > before.elapsedSeconds)
  driver.stop()
})

test('choisir la reprise immédiate d’une ancienne partie préserve exactement son dernier état', t => {
  const engine = new SimulationEngine(generateWorld(214))
  engine.setSpeed(3)
  engine.advance(0.127)
  engine.setSpeed(0)
  const before = structuredClone({ world: engine.world, clock: engine.clock })
  const { state } = mockPlaybackDevice(t, engine, 901_000)
  const driver = new WorldPlayback(engine, 1_000, {
    frame() {}, progress() { assert.fail() }, caughtUp() { assert.fail() },
  }, 900_000)
  driver.start()
  state.wall += 90_000
  assert.ok(driver.resolveAbsence(false))
  assert.equal(driver.resolveAbsence(true), false)
  assert.equal(driver.remainingReplayMs, 0)
  assert.equal(driver.checkpointThrough, state.wall)
  assert.deepEqual({ world: engine.world, clock: engine.clock }, before)
  driver.stop()
})

test('une trame coûteuse à ×50 ralentit la carte et laisse les commandes accessibles', t => {
  const engine = new SimulationEngine(generateWorld(212))
  engine.setSpeed(50)
  const { state, next } = mockPlaybackDevice(t, engine, 80_000)
  const live = new WorldPlayback(engine, state.wall, {
    frame() {}, progress() { assert.fail('La carte est restée visible.') }, caughtUp() { assert.fail() },
  })
  live.start()
  state.wall += 1_200
  next()
  assert.ok(engine.world.elapsedSeconds > 0 && engine.world.elapsedSeconds < 60)
  assert.equal(live.checkpointThrough, state.wall)
  assert.ok(live.settleForInput())
  engine.setSpeed(0)
  live.start()
  const before = engine.world.elapsedSeconds
  state.wall += 60_000
  assert.ok(live.settleForInput())
  assert.equal(engine.world.elapsedSeconds, before)
  live.stop()
})

test('une pointe de calcul à ×50 borne les lots et conserve les mêmes ticks et le même monde', t => {
  const engine = new SimulationEngine(generateWorld(220))
  const reference = new SimulationEngine(structuredClone(engine.world))
  engine.setSpeed(50)
  let costPerTick = 0.1
  const batches: number[] = []
  const { state, next } = mockPlaybackDevice(t, engine, 1_000, ticks => {
    batches.push(ticks)
    return ticks * costPerTick
  })
  const live = new WorldPlayback(engine, state.wall, {
    frame() {}, progress() { assert.fail() }, caughtUp() { assert.fail() },
  })
  live.start()
  state.wall += 100
  next()
  assert.ok(batches.some(ticks => ticks > 1))
  batches.length = 0
  costPerTick = 10
  state.wall += 200
  next()
  assert.equal(batches.length, 1)
  assert.ok(batches[0] > 0 && batches[0] <= 4)
  assert.equal(live.checkpointThrough, state.wall)
  reference.advance(engine.world.elapsedSeconds)
  assert.deepEqual(engine.world, reference.world)
  assert.ok(engine.clock.remainder < TICK_SECONDS)
  live.stop()
})

test('une correction de l’heure ne fige pas le jeu visible et son rétablissement ne double pas les ticks', t => {
  const origin = Date.UTC(2026, 10, 30, 12)
  let wall = origin
  let elapsed = 0
  let nextFrame: FrameRequestCallback | undefined
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    requestAnimationFrame(callback: FrameRequestCallback) { nextFrame = callback; return 1 },
    cancelAnimationFrame() { nextFrame = undefined },
  } })
  t.after(() => {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  t.mock.method(Date, 'now', () => wall)
  t.mock.method(performance, 'now', () => elapsed)
  const engine = new SimulationEngine(generateWorld(42091))
  const reference = new SimulationEngine(structuredClone(engine.world))
  const playback = new WorldPlayback(engine, origin, {
    frame() {}, progress() { assert.fail('Aucune absence réelle.') }, caughtUp() { assert.fail() },
  })
  playback.start()
  for (const timestamp of [origin + 100, origin - 60_000, origin + 300]) {
    wall = timestamp
    elapsed += 100
    assert.ok(nextFrame)
    nextFrame(elapsed)
    reference.advance(.1)
    assert.equal(playback.timeline.simulatedThrough, origin + elapsed)
    assert.deepEqual(engine.world, reference.world)
  }
  playback.stop()
  assert.equal(nextFrame, undefined)
})
