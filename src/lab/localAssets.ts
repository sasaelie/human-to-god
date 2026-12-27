import { downloadSize, files, labCache, modelRoot, type Part } from './assets'
import type { LabError } from './messages'

export class InvalidAsset extends Error {}
const maxRetryBytes = 2_500_000
const parts = Object.keys(files) as Part[]

export class InstallationError extends Error {
  constructor(readonly reason: LabError, readonly part?: Part) { super(reason) }
}

/** Only the game's own runtime needs the preview session. Never send it to the model host. */
export function assetRequest(part: Part, wasmUrl: string, base: string): Request {
  const url = part === 'wasm' ? new URL(wasmUrl, base) : new URL(files[part].path, modelRoot)
  const local = part === 'wasm' && url.origin === new URL(base).origin
  return new Request(url, {
    credentials: local ? 'same-origin' : 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    // Keep an expired preview link distinguishable from a broken binary. Hugging Face uses redirects.
    redirect: local ? 'manual' : 'follow',
  })
}

export async function fetchAsset(request: Request, part: Part): Promise<Response> {
  const response = await fetch(request)
  if (request.credentials === 'same-origin' && (response.type === 'opaqueredirect' ||
      response.status === 401 || response.status === 403 || response.headers.get('content-type')?.startsWith('text/html'))) {
    throw new InstallationError('access', part)
  }
  if (response.status === 408 || response.status >= 500) throw new TypeError('Service indisponible')
  if (!response.ok) throw new InstallationError('download', part)
  return response
}

/** Check the file even when it came from a previous installation on this device. */
export async function verifiedBytes(response: Response, expected: { size: number; sha: string },
  notify: (loaded: number) => void): Promise<ArrayBuffer> {
  if (!response.ok || !response.body) throw new InvalidAsset('Lecture impossible')
  const data = new Uint8Array(expected.size)
  const reader = response.body.getReader()
  let offset = 0
  try {
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      if (offset + result.value.byteLength > data.length) {
        await reader.cancel()
        throw new InvalidAsset('Fichier trop volumineux')
      }
      data.set(result.value, offset)
      offset += result.value.byteLength
      notify(offset)
    }
  } finally { reader.releaseLock() }
  if (offset !== expected.size) throw new InvalidAsset('Fichier incomplet')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')
  if (hex !== expected.sha) throw new InvalidAsset('Empreinte invalide')
  return data.buffer
}

/** A transient failure may be retried once, before a costly transfer. Keep permission,
 * integrity and storage failures distinct and never restart a large download silently. */
export async function downloadAsset(request: Request, part: Part, notify: (bytes: number) => void): Promise<ArrayBuffer> {
  let received = 0
  for (let attempt = 0; ; attempt++) {
    try {
      const source = await fetchAsset(request, part)
      return await verifiedBytes(source, files[part], bytes => {
        received = bytes
        notify(bytes)
      })
    } catch (error) {
      if (attempt > 0 || received > maxRetryBytes || !(error instanceof TypeError)) throw error
      await new Promise(resolve => setTimeout(resolve, 750))
    }
  }
}

type CacheIndex = Pick<Cache, 'keys' | 'delete'>
interface CacheDirectory {
  has(name: string): Promise<boolean>
  open(name: string): Promise<CacheIndex>
}

/** Call only after ONNX accepted the installation. Compare keys without reading
 * the weights again. A concurrent update or an unavailable cache can wait. */
export async function pruneInstalledAssets(storage: CacheDirectory, before: readonly Request[], wasmUrl: string, scriptUrl: string) {
  try {
    if (!await storage.has(labCache)) return
    const model = await storage.open(labCache)
    const active = new Set(parts.map(part => assetRequest(part, wasmUrl, scriptUrl).url))
    const stored = new Set((await model.keys()).map(key => key.url))
    for (const url of active) if (!stored.has(url)) return

    const workerKey = labCache + '-worker'
    const worker = await storage.has(workerKey) ? await storage.open(workerKey) : undefined
    const scripts = await worker?.keys()
    // Cache.keys() is in insertion order. An older tab must not discard a newer
    // worker, or the prior offline version if this script was never cached.
    if (scripts?.length && scripts.at(-1)?.url !== scriptUrl) return
    for (const entry of before) {
      if (!active.has(entry.url)) await model.delete(entry)
    }
    if (worker && scripts) for (const script of scripts) {
      if (script.url !== scriptUrl) await worker.delete(script)
    }
  } catch {
    // Storage maintenance must never prevent an already loaded model from running.
  }
}

export async function loadAssets(wasmUrl: string, progress: (percent: number) => void) {
  const cache = await caches.open(labCache).catch(() => { throw new InstallationError('storage') })
  let previous = -1, received = 0
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  const capacity = estimate?.quota === undefined ? undefined : estimate.quota - (estimate.usage ?? 0)
  const entries = await cache.keys()
  const request = (part: Part) => assetRequest(part, wasmUrl, location.href)
  const needed = parts.reduce((sum, part) => sum + (entries.some(r => r.url === request(part).url) ? 0 : files[part].size), 0)
  if (needed && capacity !== undefined && capacity < needed + 10_000_000) {
    throw new DOMException('Espace insuffisant pour le modèle', 'QuotaExceededError')
  }
  async function load(part: Part) {
    const resource = request(part), key = resource.url, descriptor = files[part]
    const cached = await cache.match(key)
    const update = (bytes: number) => {
      const percent = Math.floor(100 * (received + bytes) / downloadSize)
      if (percent > previous) { previous = percent; progress(percent) }
    }
    let buffer: ArrayBuffer
    try {
      buffer = cached ? await verifiedBytes(cached, descriptor, update) : await downloadAsset(resource, part, update)
    } catch (error) {
      if (cached) await cache.delete(key)
      if (error instanceof InstallationError) throw error
      throw new InstallationError(error instanceof InvalidAsset ? 'integrity' : 'download', part)
    }
    if (!cached) {
      try { await cache.put(key, new Response(buffer)) }
      catch (error) {
        if (error instanceof DOMException && error.name === 'QuotaExceededError') throw error
        throw new InstallationError('storage', part)
      }
    }
    received += buffer.byteLength
    return buffer
  }
  const parse = (data: ArrayBuffer): object => {
    const document: unknown = JSON.parse(new TextDecoder().decode(data))
    if (typeof document !== 'object' || document === null || Array.isArray(document)) throw new InvalidAsset()
    return document
  }
  const vocab = parse(await load('vocab')), config = parse(await load('config'))
  const wasm = await load('wasm'), weights = new Uint8Array(await load('weights'))
  return { vocab, config, wasm, weights, cleanup: () => pruneInstalledAssets(caches, entries, wasmUrl, location.href) }
}
