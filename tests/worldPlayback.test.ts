import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { WorldPlayback } from '../src/hooks/worldPlayback'

// Each mocked engine batch costs one foreground budget, independent of the test machine.
function slowDevice(t: TestContext, engine: SimulationEngine, wall: number) {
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
    state.monotonic += 10
    return advance(seconds)
  })
  return { state, next() {
    const run = task
    assert.ok(run)
    task = undefined
    run()
  } }
}

test('le rattrapage exact vise la date du retour et exclut le temps passé devant le calcul, même après suspension', t => {
  const start = 80_000
  const engine = new SimulationEngine(generateWorld(210))
  const reference = new SimulationEngine(structuredClone(engine.world))
  const { state, next } = slowDevice(t, engine, start + 2_000)
  let secondsSimulated = 0
  const playback = new WorldPlayback(engine, start, {
    frame() {}, progress() {}, caughtUp(summary) { secondsSimulated = summary.seconds },
  })
  playback.start()
  state.wall += 5_000
  next()
  assert.ok(playback.timeline.simulatedThrough > start && playback.timeline.simulatedThrough < start + 2_000)
  const outstanding = start + 2_000 - playback.timeline.simulatedThrough
  assert.equal(state.wall - playback.checkpointThrough, outstanding)
  playback.stop()
  assert.equal(state.wall - playback.timeline.simulatedThrough, outstanding)
  state.wall += 1_000 // A genuine new absence while the screen was hidden.
  playback.start()
  for (let turn = 0; !secondsSimulated && turn < 100; turn++) {
    state.wall += 250
    next()
  }
  assert.equal(secondsSimulated, 3)
  reference.advance(3)
  assert.deepEqual(engine.world, reference.world)
  assert.equal(playback.timeline.simulatedThrough, state.wall)
  playback.stop()
})

test('le joueur peut interrompre une longue absence au point atteint et reprendre en pause', t => {
  const engine = new SimulationEngine(generateWorld(211))
  engine.advance(0.013)
  engine.setSpeed(50)
  const { state, next } = slowDevice(t, engine, 28_801_000)
  const replay = new WorldPlayback(engine, 1_000, {
    frame() {}, progress() {}, caughtUp() { assert.fail('L’absence a été interrompue.') },
  })
  replay.start()
  next()
  const before = structuredClone(engine.world)
  const remainder = engine.clock.remainder
  assert.ok(engine.world.elapsedSeconds > 0)
  state.wall += 5_000
  assert.ok(replay.playNowPaused())
  assert.equal(replay.playNowPaused(), false)
  assert.equal(engine.speed, 0)
  assert.equal(replay.checkpointThrough, state.wall)
  assert.equal(engine.clock.remainder, remainder)
  assert.deepEqual(engine.world, before)
  assert.ok(replay.settleForInput())
  replay.stop()
})

test('une trame coûteuse à ×50 ralentit la carte et laisse les commandes accessibles', t => {
  const engine = new SimulationEngine(generateWorld(212))
  engine.setSpeed(50)
  const { state, next } = slowDevice(t, engine, 80_000)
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
