// Run npm test in both versions, then provide the old compiled src/ directory.
// Only an in-memory IndexedDB is used. No browser save is opened or replaced.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'

const require = createRequire(import.meta.url)
function build(directory) {
  const root = resolve(directory)
  const { generateWorld } = require(root + '/engine/mapGenerator.js')
  const { SimulationEngine } = require(root + '/engine/SimulationEngine.js')
  const { WorldStorage } = require(root + '/storage/worldStorage.js')
  const { isValidWorld } = require(root + '/storage/validateWorld.js')
  return { generateWorld, SimulationEngine, WorldStorage, isValidWorld }
}

assert.ok(process.argv[2], 'Indiquer le répertoire src/ compilé de la version antérieure (0.21 à 0.23)')
const prior = build(process.argv[2])
const next = build('node_modules/.cache/human-to-god-tests/src')

async function crossVersion(seed, illuminate) {
  const slot = 'upgrade-test-' + seed
  const oldStore = new prior.WorldStorage(slot)
  const newStore = new next.WorldStorage(slot)
  const rollback = new prior.WorldStorage(slot)
  const previous = new prior.SimulationEngine(prior.generateWorld(seed, 'landscape'))
  if (illuminate) assert.ok(previous.usePower({ power: 'illuminate', humanId: previous.world.humans[0].id }).ok)
  previous.advance(2.5)
  try {
    await oldStore.load()
    await oldStore.save({ world: previous.world, clock: previous.clock })
    await oldStore.close()
    const original = await newStore.load()
    assert.ok(original && next.isValidWorld(original.world))
    assert.deepEqual(original.world.humans, previous.world.humans)
    assert.deepEqual(original.clock, previous.clock)
    // Older versions can have no project history, or one already learned in 0.23.
    assert.deepEqual(original.world.humans.map(h => h.projectMemory), previous.world.humans.map(h => h.projectMemory))
    assert.ok(original.world.humans.every(h => (h.sleepDebt ?? 0) === 0))
    if (previous.world.humans.every(h => !h.decisionTrail)) {
      assert.ok(original.world.humans.every(h => !h.planning && !h.consolidation && !h.decisionTrail))
    }
    const live = new next.SimulationEngine(original.world, undefined, original.clock)
    live.advance(47.5)
    assert.ok(live.world.humans.some(h => h.sleepDebt > 0 && h.sleepDebt <= 100))
    assert.ok(live.world.humans.some(h => h.decisionTrail?.length && h.planning?.rows.length))
    if (seed === 920) assert.ok(live.world.humans.some(h => h.consolidation?.episodes))
    await newStore.save({ world: live.world, clock: live.clock })
    const snapshot = await newStore.load()
    assert.deepEqual(snapshot.world.humans, live.world.humans)
    assert.deepEqual(snapshot.clock, live.clock)
    await newStore.close()
    const backup = await rollback.load()
    assert.ok(backup && prior.isValidWorld(backup.world))
    assert.deepEqual(backup.world.humans, live.world.humans)
    const older = new prior.SimulationEngine(backup.world, undefined, backup.clock)
    older.advance(2.5)
    await rollback.save({ world: older.world, clock: older.clock })
    await rollback.close()
    const upgraded = await newStore.load()
    assert.ok(upgraded && next.isValidWorld(upgraded.world))
    const resumed = new next.SimulationEngine(upgraded.world, undefined, upgraded.clock)
    resumed.advance(2.5)
    assert.ok(next.isValidWorld(resumed.world))
    console.log('Reprise et retour de version validés sur la carte', seed)
  } finally {
    await Promise.all([oldStore.close(), newStore.close(), rollback.close()])
    await deleteDB(slot)
  }
}

await crossVersion(920, false)
await crossVersion(1459, true)
