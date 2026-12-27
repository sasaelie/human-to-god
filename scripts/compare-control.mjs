// Run npm test, then node scripts/compare-control.mjs ../SmolLM2 2401 12 60 2
// Use a repeatable simulated response delay, independent of CPU load. No wall clock waiting in the game.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const root = resolve(process.env.COMPILED || 'node_modules/.cache/human-to-god-tests/src')
const { SimulationEngine } = require(root + '/engine/SimulationEngine.js')
const { generateWorld } = require(root + '/engine/mapGenerator.js')
const { isValidWorld } = require(root + '/storage/validateWorld.js')
const { smolRanker } = require(root + '/lab/model.js')
const { files } = require(root + '/lab/assets.js')
const [start, count, duration, lag] = [2401, 12, 60, 2].map((n, i) => Number(process.argv[3 + i] ?? n))
assert.ok(process.argv[2] && [start, count, duration, lag].every(n => Number.isSafeInteger(n) && n > 0))

async function bytes(key) {
  const part = files[key]
  const path = key === 'wasm' ? require.resolve('onnxruntime-web/' + part.path) : resolve(process.argv[2], part.path)
  const data = await readFile(path)
  assert.equal(data.length, part.size)
  assert.equal(createHash('sha256').update(data).digest('hex'), part.sha)
  return data
}
const ranker = await smolRanker(await bytes('weights'), JSON.parse(await bytes('vocab')),
  JSON.parse(await bytes('config')), new Uint8Array(await bytes('wasm')).buffer)

function summary(world, human) {
  return { alive: world.humans.includes(human), health: Math.round(human.health), energy: Math.round(human.energy),
    hunger: Math.round(human.hunger), thirst: Math.round(human.thirst), x: Math.floor(human.x), y: Math.floor(human.y),
    reviews: human.consolidation?.episodes ?? 0 }
}

try {
  for (let seed = start; seed < start + count; seed++) {
    const local = new SimulationEngine(generateWorld(seed, 'landscape'))
    const first = local.world.humans[0]
    assert.ok(local.usePower({ power: 'illuminate', humanId: first.id }).ok)
    const game = new SimulationEngine(structuredClone(local.world))
    const owner = game.world.humans[0]
    const rows = new Map()
    let job
    const detach = game.connectStrategy(owner.id, {
      mode: 'control',
      request(row, reply) {
        if (job) return false
        rows.set(row.at, { at: row.at, offered: row.question.options.map(o => o.pursuit),
          initial: row.selected, memories: row.question.memories ?? [] })
        job = { row, reply }
        return true
      },
      resolve(result) { Object.assign(rows.get(result.at), result) },
    })
    for (let tick = 0; tick < duration; tick++) {
      game.advance(1)
      if (job && tick + 1 >= job.row.at + lag) {
        const { row, reply } = job
        job = undefined
        const begin = performance.now()
        const scores = await ranker.evaluate(row.question)
        const summary = rows.get(row.at)
        Object.assign(summary, { ms: Math.round(performance.now() - begin), scores })
        reply(scores)
      }
      for (const episode of owner.projectMemory?.episodes ?? []) {
        if (episode.source === 'smol') {
          const row = rows.get(episode.requestedAt)
          assert.equal(row.status, 'applied')
          assert.equal(row.proposed, episode.pursuit)
          Object.assign(row, { acted: episode.at, first: episode.first, result: episode.result, reviewed: episode.reviewedAt })
        }
      }
    }
    detach()
    local.advance(duration)
    for (const test of [game, local]) assert.ok(isValidWorld(test.world), 'invalid save on ' + seed)
    const actions = [...rows.values()]
    const applied = actions.filter(row => row.status === 'applied')
    assert.ok(applied.every(row => row.acted !== undefined))
    console.log(JSON.stringify({ seed, duration, lag, local: summary(local.world, first), pilot: summary(game.world, owner),
      applied: applied.length, changed: applied.filter(row => row.local !== row.proposed).length, actions }))
  }
} finally { await ranker.release() }
