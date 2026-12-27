import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { generateWorld } from '../src/engine/mapGenerator'
import { SmolPilot } from '../src/lab/pilot'
import { labCache } from '../src/lab/assets'
import { assetRequest, downloadAsset, fetchAsset, InstallationError, verifiedBytes } from '../src/lab/localAssets'
import type { Request, ResponseMessage } from '../src/lab/messages'

function pilotIsland(t: TestContext) {
  const engine = new SimulationEngine(generateWorld(2403))
  const id = engine.world.humans[0].id
  engine.usePower({ power: 'illuminate', humanId: id })
  const inputs: Request[] = [], callbacks: Array<(r: ResponseMessage) => void> = []
  let stopped = 0
  const pilot = new SmolPilot(engine, send => {
    callbacks.push(send)
    return { send: data => { inputs.push(data) }, terminate: () => { stopped++ } }
  })
  t.after(() => pilot.stop())
  return { engine, id, inputs, pilot, callbacks, stopped: () => stopped }
}

test('uniquement après consentement, le pilote à ×1 accepte une seule évaluation sans effet en observation', t => {
  const { engine, id, inputs, pilot, callbacks, stopped } = pilotIsland(t)
  const reference = new SimulationEngine(structuredClone(engine.world))
  pilot.start(engine.world.humans[1].id)
  assert.equal(inputs.length, 0)
  pilot.start(id)
  pilot.start(id)
  assert.deepEqual(inputs, [{ type: 'load' }])
  callbacks[0]({ type: 'ready' })
  engine.advance(1.05)
  const request = inputs[1]
  assert.ok(request && request.type === 'evaluate')
  assert.ok(!JSON.stringify(request).includes(id))
  assert.equal(pilot.snapshot().phase, 'thinking')
  callbacks[0]({ type: 'scores', serial: 99, scores: [0.2, 0.8] })
  assert.equal(pilot.snapshot().phase, 'thinking')
  callbacks[0]({ type: 'scores', serial: request.serial, scores: [0.2, 0.8] })
  assert.equal(pilot.snapshot().consistent, 1)
  assert.equal(pilot.snapshot().latest?.proposed, request.question.options[1].pursuit)
  callbacks[0]({ type: 'scores', serial: request.serial, scores: [0.3, 0.4] })
  assert.equal(pilot.snapshot().unstable, 0)
  pilot.stop()
  assert.equal(stopped(), 1)
  pilot.start(id)
  callbacks[0]({ type: 'ready' })
  assert.equal(pilot.snapshot().phase, 'loading')
  callbacks[1]({ type: 'error', reason: 'quota' })
  assert.equal(pilot.snapshot().error, 'quota')
  assert.equal(stopped(), 2)
  reference.advance(1.05)
  assert.deepEqual(engine.world, reference.world)
})

test('avis périmés et disparition du pilote interrompent l’expérience, aucune file à ×50', t => {
  const { engine, id, inputs, pilot, callbacks, stopped } = pilotIsland(t)
  pilot.start(id)
  callbacks[0]({ type: 'ready' })
  engine.advance(1.05)
  const request = inputs[1]
  assert.ok(request && request.type === 'evaluate')
  engine.setSpeed(50)
  engine.advance(0.25)
  assert.equal(inputs.length, 2)
  callbacks[0]({ type: 'scores', serial: request.serial, scores: [0.7, 0.2] })
  assert.equal(pilot.snapshot().late, 1)
  assert.equal(pilot.snapshot().latest?.status, 'expired')
  engine.advance(0.25)
  assert.equal(inputs.length, 2)
  engine.world.humans[0].health = 0
  pilot.checkOwner()
  assert.equal(stopped(), 1)
  callbacks[0]({ type: 'ready' })
  assert.equal(pilot.snapshot().phase, 'stopped')
})

test('effacer le modèle ne touche ni à la sauvegarde ni au cache de la PWA', async t => {
  const { engine, id, pilot, stopped } = pilotIsland(t)
  const copy = structuredClone(engine.world)
  const deleted: string[] = []
  pilot.start(id)
  await pilot.clear({ delete: async key => { deleted.push(key); return true } })
  assert.deepEqual(deleted, [labCache, labCache + '-worker'])
  assert.equal(stopped(), 1)
  assert.equal(pilot.snapshot().phase, 'cleared')
  assert.deepEqual(engine.world, copy)
  await pilot.clear({ delete: async () => { throw new Error('test') } })
  assert.equal(pilot.snapshot().error, 'cache')
})

test('seul le moteur du jeu sur la même origine peut utiliser la session de la préversion', () => {
  const base = 'https://preview.example/assets/smol.worker.js'
  const local = assetRequest('wasm', '/assets/runtime.wasm', base)
  assert.equal(local.url, 'https://preview.example/assets/runtime.wasm')
  assert.equal(local.credentials, 'same-origin')
  assert.equal(local.redirect, 'manual')
  assert.equal(local.referrerPolicy, 'no-referrer')
  for (const key of ['vocab', 'config', 'weights', 'wasm'] as const) {
    const external = assetRequest(key, 'https://cdn.example/runtime.wasm', base)
    assert.notEqual(new URL(external.url).origin, new URL(base).origin)
    assert.equal(external.credentials, 'omit')
    assert.equal(external.referrerPolicy, 'no-referrer')
    assert.equal(external.redirect, 'follow')
  }
})

test('un refus du serveur est identifié sur la fiche et un nouvel essai réinitialise l’erreur', async t => {
  const { pilot, callbacks, id } = pilotIsland(t)
  const request = assetRequest('wasm', '/assets/runtime.wasm', 'https://preview.example/assets/worker.js')
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  for (const response of [
    new Response(null, { status: 401 }), new Response(null, { status: 403 }),
    new Response('Connexion', { headers: { 'content-type': 'text/html; charset=utf-8' } }),
  ]) {
    mock.mock.mockImplementation(async () => response)
    await assert.rejects(fetchAsset(request, 'wasm'), (err: unknown) =>
      err instanceof InstallationError && err.reason === 'access' && err.part === 'wasm')
  }
  pilot.start(id, 'control')
  callbacks[0]({ type: 'error', reason: 'access', part: 'wasm' })
  assert.equal(pilot.snapshot().error, 'access')
  assert.equal(pilot.snapshot().failedPart, 'wasm')
  pilot.start(id, 'control')
  assert.equal(pilot.snapshot().failedPart, undefined)
  assert.equal(pilot.snapshot().error, undefined)
  mock.mock.mockImplementation(async () => new Response('ok', { headers: { 'content-type': 'application/wasm' } }))
  assert.equal(await (await fetchAsset(request, 'wasm')).text(), 'ok')
})

test('une coupure précoce déclenche un seul nouvel essai, sans répéter un refus ni un gros transfert', async t => {
  const asset = assetRequest('weights', '/assets/runtime.wasm', 'https://preview.example/assets/worker.js')
  const request = () => downloadAsset(asset, 'weights', () => {})
  const connection = t.mock.method(globalThis, 'fetch', async (): Promise<Response> => { throw new TypeError('coupure') })
  await assert.rejects(request(), /coupure/)
  assert.equal(connection.mock.callCount(), 2)
  connection.mock.mockImplementation(async () => new Response(null, { status: 403 }))
  await assert.rejects(request(), InstallationError)
  assert.equal(connection.mock.callCount(), 3)
  connection.mock.mockImplementation(async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(3_000_000)) },
    pull(controller) { controller.error(new TypeError('interruption')) },
  })))
  await assert.rejects(request(), /interruption/)
  assert.equal(connection.mock.callCount(), 4)
})

test('fichier tronqué, corrompu ou surdimensionné rejeté avant toute utilisation du modèle', async () => {
  const descriptor = { size: 3, sha: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }
  const bytes = await verifiedBytes(new Response('abc'), descriptor, count => assert.ok(count <= 3))
  assert.equal(new TextDecoder().decode(bytes), 'abc')
  for (const data of ['ab', 'bad', 'abcd']) await assert.rejects(verifiedBytes(new Response(data), descriptor, () => {}))
})
