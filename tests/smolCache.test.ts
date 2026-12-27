import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { labCache } from '../src/lab/assets'
import { assetRequest, pruneInstalledAssets } from '../src/lab/localAssets'

const script = 'https://jeu.example/assets/smol.worker-current.js'
const oldScript = 'https://jeu.example/assets/smol.worker-old.js'
const wasm = '/assets/runtime-current.wasm'
const active = (['wasm', 'vocab', 'config', 'weights'] as const).map(part => assetRequest(part, wasm, script).url)
const old = ['https://jeu.example/assets/runtime-old.wasm', 'https://huggingface.co/old/weights.onnx']
const workerKey = labCache + '-worker'

function directory() {
  const model = new Set([...old, ...active]), worker = new Set([oldScript, script])
  const opened = new Set<string>()
  const entries = (urls: Set<string>) => Array.from(urls, url => new Request(url))
  const before = entries(model)
  const storage = {
    async has(name: string) { opened.add(name); return name === labCache || name === workerKey && worker.size > 0 },
    async open(name: string) {
      opened.add(name)
      const urls = name === labCache ? model : worker
      return {
        async keys() { return entries(urls) },
        async delete(request: RequestInfo | URL) { return urls.delete(new Request(request).url) },
      }
    },
  }
  const clean = () => pruneInstalledAssets(storage, before, wasm, script)
  return { storage, model, worker, opened, clean }
}

test('SmolLM2 conserve les quatre fichiers actifs et le script courant dans ses seuls caches', async () => {
  const { model, worker, opened, clean } = directory()
  await clean()
  await clean()
  assert.deepEqual([...model], active)
  assert.deepEqual([...worker], [script])
  assert.deepEqual([...opened], [labCache, workerKey])
})

test('une installation incomplète ou un ancien onglet préservent la version disponible hors ligne', async () => {
  for (const reason of ['missing-asset', 'missing-script', 'newer-script']) {
    const { model, worker, clean } = directory()
    if (reason === 'missing-asset') model.delete(active[0])
    if (reason === 'missing-script') worker.delete(script)
    if (reason === 'newer-script') worker.add('https://jeu.example/assets/smol.worker-new.js')
    const previous = [[...model], [...worker]]
    await clean()
    assert.deepEqual([[...model], [...worker]], previous)
  }
})

test('un fichier ajouté pendant le chargement est préservé même en l’absence du cache de scripts', async () => {
  const { model, worker, clean } = directory()
  const concurrent = 'https://jeu.example/assets/runtime-next.wasm'
  model.add(concurrent)
  worker.clear()
  await clean()
  assert.deepEqual([...model], [...active, concurrent])
  assert.equal(worker.size, 0)
})

test('une erreur de maintenance du cache reste sans effet sur la session et ses fichiers actifs', async () => {
  for (const failed of ['open', 'keys', 'delete']) {
    const { storage, model, worker, clean } = directory()
    const open = storage.open
    storage.open = async name => {
      const cache = await open(name)
      const denied = async (): Promise<never> => { throw new Error('Stockage indisponible') }
      if (failed === 'open') return denied()
      if (failed === 'keys') cache.keys = denied
      if (failed === 'delete') cache.delete = denied
      return cache
    }
    await assert.doesNotReject(clean)
    assert.ok(active.every(url => model.has(url)))
    assert.ok(worker.has(script))
  }
})
