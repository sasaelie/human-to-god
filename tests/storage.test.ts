import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { IDBObjectStore as FakeObjectStore } from 'fake-indexeddb'
import { deleteDB, openDB } from 'idb'
import { TICK_SECONDS } from '../src/engine/constants'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'
import { InvalidSaveError, SaveConflictError, WorldStorage } from '../src/storage/worldStorage'

function database(t: TestContext, suffix = '') {
  const name = 'human-to-god-test-' + t.name + suffix
  const sessions: WorldStorage[] = []
  t.after(async () => {
    await Promise.all(sessions.map(session => session.close()))
    await deleteDB(name)
  })
  return {
    name,
    open() {
      const session = new WorldStorage(name)
      sessions.push(session)
      return session
    },
  }
}

test('recharger restitue exactement le monde, les savoirs, le hasard et la fraction de tick', async t => {
  const db = database(t)
  const writer = db.open()
  assert.equal(await writer.load(), null)
  const world = generateWorld(42091, 'portrait')
  const live = new SimulationEngine(world)
  const human = world.humans[0]
  assert.ok(live.usePower({ power: 'teach', humanId: human.id, kind: 'predator' }).ok)
  assert.ok(live.usePower({ power: 'spawn_food', point: human, radius: 1 }).ok)
  live.setSpeed(3)
  live.advance(0.41)
  assert.ok(live.clock.remainder > 0 && live.clock.remainder < TICK_SECONDS)
  const atSave = structuredClone({ world, clock: live.clock })
  const saving = writer.save({ world, clock: live.clock })
  // The UI need not pause while the IndexedDB transaction is completing.
  live.advance(0.031)
  const savedAt = await saving
  const read = await db.open().load()
  assert.ok(read)
  assert.equal(read.savedAt, savedAt)
  assert.deepEqual(read.clock, atSave.clock)
  assert.deepEqual(read.world, atSave.world)
  const replay = new SimulationEngine(read.world, undefined, read.clock)
  replay.advance(0.031)
  for (const dt of [0.007, 0.16, 1 / 60, 2.1]) {
    assert.equal(replay.advance(dt), live.advance(dt))
    assert.deepEqual(replay.clock, live.clock)
  }
  assert.deepEqual(replay.world, world)
})

test('une partie en pause retrouve son horloge et les interventions effectuées en pause', async t => {
  const db = database(t)
  const session = db.open()
  await session.load()
  const world = generateWorld(21)
  const live = new SimulationEngine(world)
  live.advance(TICK_SECONDS * 0.75)
  live.setSpeed(0)
  assert.ok(live.usePower({ power: 'spawn_human', point: world.humans[0], radius: 1 }).ok)
  await session.save({ world, clock: live.clock })
  const restored = await db.open().load()
  assert.ok(restored)
  const replay = new SimulationEngine(restored.world, undefined, restored.clock)
  assert.equal(replay.speed, 0)
  assert.equal(replay.advance(60), 0)
  assert.equal(replay.getStats().population, 4)
  replay.setSpeed(1)
  assert.equal(replay.advance(TICK_SECONDS * 0.25), 1)
})

test('une ancienne fenêtre ne peut écraser une sauvegarde plus récente ni annuler un reset', async t => {
  const db = database(t)
  const active = db.open(), stale = db.open()
  await active.load()
  await stale.load()
  const first = new SimulationEngine(generateWorld(17))
  const replacement = new SimulationEngine(generateWorld(18, 'portrait'))
  await active.save({ world: first.world, clock: first.clock })
  await assert.rejects(stale.save({ world: first.world, clock: first.clock }), SaveConflictError)
  const current = await stale.load()
  assert.ok(current)
  await active.reset({ world: replacement.world, clock: replacement.clock })
  await assert.rejects(stale.save(current), SaveConflictError)
  const final = await db.open().load()
  assert.ok(final)
  assert.deepEqual(final.world, replacement.world)
  assert.deepEqual(final.clock, replacement.clock)
})

test('dans un même onglet, un autosave concurrent ou périmé ne ressuscite jamais le monde précédent', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const old = new SimulationEngine(generateWorld(801))
  const fresh = new SimulationEngine(generateWorld(801))
  old.advance(4.01)
  const oldSnapshot = { world: old.world, clock: old.clock }
  const freshSnapshot = { world: fresh.world, clock: fresh.clock }
  const pendingSave = store.save(oldSnapshot)
  const pendingReset = store.reset(freshSnapshot)
  await Promise.all([pendingSave, pendingReset])
  await assert.rejects(store.save(oldSnapshot))
  const read = await db.open().load()
  assert.ok(read)
  assert.deepEqual(read.world, fresh.world)
  assert.deepEqual(read.clock, fresh.clock)
})

test('une défaillance transactionnelle pendant le reset conserve le dernier monde jouable', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const original = new SimulationEngine(generateWorld(51))
  original.advance(1.23)
  const snap = { world: original.world, clock: original.clock }
  await store.save(snap)
  const changed = new SimulationEngine(generateWorld(72, 'portrait'))
  const put = FakeObjectStore.prototype.put
  // Abort a real transaction while replacing its dynamic state and terrain.
  const failingWrite = t.mock.method(FakeObjectStore.prototype, 'put', function (
    this: IDBObjectStore, value: unknown, key?: IDBValidKey,
  ) {
    if (this.name === 'world' && key === 'terrain') this.transaction.abort()
    return put.call(this, value, key)
  })
  try {
    await assert.rejects(store.reset({ world: changed.world, clock: changed.clock }))
  } finally {
    failingWrite.mock.restore()
  }
  const read = await db.open().load()
  assert.ok(read)
  assert.deepEqual(read.world, original.world)
  assert.deepEqual(read.clock, original.clock)
  assert.ok(original.advance(1) > 0)
  await store.save({ world: original.world, clock: original.clock })
})

test('un enregistrement incomplet est signalé et ne peut être remplacé que par un reset explicite', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const original = new SimulationEngine(generateWorld(71))
  await writer.save({ world: original.world, clock: original.clock })
  const raw = await openDB(db.name, 1)
  try {
    await raw.delete('world', 'terrain')
  } finally {
    raw.close()
  }
  const session = db.open()
  await assert.rejects(session.load(), InvalidSaveError)
  const fresh = new SimulationEngine(generateWorld(91))
  const snapshot = { world: fresh.world, clock: fresh.clock }
  await assert.rejects(session.save(snapshot))
  await session.reset(snapshot)
  const repaired = await db.open().load()
  assert.ok(repaired)
  assert.deepEqual(repaired.world, fresh.world)
})

test('la réparation d’une révision manquante ou illisible ne réautorise aucun ancien onglet', async t => {
  for (const damage of ['missing', 'malformed'] as const) {
    const db = database(t, '-' + damage)
    const oldTab = db.open()
    await oldTab.load()
    const old = new SimulationEngine(generateWorld(701))
    const stale = { world: old.world, clock: old.clock }
    await oldTab.save(stale)

    const raw = await openDB(db.name, 1)
    try {
      if (damage === 'missing') await raw.delete('world', 'revision')
      else await raw.put('world', { incompatible: true }, 'revision')
    } finally {
      raw.close()
    }
    const repair = db.open()
    await assert.rejects(repair.load(), InvalidSaveError)
    const fresh = new SimulationEngine(generateWorld(702, 'portrait'))
    await repair.reset({ world: fresh.world, clock: fresh.clock })
    await assert.rejects(oldTab.save(stale), SaveConflictError)
    const restored = await db.open().load()
    assert.ok(restored)
    assert.deepEqual(restored.world, fresh.world)
  }
})

test('sans date de progression explicite, la sauvegarde conserve l’heure de capture', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const live = new SimulationEngine(generateWorld(456))
  const capturedAt = Date.UTC(2026, 1, 3, 12)
  let now = capturedAt
  t.mock.method(Date, 'now', () => now)
  const pending = writer.save({ world: live.world, clock: live.clock })
  now += 3_000
  const savedAt = await pending
  const loaded = await db.open().load()
  assert.ok(loaded)
  assert.equal(loaded.simulatedThrough, capturedAt)
  assert.equal(loaded.savedAt, savedAt)
  assert.equal(savedAt, now)
})

test('une sauvegarde en cours de rattrapage conserve le temps restant sans rejouer le temps traité', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const live = new SimulationEngine(generateWorld(521))
  const uninterrupted = new SimulationEngine(structuredClone(live.world))
  live.setSpeed(3)
  uninterrupted.setSpeed(3)
  const leftAt = Date.UTC(2026, 2, 10, 12)
  const deadline = leftAt + 12_000
  const checkpoint = leftAt + 4_000
  t.mock.method(Date, 'now', () => deadline)
  live.advance((checkpoint - leftAt) / 1000)
  await writer.save({ world: live.world, clock: live.clock, simulatedThrough: checkpoint })
  const saved = await db.open().load()
  assert.ok(saved)
  assert.equal(saved.savedAt, deadline)
  assert.equal(saved.simulatedThrough, checkpoint)
  const resumed = new SimulationEngine(saved.world, undefined, saved.clock)
  resumed.advance((deadline - saved.simulatedThrough) / 1000)
  uninterrupted.advance((deadline - leftAt) / 1000)
  assert.deepEqual(resumed.world, uninterrupted.world)
  assert.deepEqual(resumed.clock, uninterrupted.clock)
})

test('une ancienne partie reprend à savedAt et une date de progression invalide est signalée', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const live = new SimulationEngine(generateWorld(672))
  const snapshot = { world: live.world, clock: live.clock }
  const savedAt = await writer.save({ ...snapshot, simulatedThrough: 0 })
  await assert.rejects(writer.save({ ...snapshot, simulatedThrough: -1 }), InvalidSaveError)
  await assert.rejects(writer.reset({ ...snapshot, simulatedThrough: Number.MAX_SAFE_INTEGER }), InvalidSaveError)
  assert.equal((await db.open().load())?.simulatedThrough, 0)

  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object')
    Reflect.deleteProperty(state, 'simulatedThrough')
    await raw.put('world', state, 'state')
    const legacy = await db.open().load()
    assert.ok(legacy)
    assert.equal(legacy.simulatedThrough, savedAt)
    await raw.put('world', { ...state, simulatedThrough: null }, 'state')
    await assert.rejects(db.open().load(), InvalidSaveError)
  } finally {
    raw.close()
  }
})

test('un îlot peuplé et sa source survivent à la reprise d’une ancienne partie', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const initial = generateWorld(71)
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world: initial, clock })
  const raw = await openDB(db.name, 1)
  try {
    const terrain = await raw.get('world', 'terrain')
    delete terrain.hydrologyVersion
    for (const tile of terrain.tiles) delete tile.freshwater
    await raw.put('world', terrain, 'terrain')
    const state = await raw.get('world', 'state')
    for (const person of state.simulation.humans) {
      delete person.thirst
      delete person.waterKnowledge
    }
    await raw.put('world', state, 'state')
  } finally { raw.close() }

  const live = db.open()
  const loaded = await live.load()
  assert.ok(loaded)
  const { world } = loaded
  assert.equal(world.humans[0].thirst, 20)
  assert.deepEqual(world.humans[0].waterKnowledge?.fresh_water, { value: 0, confidence: 0 })
  assert.ok(world.tiles.some(tile => tile.freshwater === 'lake'))
  assert.deepEqual(world.humans.map(h => h.id), initial.humans.map(h => h.id))
  const engine = new SimulationEngine(world, undefined, clock)
  await live.save({ world, clock })
  assert.deepEqual((await db.open().load())?.world.tiles, world.tiles)
  const dry = world.tiles.findIndex(tile => tile.island === 'northwest' && tile.biome === 'grass' && !tile.freshwater)
  assert.ok(dry >= 0)
  const point = { x: dry % world.width + 0.5, y: Math.floor(dry / world.width) + 0.5 }
  const pending = live.save({ world, clock })
  const founder = engine.usePower({ power: 'spawn_human', point, radius: 1 })
  assert.ok(founder.ok && founder.humanId)
  assert.ok(engine.usePower({ power: 'spawn_spring', point, radius: 1 }).ok)
  assert.equal(engine.usePower({ power: 'spawn_spring', point, radius: 1 }).ok, false)
  const saved = live.save({ world, clock })
  await Promise.all([pending, saved])
  const restored = await db.open().load()
  assert.ok(restored)
  assert.equal(restored.clock.speed, 0)
  const resident = restored.world.humans.find(human => human.id === founder.humanId)
  assert.ok(resident)
  assert.deepEqual({ x: resident.x, y: resident.y }, point)
  assert.equal(restored.world.tiles[dry].freshwater, 'spring')
  assert.equal(restored.world.hydrologyVersion, world.hydrologyVersion)
})

test('une partie en pause retrouve un foyer, ses cendres, la météo, le panier et le journal', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const engine = new SimulationEngine(generateWorld(42))
  engine.setSpeed(0)
  const { world } = engine
  const cell = world.tiles.findIndex(tile => tile.biome === 'forest' && !tile.freshwater)
  assert.ok(cell >= 0)
  const point = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
  assert.ok(engine.usePower({ power: 'weather', mode: 'dry' }).ok)
  assert.ok(engine.usePower({ power: 'smite', point, radius: 0, terrainOnly: true }).ok)
  assert.ok(world.fires?.some(fire => fire.cell === cell))
  assert.ok(world.burnScars?.includes(cell))
  const human = world.humans[0]
  human.basket = { berry: 'berry_toxic' }
  human.craftKnowledge = { value: 0.55, confidence: 0.65 }
  human.barkGuard = true
  human.guardKnowledge = { value: 0.55, confidence: 0.65 }
  engine.usePower({ power: 'teach', humanId: human.id, kind: 'prey' })
  assert.ok(world.journal?.some(entry => entry.humanId === human.id && entry.category === 'divine'))
  await writer.save({ world, clock: engine.clock })
  const restored = await db.open().load()
  assert.ok(restored)
  assert.deepEqual(restored.world, world)
  const replay = new SimulationEngine(restored.world, undefined, restored.clock)
  assert.equal(replay.advance(60), 0)
  for (const simulation of [replay, engine]) {
    simulation.usePower({ power: 'weather', mode: 'wet' })
    simulation.setSpeed(3)
  }
  engine.advance(20)
  for (let frame = 0; frame < 200; frame++) replay.advance(0.1)
  assert.deepEqual(replay.world, world)
  assert.equal(world.fires?.length ?? 0, 0)
})

test('une sauvegarde en pause conserve chaque dépouille au stade et à la position de la capture', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(61)
  const { x, y } = world.humans[0]
  world.remains = [
    { species: 'human', sourceId: 'première-habitante', name: 'Élia', x: x + 0.125, y: y + 0.375, decay: 0.456789 },
    { species: 'rabbit', sourceId: 'ancien-lapin', x, y, decay: 0 },
    { species: 'deer', sourceId: 'ancien-cerf', x: x + 1, y, decay: 0.75 },
    { species: 'wolf', sourceId: 'ancien-loup', x, y: y - 1, decay: 0.999999 },
  ]
  const captured = structuredClone(world.remains)
  const clock = { speed: 0, remainder: TICK_SECONDS / 4 } as const
  const pending = writer.save({ world, clock })
  world.remains[0].decay = 0.8
  world.remains.pop()
  await pending

  const reader = db.open()
  const restored = await reader.load()
  assert.ok(restored)
  assert.deepEqual(restored.world.remains, captured)
  assert.deepEqual(restored.clock, clock)
  const replay = new SimulationEngine(restored.world, undefined, restored.clock)
  assert.equal(replay.advance(3600), 0)
  assert.deepEqual(replay.world.remains, captured)

  world.remains = captured
  const uninterrupted = new SimulationEngine(world, undefined, clock)
  for (const simulation of [replay, uninterrupted]) {
    simulation.setSpeed(3)
    simulation.advance(2.04)
  }
  await reader.save({ world: replay.world, clock: replay.clock })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.deepEqual(resumed.world.remains, uninterrupted.world.remains)
  assert.deepEqual(resumed.clock, uninterrupted.clock)
})

test('une ancienne sauvegarde sans dépouilles conserve son journal sans reconstituer des morts', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(62)
  world.journal = [{ at: 0, category: 'human', message: 'Élia est morte.', humanId: 'première-habitante' }]
  world.remains = []
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world, clock })
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object' && 'simulation' in state)
    assert.ok(state.simulation && typeof state.simulation === 'object')
    Reflect.deleteProperty(state.simulation, 'remains')
    await raw.put('world', state, 'state')
  } finally { raw.close() }
  const reader = db.open()
  const legacy = await reader.load()
  assert.ok(legacy)
  assert.deepEqual(legacy.world.remains ?? [], [])
  assert.deepEqual(legacy.world.journal, world.journal)
  legacy.world.remains = []
  await reader.save(legacy)
  assert.deepEqual((await db.open().load())?.world.remains, [])
})

test('une dépouille malformée est refusée avant écriture comme au chargement', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(63)
  const { x, y } = world.humans[0]
  const valid = { sourceId: 'ancien-cerf', species: 'deer', x, y, decay: 0.25 } as const
  const clock = { speed: 1, remainder: 0 } as const
  world.remains = [valid]
  await writer.save({ world, clock })
  const invalidFields = [
    { sourceId: '' }, { sourceId: world.animals[0].id }, { sourceId: `human-${world.nextHumanId}`, species: 'human' },
    { name: null }, { species: 'prey' }, { x: -0.5 }, { y: world.height },
    { decay: -0.1 }, { decay: 1 }, { decay: NaN },
  ]
  const invalidEntries = invalidFields.map(fields => [{ ...valid, ...fields }])
  for (const entries of [null, {}, [null], [valid, valid], ...invalidEntries]) {
    assert.equal(isValidWorld({ ...world, remains: entries }, world.tiles), false)
  }
  world.remains = [{ ...valid, decay: 1 }]
  await assert.rejects(writer.save({ world, clock }), InvalidSaveError)
  assert.deepEqual((await db.open().load())?.world.remains, [valid])

  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object' && 'simulation' in state)
    assert.ok(state.simulation && typeof state.simulation === 'object')
    await raw.put('world', { ...state, simulation: { ...state.simulation, remains: [{ ...valid, decay: Infinity }] } }, 'state')
  } finally { raw.close() }
  await assert.rejects(db.open().load(), InvalidSaveError)
})
