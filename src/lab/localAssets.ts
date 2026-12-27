import { downloadSize, files, labCache, modelRoot, type Part } from './assets'

export class InvalidAsset extends Error {}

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

export async function loadAssets(wasmUrl: string, progress: (percent: number) => void) {
  const cache = await caches.open(labCache)
  let previous = -1, received = 0
  const estimate = await navigator.storage?.estimate?.()
  const capacity = estimate?.quota === undefined ? undefined : estimate.quota - (estimate.usage ?? 0)
  const parts: Part[] = ['vocab', 'config', 'wasm', 'weights']
  const entries = await cache.keys()
  const url = (part: Part) => part === 'wasm' ? new URL(wasmUrl, location.href).href : modelRoot + files[part].path
  const needed = parts.reduce((sum, part) => sum + (entries.some(r => r.url === url(part)) ? 0 : files[part].size), 0)
  if (needed && capacity !== undefined && capacity < needed + 10_000_000) {
    throw new DOMException('Espace insuffisant pour le modèle', 'QuotaExceededError')
  }
  async function load(part: Part) {
    const key = url(part), descriptor = files[part]
    const cached = await cache.match(key)
    const update = (bytes: number) => {
      const percent = Math.floor(100 * (received + bytes) / downloadSize)
      if (percent > previous) { previous = percent; progress(percent) }
    }
    const source = cached ?? await fetch(key, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    let buffer: ArrayBuffer
    try {
      buffer = await verifiedBytes(source, descriptor, update)
    } catch (error) {
      if (cached) await cache.delete(key)
      throw error
    }
    if (!cached) await cache.put(key, new Response(buffer))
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
  return { vocab, config, wasm, weights }
}
