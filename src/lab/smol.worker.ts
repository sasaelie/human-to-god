import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { InstallationError, loadAssets } from './localAssets'
import { smolRanker } from './model'
import type { Request, ResponseMessage } from './messages'

const post = (value: ResponseMessage) => self.postMessage(value)
let session: Awaited<ReturnType<typeof smolRanker>> | undefined
let busy = false

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  if (busy) return
  busy = true
  let downloading = false
  try {
    if (data.type === 'load' && !session) {
      downloading = true
      const assets = await loadAssets(wasmUrl, percent => post({ type: 'progress', percent }))
      downloading = false
      session = await smolRanker(assets.weights, assets.vocab, assets.config, assets.wasm)
      await assets.cleanup()
      post({ type: 'ready' })
    } else if (data.type === 'evaluate' && session) {
      const scores = await session.evaluate(data.question)
      post({ type: 'scores', serial: data.serial, scores })
    }
  } catch (error) {
    if (error instanceof InstallationError) {
      post({ type: 'error', reason: error.reason, part: error.part })
      return
    }
    post({ type: 'error', reason: error instanceof DOMException && error.name === 'QuotaExceededError'
      ? 'quota' : downloading ? 'download' : 'runtime' })
  } finally { busy = false }
}
