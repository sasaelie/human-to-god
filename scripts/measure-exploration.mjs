// Run npm test first. Pass the compiled src/ directory of a reference build to compare versions.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

const require = createRequire(import.meta.url)
const compiled = resolve(process.argv[2] ?? 'node_modules/.cache/human-to-god-tests/src')
const { SimulationEngine } = require(compiled + '/engine/SimulationEngine.js')
const { NeuralLearningBrain } = require(compiled + '/engine/brain/NeuralLearningBrain.js')
const { generateWorld } = require(compiled + '/engine/mapGenerator.js')
const count = Number(process.argv[3] ?? 30)
const duration = Number(process.argv[4] ?? 60)
const startSeed = Number(process.argv[5] ?? 915)
const runs = []
for (let seed = startSeed; seed < startSeed + count; seed++) {
  const world = generateWorld(seed)
  const metrics = { seed, loops: 0, reversals: 0, stalls: 0, travelled: 0, explored: 0, surveys: 0, secondsAlive: 0,
    drinks: 0, meals: 0, deliveries: 0, deaths: 0 }
  const survey = new Map()
  class Reader extends NeuralLearningBrain {
    decide(view, random, report) {
      const decision = super.decide(view, random, report)
      if (!survey.has(view.id)) survey.set(view.id, { cells: new Set(), legs: [], search: [] })
      const { cells, legs, search } = survey.get(view.id)
      // Count newly observed tiles (the active field of vision only).
      const before = cells.size
      const nav = view.navigation
      if (nav) {
        const tiles = nav.ground ?? nav.cells
        for (let i = 0; i < tiles.length; i++) {
          const x = nav.left + i % nav.size, y = nav.top + Math.floor(i / nav.size)
          if (tiles[i] && tiles[i] !== 4) cells.add(x + y * world.width)
        }
      }
      metrics.explored += cells.size - before
      const action = view.lastAction
      if (action?.kind === 'contact' && action.consumption?.deltaThirst < 0) metrics.drinks++
      if (action?.kind === 'contact' && action.consumption?.deltaHunger < 0) metrics.meals++
      if (action?.kind === 'work' && action.state === 'performed' && action.action === 'buildHut') metrics.deliveries++
      if (action?.kind === 'move') metrics.travelled += action.distance
      const searching = decision.type === 'move' && decision.reason === 'explore'
      if (cells.size !== before || (action && action.kind !== 'move')) legs.length = 0
      // A repeated A-B-A-B at the same two tiles, including switches between needs.
      // This separate diagnostic can include a moving target, so count it independently.
      if (cells.size !== before || action?.kind !== 'move' || decision.type !== 'move' ||
          !['explore','approach','recall','seekMeal','examineMaterial'].includes(decision.reason)) search.length = 0
      else {
        const tile = Math.floor(view.x) + Math.floor(view.y) * world.width
        if (search.at(-1) !== tile) {
          if (search.length >= 3 && search.at(-2) === tile && search.at(-3) === search.at(-1)) metrics.reversals++
          search.push(tile)
          if (search.length > 3) search.shift()
        }
      }
      if (searching) {
        metrics.surveys++
        // Exclude backtracking to meet a need, return cargo, escape or discover fresh terrain.
        if (legs.length && action?.kind === 'move' && !action.distance) metrics.stalls++
        const tile = Math.floor(view.x) + Math.floor(view.y) * world.width
        if (legs.at(-1) !== tile) {
          if (legs.includes(tile)) metrics.loops++
          legs.push(tile)
          if (legs.length > 8) legs.shift()
        }
      } else legs.length = 0
      return decision
    }
  }
  const engine = new SimulationEngine(world, new Reader(), undefined, JSON.parse(process.env.LEARNING || '{}'))
  engine.usePower({ power: 'illuminate', humanId: world.humans[0].id })
  const begin = performance.now()
  for (let t = 0; t < duration; t++) {
    metrics.secondsAlive += world.humans.length
    engine.advance(1)
  }
  metrics.deaths = [...survey.keys()].filter(id => !world.humans.some(h => h.id === id)).length
  metrics.travelled = Math.round(metrics.travelled)
  metrics.wallMs = Math.round(performance.now() - begin)
  console.log(JSON.stringify(metrics))
  runs.push(metrics)
}
const totals = Object.fromEntries(Object.keys(runs[0]).map(field => [field, runs.reduce((n, r) => n + r[field], 0)]))
delete totals.seed
console.log(JSON.stringify({ count, duration, startSeed, ...totals, loopsPerLivingHour: 3600 * totals.loops / totals.secondsAlive }))
