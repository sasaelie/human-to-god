import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import * as react from 'react'
import { deleteDB } from 'idb'
import { generateWorld } from '../src/engine/mapGenerator'
import { useWorldSession } from '../src/hooks/useWorldSession'
import { WorldStorage } from '../src/storage/worldStorage'

test('Continuer demande un accord avant de remplacer la partie par la révision écrite dans un autre onglet', async t => {
  const seed = 42091
  const name = `human-to-god-${seed}-landscape`
  const first = new WorldStorage(name), other = new WorldStorage(name)
  const window = Object.assign(new EventTarget(), {
    location: { search: `?seed=${seed}&layout=landscape` }, setInterval: () => 1, clearInterval() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  })
  const document = Object.assign(new EventTarget(), { hidden: false })
  Object.defineProperties(globalThis, { window: { value: window, configurable: true }, document: { value: document, configurable: true } })
  // Mount the session hook without a canvas. State transitions and transactions use the real implementation.
  let state: unknown
  let cleanup: VoidFunction | undefined
  const refs: { current: unknown }[] = []
  let nextRef = 0
  t.mock.method(react, 'useState', (initial: unknown) => {
    state ??= initial
    return [state, (value: unknown) => { state = value }]
  })
  t.mock.method(react, 'useRef', (initial: unknown) => refs[nextRef++] ??= { current: initial })
  t.mock.method(react, 'useCallback', (callback: unknown) => callback)
  t.mock.method(react, 'useEffect', (effect: () => VoidFunction) => { cleanup ??= effect() })
  t.after(async () => {
    cleanup?.()
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'document')
    await Promise.all([first.close(), other.close()])
    await deleteDB(name)
  })
  const render = () => { nextRef = 0; return useWorldSession() }
  const until = async (condition: (session: ReturnType<typeof render>) => boolean) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const session = render()
      if (condition(session)) return session
      await new Promise(resolve => setTimeout(resolve, 2))
    }
    throw new Error('Transition de session inachevée.')
  }

  await first.load()
  await first.save({ world: generateWorld(seed), clock: { speed: 0, remainder: 0 } })
  const title = await until(session => session.status === 'idle' && !!session.session)
  assert.equal(title.screen, 'home')
  assert.equal(await title.onContinue(), undefined)
  assert.equal(render().screen, 'game')
  assert.equal(render().session, title.session)
  render().onHome()
  await until(session => session.screen === 'home' && session.status === 'idle')

  const newer = await other.load()
  assert.ok(newer)
  newer.world.weatherControl = 'wet'
  await other.save(newer)
  assert.equal(await render().onContinue(), 'confirm')
  const awaiting = render()
  assert.equal(awaiting.screen, 'home')
  assert.equal(awaiting.session, title.session)
  assert.equal(awaiting.confirmRestore, true)
  assert.notEqual(awaiting.session?.engine.world.weatherControl, 'wet')

  // Dismissing the dialog performs no operation. Another click still requires explicit confirmation.
  assert.equal(await render().onContinue(), 'confirm')
  render().onConfirmContinue()
  const resumed = await until(session => session.screen === 'game' && session.status === 'idle')
  assert.notEqual(resumed.session, title.session)
  assert.equal(resumed.session?.engine.world.weatherControl, 'wet')
  assert.equal(resumed.session?.engine.speed, 0)
  assert.equal(resumed.confirmRestore, false)
})
