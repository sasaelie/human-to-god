// Compare the three starts in docs/observations-0.25.0.md. Requires a local
// SmolLM2 cache and the compiled engine. No UI, external requests or save slots.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const root = resolve(process.env.COMPILED || 'node_modules/.cache/human-to-god-tests/src')
const { SimulationEngine } = require(root + '/engine/SimulationEngine.js')
const { generateWorld } = require(root + '/engine/mapGenerator.js')
const { isValidWorld } = require(root + '/storage/validateWorld.js')
const { smolRanker } = require(root + '/lab/model.js')
const { files } = require(root + '/lab/assets.js')
const folder = process.env.RESULTS
assert.ok(folder && process.argv[2], 'Indiquer le répertoire de résultats et le chemin du modèle local.')
const seeds = [
  { seed: 2403, layout: 'landscape', x: 114.5, y: 87.5 },
  { seed: 2404, layout: 'portrait', x: 81.5, y: 113.5 },
  { seed: 2405, layout: 'portrait', x: 84.5, y: 115.5 },
]

async function bytes(key) {
  const part = files[key]
  const path = key === 'wasm' ? require.resolve('onnxruntime-web/' + part.path) : resolve(process.argv[2], part.path)
  const data = await readFile(path)
  assert.equal(data.length, part.size)
  assert.equal(createHash('sha256').update(data).digest('hex'), part.sha)
  return data
}

async function start({ seed, layout, x, y }) {
  if (process.env.STARTS) return JSON.parse(await readFile(resolve(process.env.STARTS, seed + '-start.json'), 'utf8'))
  const area = generateWorld(seed, layout)
  const game = new SimulationEngine(area)
  game.setSpeed(0)
  assert.equal(area.humans.length, 3)
  assert.ok(game.usePower({ power: 'spawn_human', point: { x, y } }).ok)
  assert.ok(game.usePower({ power: 'illuminate', humanId: area.humans[0].id }).ok)
  return JSON.parse(JSON.stringify(area))
}

async function follow(scene, ranker) {
  const { seed } = scene
  const world = await start(scene)
  assert.ok(isValidWorld(world))
  assert.equal(world.seed, seed)
  assert.equal(world.elapsedSeconds, 0)
  const humans = [...world.humans]
  assert.deepEqual(humans.map(h => h.name), ['Kael', 'Naïa', 'Ayo', 'Asha'])
  assert.deepEqual(humans.filter(h => h.illuminatedAtAge !== undefined).map(h => h.name), ['Kael'])
  const file = resolve(folder, String(seed))
  writeFileSync(file + '-start.json', JSON.stringify(world), { flag: 'wx' })
  writeFileSync(file + '-steps.jsonl', '', { flag: 'wx' })
  const game = new SimulationEngine(world)
  const [kael] = humans
  const data = {
    seed, max: 4, births: 0, requests: [],
    founders: humans.map(h => ({
      name: h.name, x: h.x, y: h.y, n: 0, food: 0, water: 0, sleep: 0,
    })),
  }
  let job
  const detach = game.connectStrategy(kael.id, {
    mode: 'control',
    request(req, reply) {
      if (job) return false
      const row = { at: req.at, options: req.question.options.map(o => o.pursuit), initial: req.selected }
      job = { req, reply, row }
      data.requests.push(row)
      return true
    },
    resolve(result) {
      const row = data.requests.find(r => r.at === result.at)
      if (row) Object.assign(row, result)
    },
  })

  // No simulated time passes while calculating the scores in this control.
  async function answer() {
    if (!job) return
    const { row, req, reply } = job
    job = undefined
    row.scores = await ranker.evaluate(req.question)
    reply(row.scores)
  }

  try {
    game.setSpeed(0)
    game.prepareStrategy()
    await answer()
    game.setSpeed(1)
    const initialId = world.nextHumanId
    const prev = humans.map(h => [h.hunger, h.thirst, h.thought?.at])
    let living = humans.length
    while (living > 0) {
      if (!world.humans.includes(kael) && game.speed === 1) game.setSpeed(50)
      game.advance(0.05 / game.speed)
      if (job) await answer()
      data.max = Math.max(data.max, world.humans.length)
      data.births = world.nextHumanId - initialId
      for (const [j, h] of humans.entries()) {
        const row = data.founders[j]
        if (row.died !== undefined) continue
        const [hunger, thirst, at] = prev[j]
        if (h.hunger + 0.01 < hunger) row.food++
        if (h.thirst + 0.01 < thirst) row.water++
        if (h.activity === 'sleeping') row.sleep += 0.05
        if (h.thought && h.thought.at !== at) {
          const act = h.lastAction
          row.n++
          const record = [h.thought.at, h.name, h.x, h.y, h.health, 100 - h.hunger, 100 - h.thirst,
            h.energy, h.thermalLoad, h.thought.text, act?.kind, act?.state]
          appendFileSync(file + '-steps.jsonl', JSON.stringify(record) + '\n')
        }
        if (!world.humans.includes(h)) {
          const death = world.familyArchive.find(p => p.id === h.id)?.death
          assert.ok(death)
          row.died = death.at
          row.cause = death.cause
          row.reviews = h.consolidation?.episodes ?? 0
          living--
        }
        prev[j] = [h.hunger, h.thirst, h.thought?.at]
      }
    }
    assert.ok(isValidWorld(world))
  } finally {
    detach()
  }
  writeFileSync(file + '-end.json', JSON.stringify(world), { flag: 'wx' })
  writeFileSync(file + '-summary.json', JSON.stringify(data), { flag: 'wx' })
  console.log(JSON.stringify(data))
}

mkdirSync(folder, { recursive: true })
const ranker = await smolRanker(await bytes('weights'), JSON.parse(await bytes('vocab')),
  JSON.parse(await bytes('config')), new Uint8Array(await bytes('wasm')).buffer)
try {
  for (const scene of seeds) await follow(scene, ranker)
} finally {
  await ranker.release()
}
