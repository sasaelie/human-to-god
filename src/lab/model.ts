import type {} from 'onnxruntime-web'
import * as ort from 'onnxruntime-web/wasm'
import { Tokenizer } from '@huggingface/tokenizers'
import type { ProjectQuestion } from '../engine/illumination/projectObservation'
import { questionText, rank, type Vote } from './choice'

const vocab = 49152

/** One local session, no conversation state and no free-form action text. */
export async function smolRanker(weights: Uint8Array, vocabJson: object, config: object, wasm: ArrayBuffer) {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmBinary = wasm
  const tokenizer = new Tokenizer(vocabJson, config)
  const encode = (text: string) => tokenizer.encode(text, { add_special_tokens: false }).ids
  const a = encode('A'), b = encode('B')
  if (a.length !== 1 || b.length !== 1 || a[0] === b[0]) throw new Error('Invalid choice vocabulary')
  const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] })
  if (session.inputNames.length !== 63 || !session.outputNames.includes('logits')) {
    await session.release()
    throw new Error('Incompatible model')
  }
  async function score(q: ProjectQuestion, reverse: boolean): Promise<Vote> {
    const ids = encode(questionText(q, reverse))
    if (!ids.length || ids.length > 150) return null
    const seq = (values: number[]) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
    const feeds: Record<string, ort.Tensor> = {
      input_ids: seq(ids), attention_mask: seq(ids.map(() => 1)), position_ids: seq(ids.map((_, i) => i)),
    }
    // SmolLM2-135M has 30 layers, three key/value heads of width 64. Each order starts empty.
    for (const name of session.inputNames) if (name.startsWith('past_key_values.')) {
      feeds[name] = new ort.Tensor('float32', new Float32Array(0), [1, 3, 0, 64])
    }
    const { logits } = await session.run(feeds, ['logits'])
    try {
      if (logits.type !== 'float32' || logits.dims[2] !== vocab || logits.dims[1] !== ids.length) return null
      const end = (ids.length - 1) * vocab
      return rank(Number(logits.data[end + a[0]]), Number(logits.data[end + b[0]]))
    } finally { logits.dispose() }
  }
  return { score, release: () => session.release() }
}
