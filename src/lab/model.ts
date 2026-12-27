import type {} from 'onnxruntime-web'
import * as ort from 'onnxruntime-web/wasm'
import { Tokenizer } from '@huggingface/tokenizers'
import type { ProjectQuestion } from '../engine/illumination/projectObservation'
import { projectUtility, questionText, rank, relevanceText, type ProjectScores, type Vote } from './choice'

const vocab = 49152

/** One local session, no conversation state and no free-form action text. */
export async function smolRanker(weights: Uint8Array, vocabJson: object, config: object, wasm: ArrayBuffer) {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmBinary = wasm
  const tokenizer = new Tokenizer(vocabJson, config)
  const encode = (text: string) => tokenizer.encode(text, { add_special_tokens: false }).ids
  const [a, b, good, bad] = ['A', 'B', ' Good', ' Bad'].map(label => {
    const ids = encode(label)
    if (ids.length !== 1 || ids[0] < 0 || ids[0] >= vocab) throw new Error('Invalid choice vocabulary')
    return ids[0]
  })
  if (a === b || good === bad) throw new Error('Ambiguous choice vocabulary')
  const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] })
  if (session.inputNames.length !== 63 || !session.outputNames.includes('logits')) {
    await session.release()
    throw new Error('Incompatible model')
  }
  async function logitsFor(prompt: string, left: number, right: number): Promise<[number, number] | null> {
    const ids = encode(prompt)
    if (!ids.length || ids.length > 150) return null
    const seq = (values: number[]) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
    const feeds: Record<string, ort.Tensor> = {
      input_ids: seq(ids), attention_mask: seq(ids.map(() => 1)), position_ids: seq(ids.map((_, i) => i)),
    }
    // SmolLM2-135M has 30 layers, three key/value heads of width 64. Each prompt starts empty.
    for (const name of session.inputNames) if (name.startsWith('past_key_values.')) {
      feeds[name] = new ort.Tensor('float32', new Float32Array(0), [1, 3, 0, 64])
    }
    const { logits } = await session.run(feeds, ['logits'])
    try {
      if (logits.type !== 'float32' || logits.dims.length !== 3 || logits.dims[0] !== 1 ||
          logits.dims[2] !== vocab || logits.dims[1] !== ids.length) return null
      const end = (ids.length - 1) * vocab
      return [Number(logits.data[end + left]), Number(logits.data[end + right])]
    } finally { logits.dispose() }
  }
  // Keep the original positional experiment available for reproducible comparisons.
  async function score(q: ProjectQuestion, reverse: boolean): Promise<Vote> {
    const pair = await logitsFor(questionText(q, reverse), a, b)
    return pair && rank(...pair)
  }
  async function evaluate(q: ProjectQuestion): Promise<ProjectScores> {
    // Score each feasible goal independently, never showing it the competing option's position.
    // Run in sequence to keep a single logits buffer live, including on memory-limited phones.
    const assess = async (slot: 0 | 1) => {
      const pair = await logitsFor(relevanceText(q, q.options[slot]), good, bad)
      return pair && projectUtility(...pair)
    }
    return [await assess(0), await assess(1)]
  }
  return { score, evaluate, release: () => session.release() }
}
