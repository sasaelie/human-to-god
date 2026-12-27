// npm test compiles the engine. A batch is one simulated second, irrespective of the selected multiplier.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const dir = resolve(process.argv[2] ?? 'node_modules/.cache/human-to-god-tests/src')
const { SimulationEngine } = require(dir + '/engine/SimulationEngine.js')
const { generateWorld } = require(dir + '/engine/mapGenerator.js')

function setup(count) {
  const world = generateWorld(871)
  const game = new SimulationEngine(world)
  if (count < world.humans.length) world.humans.length = count
  for (let i = 0; world.humans.length < count && i < world.tiles.length; i++) {
    const cell = i * 307 % world.tiles.length
    if (world.tiles[cell].island !== 'main') continue
    const point = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
    game.usePower({ power: 'spawn_human', radius: 0, point })
  }
  assert.equal(world.humans.length, count)
  game.usePower({ power: 'illuminate', humanId: world.humans[0].id })
  return world
}
const duration = Number(process.argv[3] ?? 30)
const repeats = Number(process.argv[4] ?? 1)
for (const population of [1, 25, 100]) {
  const initial = setup(population)
  const samples = [], cpu = []
  const speedSeconds = []
  const benchmark = (speed, warmup) => {
    const engine = new SimulationEngine(structuredClone(initial), undefined, undefined, JSON.parse(process.env.LEARNING || '{}'))
    engine.setSpeed(speed)
    let sum = 0
    for (let i = 0; i < (warmup ? 5 : duration); i++) {
      const usage = process.cpuUsage()
      const t = performance.now()
      const ticks = engine.advance(1 / speed)
      const ms = performance.now() - t
      assert.equal(ticks, 20)
      if (!warmup) {
        const cost = process.cpuUsage(usage)
        cpu.push((cost.user + cost.system) / 1000)
        samples.push(ms)
      }
      sum += ms
    }
    if (!warmup) speedSeconds.push({ speed, ms: Math.round(sum), people: engine.world.humans.length })
    return engine.world
  }
  benchmark(1, true)
  let reference
  for (let pass = 0; pass < repeats; pass++) for (const speed of [1, 10, 50]) {
    const world = benchmark(speed, false)
    reference ??= world
    assert.deepEqual(world, reference, 'same simulated duration must yield the same world')
  }
  samples.sort((a,b) => a - b)
  cpu.sort((a,b) => a - b)
  const at = (p, values = samples) => +values[Math.ceil(p * values.length) - 1].toFixed(2)
  console.log(JSON.stringify({ population, duration, repeats, p50: at(0.5), p95: at(0.95),
    cpuP95: at(0.95, cpu), simulatedSecondsPerWallSecond: +(samples.length * 1000 / samples.reduce((a,b) => a+b, 0)).toFixed(2),
    rawCognitionBytes: Buffer.byteLength(JSON.stringify(reference.humans.map(({ decisionTrail, passages, planning, consolidation }) =>
      ({ decisionTrail, passages, planning, consolidation })))),
    speedSeconds }))
}
