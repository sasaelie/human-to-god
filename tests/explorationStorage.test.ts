import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { deleteDB, openDB } from 'idb'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { archiveDeath } from '../src/engine/family'
import { restoreLocationSightings } from '../src/engine/brain/legacyLocationMemory'
import { MAX_RESOURCE_SIGHTINGS, type ResourceSighting } from '../src/engine/brain/resourceSightings'
import { maxFailedSurveys, maxSurveySectors, ordinaryTerrainPatches, surveySectorSize } from '../src/engine/ordinaryExploration'
import { isValidWorld } from '../src/storage/validateWorld'
import { WorldStorage } from '../src/storage/worldStorage'
import type { World } from '../src/types/simulation'

const clock = { speed: 0, resumeSpeed: 3, remainder: 0.017 } as const

function saveSlot(t: TestContext) {
  const name = 'exploration-storage-' + t.name
  const writer = new WorldStorage(name), reader = new WorldStorage(name)
  t.after(async () => {
    await Promise.all([writer.close(), reader.close()])
    await deleteDB(name)
  })
  return { name, writer, reader }
}

function observations(world: World) {
  const { x, y } = world.humans[0]
  const px = Math.floor(x / 8), py = Math.floor(y / 8)
  const bit = (Math.floor(y) - 8 * py) * 8 + Math.floor(x) - 8 * px
  const seen: [number, number] = [0, 0]
  seen[bit >>> 5] = (1 << (bit % 32)) >>> 0
  const terrain = [{ x: px, y: py, seen, land: [...seen] as [number, number] }]
  const visits = [{ x, y, at: 5 }]
  const destination = { x: x + 2, y, progressAt: 6, remaining: 2 }
  const failed = [{ x, y: y + 2, at: 7 }]
  const resourceSightings: ResourceSighting[] = [
    { kind: 'fresh_water', x: x + 1, y, seenAt: 4, directPathBlocked: true },
    { kind: 'berry_safe', x, y: y + 3, seenAt: 3, checkedEmptyAt: 7 },
  ]
  return { exploration: { terrain, visits, destination, failed }, resourceSightings }
}

test('la reprise conserve une prospection en cours, une berge vue mais bloquée et un lieu vérifié puis vide', async t => {
  const { writer, reader } = saveSlot(t)
  await writer.load()
  const world = generateWorld(42091, 'portrait')
  world.elapsedSeconds = 8
  const [walker, illuminated] = world.humans
  const memory = observations(world)
  Object.assign(walker, memory)
  restoreLocationSightings(walker)
  illuminated.illuminatedAtAge = illuminated.age
  illuminated.illuminationMind = { terrain: structuredClone(memory.exploration.terrain) }
  archiveDeath(world, world.animals.pop()!)
  assert.ok(isValidWorld(world))

  const captured = structuredClone(world)
  const writing = writer.save({ world, clock })
  walker.exploration!.destination!.remaining = 12
  walker.resourceSightings![1].checkedEmptyAt = 8
  await writing
  const restored = await reader.load()
  assert.ok(restored)
  assert.deepEqual(restored.world, captured)
  assert.deepEqual(restored.clock, clock)

  const before = new SimulationEngine(captured, undefined, clock)
  const after = new SimulationEngine(restored.world, undefined, restored.clock)
  for (const engine of [before, after]) {
    engine.setSpeed(3)
    engine.advance(0.7)
    assert.ok(isValidWorld(engine.world))
  }
  assert.deepEqual(after.world, before.world)
  assert.deepEqual(after.clock, before.clock)
})

for (const version of [1, 2]) test(`une sauvegarde v${version} antérieure à la prospection reprend une mémoire vierge`, async t => {
  const { name, writer } = saveSlot(t)
  await writer.load()
  const old = generateWorld(42091)
  const { seed, width, height, tiles, islands, hydrologyVersion, ...simulation } = old
  if (version === 1) delete simulation.calendar
  const raw = await openDB(name, 1)
  try {
    const tx = raw.transaction('world', 'readwrite')
    await tx.store.put({ seed, width, height, tiles, islands, hydrologyVersion }, 'terrain')
    await tx.store.put({ version, savedAt: 2000, simulatedThrough: 1500, simulation, clock }, 'state')
    await tx.store.put('03'.repeat(16), 'revision')
    await tx.done
    const loaded = await writer.load()
    assert.ok(loaded)
    assert.equal(loaded.world.elapsedSeconds, old.elapsedSeconds)
    assert.equal(loaded.world.randomState, old.randomState)
    assert.deepEqual(loaded.clock, clock)
    assert.ok(loaded.world.humans.every(human => human.exploration === undefined && human.resourceSightings === undefined))
  } finally { raw.close() }
})

test('la validation refuse des limites, destinations et dates de prospection incohérentes', () => {
  const world = generateWorld(42091)
  world.elapsedSeconds = 8
  const { exploration: state, resourceSightings: sightings } = observations(world)
  const withData = (exploration: unknown, resourceSightings: unknown) => isValidWorld({
    ...world, humans: [{ ...world.humans[0], exploration, resourceSightings }, ...world.humans.slice(1)],
  }, world.tiles)
  assert.ok(withData(state, sightings))
  const border = { x: -1, y: 0, seen: [1 << 7, 0], land: [0, 0] }
  assert.ok(withData({ ...state, terrain: [border] }, sightings))
  assert.equal(withData({ ...state, terrain: [{ ...border, land: border.seen }] }, sightings), false)
  assert.equal(withData({ ...state, terrain: [{ ...border, seen: [1 << 6, 0] }] }, sightings), false)
  const patches = Array.from({ length: ordinaryTerrainPatches + 1 }, (_, x) => ({
    x: x % 10, y: Math.floor(x / 10), seen: [1, 0], land: [0, 0],
  }))
  const visits = Array.from({ length: maxSurveySectors + 1 }, (_, index) => ({
    x: index % 10 * surveySectorSize + 0.5, y: Math.floor(index / 10) * surveySectorSize + 0.5, at: 5,
  }))
  for (const exploration of [
    { ...state, terrain: patches }, { ...state, terrain: [{ ...state.terrain[0], land: [0xffffffff, 0] }] },
    { ...state, visits }, { ...state, visits: [state.visits[0], { ...state.visits[0], x: state.visits[0].x + 0.1 }] },
    { ...state, visits: [{ ...state.visits[0], x: world.width }] },
    { ...state, destination: { ...state.destination, remaining: -1 } }, { ...state, destination: { ...state.destination, x: -0.5 } },
    { ...state, failed: Array(maxFailedSurveys + 1).fill(state.failed[0]) }, { ...state, failed: [{ ...state.failed[0], at: 9 }] },
  ]) assert.equal(withData(exploration, sightings), false)
  for (const resourceSightings of [
    Array(MAX_RESOURCE_SIGHTINGS + 1).fill(sightings[0]), [{ ...sightings[0], x: world.width }],
    [{ ...sightings[0], kind: 'river' }], [{ ...sightings[0], seenAt: 9 }],
    [{ ...sightings[0], directPathBlocked: false }],
    [{ ...sightings[1], checkedEmptyAt: 2 }], [{ ...sightings[1], checkedEmptyAt: Infinity }],
  ]) assert.equal(withData(state, resourceSightings), false)
})
