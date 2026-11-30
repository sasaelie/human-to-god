import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { WorldPlayback } from '../src/hooks/worldPlayback'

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
