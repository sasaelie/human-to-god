// Usage after npm test: node scripts/compare-smol.mjs /path/to/SmolLM2-135M-Instruct 100 4101 10
// Optional arguments: first island, number of separate single-fact probes.
// No network. Use the same tokenizer, pinned files, WASM and prompt as the optional worker.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'

const require = createRequire(import.meta.url)
const root = resolve(process.env.COMPILED || 'node_modules/.cache/human-to-god-tests/src')
const { SimulationEngine } = require(root + '/engine/SimulationEngine.js')
const { generateWorld } = require(root + '/engine/mapGenerator.js')
const { files } = require(root + '/lab/assets.js')
const { questionText, consistent } = require(root + '/lab/choice.js')
const { smolRanker } = require(root + '/lab/model.js')
const limit = Number(process.argv[3] || 100)
const base = process.argv[2]
const startSeed = Number(process.argv[4] ?? 2401)
const probes = Number(process.argv[5] ?? 0)
assert.ok(base && Number.isSafeInteger(limit) && limit > 0)
assert.ok(Number.isSafeInteger(startSeed) && startSeed >= 0 && startSeed + 5 * limit <= 0xffffffff)
assert.ok(Number.isSafeInteger(probes) && probes >= 0 && probes <= limit)

async function bytes(key) {
  const descriptor = files[key]
  const path = key === 'wasm' ? require.resolve('onnxruntime-web/' + descriptor.path) : resolve(base, descriptor.path)
  const data = await readFile(path)
  assert.equal(createHash('sha256').update(data).digest('hex'), descriptor.sha)
  return data
}

const ranker = await smolRanker(await bytes('weights'), JSON.parse(await bytes('vocab')),
  JSON.parse(await bytes('config')), new Uint8Array(await bytes('wasm')).buffer)
const unique = new Set()
let stable = 0, same = 0, unranked = 0, seed = startSeed
let slotA = 0, slotB = 0
const sensitivity = { probes, bothStable: 0, differentProject: 0 }
const times = []
const results = { progress: 0, setback: 0, unconfirmed: 0 }
try {
  while (unique.size < limit && seed < startSeed + 5 * limit) {
    const engine = new SimulationEngine(generateWorld(seed))
    const id = engine.world.humans[0].id
    assert.ok(engine.usePower({ power: 'illuminate', humanId: id }).ok)
    const cases = []
    const unsubscribe = engine.observeProjects(id, result => cases.push(result))
    // Same setup on each island, no changes to the chosen local actions.
    engine.advance(45)
    unsubscribe()
    let count = 0
    for (const { question, at, selected, firstStep } of cases) {
      const key = [questionText(question, false), questionText(question, true)].sort()[0]
      if (unique.has(key)) continue
      unique.add(key)
      const start = performance.now()
      const a = await ranker.score(question, false)
      const b = await ranker.score(question, true)
      times.push(performance.now() - start)
      const choice = consistent(a, b)
      slotA += Number(a === 0 && b === 0)
      slotB += Number(a === 1 && b === 1)
      const proposed = choice === null ? null : question.options[choice].pursuit
      stable += Number(choice !== null)
      same += Number(proposed === selected)
      unranked += Number(a === null || b === null)
      results[firstStep]++
      console.log(JSON.stringify({ seed, at, question, selected, firstStep, a, b, proposed }))
      // A sensitivity probe changes only a perceived fact, never game state or the gate denominator.
      if (unique.size <= probes) {
        const water = question.water === 'unknown' ? 'seen' : 'unknown'
        const altered = { ...question, water }
        const left = await ranker.score(altered, false), right = await ranker.score(altered, true)
        const alternate = consistent(left, right)
        if (choice !== null && alternate !== null) {
          sensitivity.bothStable++
          sensitivity.differentProject += Number(choice !== alternate)
        }
        console.log(JSON.stringify({ diagnostic: 'water', seed, at, before: question.water, after: water, left, right, alternate }))
      }
      if (++count >= 4 || unique.size === limit) break
    }
    seed++
  }
  assert.equal(unique.size, limit)
  times.sort((a,b) => a - b)
  console.log(JSON.stringify({ cases: limit, startSeed, worlds: seed - startSeed, stable, same, unranked, slotA, slotB, sensitivity,
    localFirstStep: results, maxRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
    p50ms: Math.round(times[Math.floor(times.length / 2)]), p95ms: Math.round(times[Math.ceil(times.length * 0.95) - 1]),
    permutationGate: limit >= 100 && stable / limit >= 0.9 }))
} finally {
  await ranker.release()
}
