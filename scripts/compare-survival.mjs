import assert from 'node:assert/strict'
import { load, start } from './paired-world.mjs'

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
