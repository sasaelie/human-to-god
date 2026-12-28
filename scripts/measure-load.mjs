// npm test compiles the engine. A batch is one simulated second, irrespective of the selected multiplier.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const dir = resolve(process.argv[2] ?? 'node_modules/.cache/human-to-god-tests/src')
function variant(name, source) {
  const { SimulationEngine } = require(source + '/engine/SimulationEngine.js')
  const { generateWorld } = require(source + '/engine/mapGenerator.js')
  return { name, SimulationEngine, generateWorld }
}
const variants = [variant('candidate', dir)]
if (process.argv[5]) variants.push(variant('reference', resolve(process.argv[5])))
if (process.env.REFERENCE_FIRST === '1') variants.reverse()
const speeds = process.env.SPEEDS?.split(',').map(Number) ?? [1, 10, 50]
assert.ok(speeds.every(speed => [1, 3, 10, 50].includes(speed)))
const pressure = process.env.CRITICAL_NEEDS === '1'
const timedTicks = process.env.TIMED_TICKS === '1'

function setup(count, { generateWorld, SimulationEngine }) {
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
  assert.ok(game.usePower({ power: 'illuminate', humanId: world.humans[0].id }).ok)
  if (pressure) world.humans.forEach((human, index) => {
    human[index % 2 ? 'thirst' : 'hunger'] = 95
  })
  return world
}
const duration = Number(process.argv[3] ?? 30)
const repeats = Number(process.argv[4] ?? 1)
assert.ok(Number.isSafeInteger(duration) && duration > 0 && Number.isSafeInteger(repeats) && repeats > 0)
function series(population, implementation) {
  const { SimulationEngine, name } = implementation
  const initial = setup(population, implementation)
  const samples = [], cpu = [], speedSeconds = [], tickSamples = []
  let reference
  const benchmark = (speed, warmup) => {
    const engine = new SimulationEngine(structuredClone(initial), undefined, undefined, JSON.parse(process.env.LEARNING || '{}'))
    engine.setSpeed(speed)
    let sum = 0
    for (let i = 0; i < (warmup ? 5 : duration); i++) {
      const usage = process.cpuUsage()
      const t = performance.now()
      let ticks = 0
      if (timedTicks) {
        for (let j = 0; j < 20; j++) {
          const start = performance.now()
          const count = engine.advance(1 / (20 * speed))
          if (!warmup) tickSamples.push(performance.now() - start)
          assert.equal(count, 1)
          ticks += count
        }
      } else ticks = engine.advance(1 / speed)
      const ms = performance.now() - t
      assert.equal(ticks, 20)
      if (!warmup) {
        const cost = process.cpuUsage(usage)
        cpu.push((cost.user + cost.system) / 1000)
        samples.push(ms)
      }
      sum += ms
    }
    if (!warmup) {
      speedSeconds.push({ speed, ms: Math.round(sum), people: engine.world.humans.length })
      reference ??= engine.world
      assert.deepEqual(engine.world, reference, 'same simulated duration must yield the same world')
    }
  }
  const report = () => {
    samples.sort((a,b) => a - b)
    cpu.sort((a,b) => a - b)
    tickSamples.sort((a,b) => a - b)
    const at = (p, values = samples) => +values[Math.ceil(p * values.length) - 1].toFixed(2)
    console.log(JSON.stringify({ name, population, duration, repeats, p50: at(0.5), p95: at(0.95),
      ...(pressure && { criticalNeeds: true }),
      ...(timedTicks && { ticks: tickSamples.length, tickP50: at(0.5, tickSamples), tickP95: at(0.95, tickSamples),
        tickP99: at(0.99, tickSamples) }),
      cpuP95: at(0.95, cpu), simulatedSecondsPerWallSecond: +(samples.length * 1000 / samples.reduce((a,b) => a+b, 0)).toFixed(2),
      rawCognitionBytes: Buffer.byteLength(JSON.stringify(reference.humans.map(({ decisionTrail, passages, planning, consolidation }) =>
        ({ decisionTrail, passages, planning, consolidation })))),
      speedSeconds }))
  }
  return { initial, benchmark, report, finalWorld: () => reference }
}

const populations = process.env.POPULATIONS?.split(',').map(Number) ?? [1, 25, 100]
for (const population of populations) {
  assert.ok(Number.isSafeInteger(population) && population > 0)
  const group = variants.map(implementation => series(population, implementation))
  for (const run of group) {
    assert.deepEqual(run.initial, group[0].initial, 'same starting world required')
    run.benchmark(speeds[0], true)
  }
  // Alternate which version runs first to distribute warmup and host load across both.
  for (let pass = 0; pass < repeats; pass++) for (const speed of speeds) {
    for (const run of group) run.benchmark(speed, false)
    group.reverse()
  }
  if (process.env.VERIFY_EQUIVALENCE === '1') {
    assert.equal(group.length, 2, 'two builds are required for an equivalence check')
    assert.deepEqual(group[0].finalWorld(), group[1].finalWorld(), 'the optimization changed the simulation')
  }
  for (const run of group) run.report()
}
