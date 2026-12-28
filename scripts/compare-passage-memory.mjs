// A/B comparison with no renderer, model or storage. Never call a second decision on
// the same brain. Each world gets its own agents and RNG, including the children.
import assert from 'node:assert/strict'
import { loadBrain, start } from './paired-world.mjs'

const observation = 120, horizon = 30
const needs = ['hunger', 'thirst']

function run(engine, initial, control = false) {
  const { NeuralLearningBrain, SimulationEngine, criticalNeed, tick, terrainCell } = engine
  const world = structuredClone(initial)
  assert.ok(engine.isValidWorld(world))
  const people = new Map()
  function observe(person, founder = false) {
    const row = { person, founder, seen: new Set(), trail: [], crises: {}, relief: [],
      surveys: 0, critical: 0, withMemory: 0, changed: 0 }
    people.set(person.id, row)
    return row
  }
  for (const person of world.humans) observe(person, true)
  const prefix = []
  class Reader extends NeuralLearningBrain {
    decide(view, random, report) {
      const decision = super.decide(view, random, report)
      const row = people.get(view.id)
      assert.ok(row)
      for (const need of needs) {
        if (view.time <= observation && view[need] >= criticalNeed) row.crises[need] ??= view.time
      }
      const nav = view.navigation
      if (nav) {
        const tiles = nav.ground ?? nav.cells
        for (let i = 0; i < tiles.length; i++) {
          if (tiles[i] === terrainCell.unseen || tiles[i] === terrainCell.outside) continue
          row.seen.add(nav.left + i % nav.size + (nav.top + Math.floor(i / nav.size)) * world.width)
        }
      }
      const critical = needs.filter(k => view[k] >= criticalNeed)
      if (decision.type === 'move' && decision.reason === 'explore') {
        row.surveys++
        if (critical.length) {
          row.critical++
          if (view.passageCounts) row.withMemory++
        }
        if (decision.recalledPassage) row.changed++
      }
      prefix.push({ id: view.id, time: view.time, x: view.x, y: view.y, critical,
        hunger: view.hunger, thirst: view.thirst, health: view.health, energy: view.energy,
        rng: world.randomState, seen: row.seen.size, decision })
      return decision
    }
  }
  const game = new SimulationEngine(world, new Reader(), undefined, control ? { survivalPassages: false } : {})
  game.setSpeed(50)
  while (world.elapsedSeconds < observation + horizon && world.humans.length) {
    const time = world.elapsedSeconds
    // Include a child before its first decision. A child can diverge before any founder.
    for (const h of world.humans) {
      const row = people.get(h.id) ?? observe(h)
      const x = Math.floor(h.x), y = Math.floor(h.y), last = row.trail.at(-1)
      if (x !== last?.x || y !== last?.y) row.trail.push({ time, x, y })
    }
    assert.equal(game.advance(tick / game.speed), 1)
    for (const { person: h, relief } of people.values()) {
      const act = h.lastAction
      if (act?.kind !== 'contact' || act.at !== time || !act.consumption) continue
      for (const k of needs) {
        const delta = k === 'hunger' ? act.consumption.deltaHunger : act.consumption.deltaThirst
        if (delta < 0 && h[k] < criticalNeed) relief.push({ at: time, need: k })
      }
    }
  }
  assert.ok(engine.isValidWorld(world))
  const rows = [...people].map(([id, { person, crises, relief, seen, trail, ...counts }]) => {
    const death = world.familyArchive?.find(p => p.id === id)?.death
    assert.ok(death || world.humans.includes(person))
    const solved = Object.entries(crises).filter(([need, at]) => relief.some(r =>
      r.need === need && at <= r.at && r.at <= at + horizon)).map(([need]) => need)
    return { id, crises, solved, relief, seen: seen.size, ...counts,
      lived: death?.at ?? world.elapsedSeconds, cause: death?.cause }
  })
  return { prefix, people, summary: { rows, births: world.nextHumanId - initial.nextHumanId } }
}

// Physical cell entries, including a turn between two decisions. Exclude stays and blocked orders.
function progress(trail, time) {
  const past = trail.filter(p => p.time <= time).slice(-17)
  const next = trail.filter(p => p.time > time && p.time <= time + horizon).slice(0, 8)
  const start = past.pop()
  let distance = 0, last = start, returns = 0
  for (const point of next) {
    if (past.some(p => p.x === point.x && p.y === point.y)) returns++
    distance += Math.hypot(point.x - last.x, point.y - last.y)
    last = point
  }
  const dx = last.x - start.x, dy = last.y - start.y
  const rear = past.at(-8)
  const length = rear ? Math.hypot(start.x - rear.x, start.y - rear.y) : 0
  return { steps: next.length, returns,
    straight: distance ? Math.hypot(dx, dy) / distance : undefined,
    forward: length && distance ? ((start.x - rear.x) * dx + (start.y - rear.y) * dy) / (length * distance) : undefined }
}

// Only the first diverging decision on each island has a guaranteed common history.
// Later differences can be indirect (including an altered order of RNG draws).
function firstChange(a, b) {
  const index = b.prefix.findIndex(r => r.decision.recalledPassage)
  if (index < 0) {
    assert.deepEqual(a.prefix, b.prefix)
    // The counters can become visible without changing the chosen action.
    const outcomes = run => run.summary.rows.map(({ withMemory, ...rest }) => rest)
    assert.deepEqual(outcomes(a), outcomes(b))
    assert.equal(a.summary.births, b.summary.births)
    return
  }
  assert.deepEqual(a.prefix.slice(0, index), b.prefix.slice(0, index))
  const { decision, ...start } = b.prefix[index]
  const { decision: control, ...other } = a.prefix[index]
  assert.deepEqual(start, other)
  assert.equal(control.reason, 'explore')
  assert.equal(decision.reason, 'explore')
  assert.notDeepEqual(control.direction, decision.direction)
  assert.ok(start.critical.length)
  const { id, time, critical } = start
  if (time > observation) return { id, time }
  function follow({ prefix, people, summary }) {
    const row = summary.rows.find(r => r.id === id)
    const last = prefix.findLast(r => r.id === id && r.time <= time + horizon)
    const solved = row.relief.some(r => critical.includes(r.need) && time <= r.at && r.at <= time + horizon)
    return { solved, discovered: last.seen - start.seen, alive: !row.cause || row.lived > time + horizon,
      ...progress(people.get(id).trail, time) }
  }
  return { id, time, critical, before: follow(a), after: follow(b) }
}

const after = loadBrain(process.env.HTG_COMPILE ?? 'node_modules/.cache/human-to-god-tests/src')
// With no reference build, disable only this intervention on a second instance of the same engine.
const control = !process.argv[2] || process.argv[2] === '--control'
const before = control ? after : loadBrain(process.argv[2])
const seeds = process.argv.length > 3 ? process.argv.slice(3).map(Number) : Array.from({ length: 64 }, (_, i) => 3001 + i)
for (const seed of seeds) {
  assert.ok(Number.isSafeInteger(seed) && seed > 0)
  const layout = seed % 2 ? 'landscape' : 'portrait'
  const state = start(before, seed, layout)
  const a = run(before, state, control), b = run(after, state)
  console.log(JSON.stringify({ seed, layout, first: firstChange(a, b), before: a.summary, after: b.summary }))
}
