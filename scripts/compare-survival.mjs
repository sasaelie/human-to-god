// Compare paired starts without a language model. Only the copy of the
// starting world crosses the version boundary. Never touch browser storage.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)

function load(folder) {
  const root = resolve(folder)
  const { generateWorld } = require(root + '/engine/mapGenerator.js')
  const { SimulationEngine } = require(root + '/engine/SimulationEngine.js')
  const { isValidWorld } = require(root + '/storage/validateWorld.js')
  return { generateWorld, SimulationEngine, isValidWorld }
}

function start(engine, seed, layout) {
  const world = engine.generateWorld(seed, layout)
  const game = new engine.SimulationEngine(world)
  assert.equal(world.humans.length, 3)
  const cx = world.humans.reduce((sum, h) => sum + h.x, 0) / 3
  const cy = world.humans.reduce((sum, h) => sum + h.y, 0) / 3
  const occupied = [...world.humans, ...world.animals, ...world.resources]
  let best = Infinity, point
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i]
    if (!tile.island || tile.freshwater || !['grass', 'forest', 'sand'].includes(tile.biome)) continue
    const x = i % world.width + 0.5, y = Math.floor(i / world.width) + 0.5
    const d = Math.hypot(x - cx, y - cy)
    if (d >= best || occupied.some(p => Math.hypot(x - p.x, y - p.y) < 3.61)) continue
    point = { x, y }
    best = d
  }
  assert.ok(point)
  assert.ok(game.usePower({ power: 'spawn_human', point }).ok)
  assert.ok(game.usePower({ power: 'illuminate', humanId: world.humans[0].id }).ok)
  assert.equal(world.humans.length, 4)
  assert.equal(world.humans.filter(h => h.illuminatedAtAge !== undefined).length, 1)
  return JSON.parse(JSON.stringify(world))
}

function follow(engine, beginning) {
  const world = structuredClone(beginning)
  assert.ok(engine.isValidWorld(world))
  const game = new engine.SimulationEngine(world)
  const founders = world.humans.map(h => h.id)
  const counts = new Map(founders.map(id => [id, { waits: 0, refused: 0 }]))
  const limit = 120
  for (let i = 0; i < limit; i++) {
    if (!world.humans.some(h => counts.has(h.id))) break
    game.advance(1)
    for (const h of world.humans) {
      const row = counts.get(h.id)
      if (!row) continue
      if (h.activity === 'idle' && (h.hunger >= 90 || h.thirst >= 90)) row.waits++
      if (h.lastAction?.kind === 'move' && h.lastAction.state === 'refused') row.refused++
    }
  }
  assert.ok(engine.isValidWorld(world))
  return {
    births: world.nextHumanId - beginning.nextHumanId,
    founders: founders.map(id => {
      const person = world.humans.find(h => h.id === id)
      const death = world.familyArchive?.find(p => p.id === id)?.death
      assert.ok(person || death)
      return { id, seconds: death?.at ?? limit, cause: death?.cause, health: person?.health ?? 0,
        criticalWaitingSamples: counts.get(id).waits, refusedWalkSamples: counts.get(id).refused }
    }),
  }
}

assert.ok(process.argv[2], 'Indiquer le répertoire src/ compilé de la version de référence')
const before = load(process.argv[2])
const after = load(process.env.HTG_COMPILE ?? 'node_modules/.cache/human-to-god-tests/src')
const seeds = process.argv.length > 3 ? process.argv.slice(3).map(Number) : Array.from({ length: 12 }, (_, i) => 2601 + i)
for (const seed of seeds) {
  assert.ok(Number.isSafeInteger(seed) && seed > 0)
  const layout = seed % 2 ? 'landscape' : 'portrait'
  const state = start(before, seed, layout)
  process.stdout.write(JSON.stringify({ seed, layout, before: follow(before, state), after: follow(after, state) }) + '\n')
}
