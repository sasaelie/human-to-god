import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deleteDB, openDB } from 'idb'
import { generateWorld } from '../src/engine/mapGenerator'
import { InvalidSaveError, SaveConflictError, UnreadableSaveError, WorldStorage } from '../src/storage/worldStorage'

test('une écriture refusée peut être retentée en mémoire, avec protection des autres sauvegardes', async t => {
  const name = 'human-to-god-save-recovery'
  const writer = new WorldStorage(name)
  const other = new WorldStorage(name)
  t.after(async () => {
    await Promise.all([writer.close(), other.close()])
    await deleteDB(name)
  })
  await writer.load()
  const snapshot = { world: generateWorld(73), clock: { speed: 0, remainder: 0 } as const }
  await writer.save(snapshot)
  const human = snapshot.world.humans[0]
  human.health = -1
  await assert.rejects(writer.save(snapshot), error =>
    error instanceof InvalidSaveError && !(error instanceof UnreadableSaveError))
  const previous = await other.load()
  assert.ok(previous && previous.world.humans[0].health >= 0)
  human.health = 82
  await writer.save(snapshot)
  await assert.rejects(other.save(previous), SaveConflictError)
  assert.equal((await other.load())?.world.humans[0].health, 82)

  const raw = await openDB(name)
  await raw.put('world', { version: 999 }, 'state')
  raw.close()
  await assert.rejects(writer.load(), UnreadableSaveError)
  await assert.rejects(writer.save(snapshot), UnreadableSaveError)
})
