import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { deleteDB, openDB } from 'idb'
import { MAX_LOCATION_SIGHTINGS, type LocationSighting } from '../src/engine/brain/resourceSightings'
import { archiveDeath } from '../src/engine/family'
import { generateWorld } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'
import { WorldStorage } from '../src/storage/worldStorage'
import type { World } from '../src/types/simulation'

const clock = { speed: 0, resumeSpeed: 3, remainder: 0.017 } as const

function saveSlot(t: TestContext) {
  const name = 'location-memory-' + t.name
  const writer = new WorldStorage(name), reader = new WorldStorage(name)
  t.after(async () => {
    await Promise.all([writer.close(), reader.close()])
    await deleteDB(name)
  })
  return { name, writer, reader }
}

async function seed017(name: string, world: World) {
  const { seed, width, height, tiles, islands, hydrologyVersion, familyArchive, ...simulation } = world
  const state = { version: 3, savedAt: 2000, simulatedThrough: 1500, remainingReplayMs: 1200,
    awaitingReplayChoice: true, simulation, archiveLength: familyArchive?.length, clock }
  const raw = await openDB(name, 1)
  try {
    const tx = raw.transaction('world', 'readwrite')
    await tx.store.put({ seed, width, height, tiles, islands, hydrologyVersion }, 'terrain')
    await tx.store.put(state, 'state')
    await tx.store.put(familyArchive, 0)
    await tx.store.put('17'.repeat(16), 'revision')
    await tx.done
    return state
  } finally { raw.close() }
}

test('la reprise de 0.17 conserve les indices et les vérifications exactes des deux profils', async t => {
  const { name, writer, reader } = saveSlot(t)
  await writer.load()
  const old = generateWorld(42091, 'portrait')
  old.elapsedSeconds = 48
  const [walker, illuminated, listener] = old.humans
  const wet = { x: walker.x + 1, y: walker.y }, berry = { x: walker.x, y: walker.y + 1 }
  walker.resourceSightings = [
    { ...wet, kind: 'fresh_water', seenAt: 10, directPathBlocked: true },
    { ...berry, kind: 'berry_safe', seenAt: 12, checkedEmptyAt: 24 },
    { x: walker.x + 2, y: walker.y, kind: 'salt_water', seenAt: 13 },
    { x: walker.x + 3, y: walker.y, kind: 'berry_toxic', seenAt: 25 },
  ]
  walker.exploration = { terrain: [{ x: 2, y: 2, land: [1, 0], seen: [1, 0] }], visits: [{ x: walker.x, y: walker.y, at: 9 }] }
  const oldWater = { x: illuminated.x + 1, y: illuminated.y }, oldFood = { x: illuminated.x, y: illuminated.y + 1 }
  const unknownFood = { x: illuminated.x + 2, y: illuminated.y + 1 }
  illuminated.illuminatedAtAge = illuminated.age
  illuminated.resourceSightings = [{ ...oldWater, kind: 'salt_water', seenAt: 30 }]
  illuminated.illuminationMind = {
    terrain: [{ x: 3, y: 3, land: [1, 0], seen: [3, 0] }],
    landmarks: [{ ...oldWater, kind: 'water', at: 36 }, { ...oldFood, kind: 'food', at: 20 }],
    checkedSites: [{ ...oldFood, need: 'food', at: 37 }, { ...unknownFood, need: 'food', at: 40 }],
    survival: { need: 'water', since: 32, destination: oldWater, evidence: 'remembered',
      rejected: [{ ...oldFood, need: 'food', at: 41 }, { ...oldWater, need: 'water', at: 32 }] },
  }
  listener.spatialMemory.push({ ...oldWater, kind: 'water', timestamp: 30, strength: 0.8, source: 'reported' })
  archiveDeath(old, old.animals.pop()!)
  const rawState = await seed017(name, old)

  const loaded = await writer.load()
  assert.ok(loaded)
  assert.equal(loaded.world.hydrologyVersion, old.hydrologyVersion)
  assert.deepEqual(loaded.world.tiles, old.tiles)
  assert.equal(loaded.world.randomState, old.randomState)
  assert.equal(loaded.world.elapsedSeconds, old.elapsedSeconds)
  assert.deepEqual(loaded.clock, clock)
  assert.equal(loaded.remainingReplayMs, 1200)
  assert.equal(loaded.awaitingReplayChoice, true)
  const [resumedWalker, resumedIlluminated, resumedListener] = loaded.world.humans
  assert.deepEqual(resumedWalker.exploration, walker.exploration)
  assert.deepEqual(resumedWalker.locationSightings, [
    { ...walker.resourceSightings[3], family: 'food', lastPresentAt: 25 }, { ...walker.resourceSightings[1], family: 'food', lastPresentAt: 12 },
    { ...walker.resourceSightings[2], family: 'water', lastPresentAt: 13 }, { ...walker.resourceSightings[0], family: 'water', lastPresentAt: 10 },
  ])
  assert.deepEqual(resumedIlluminated.illuminationMind, illuminated.illuminationMind)
  assert.deepEqual(resumedIlluminated.locationSightings, [
    { ...oldFood, family: 'food', kind: 'berry_safe', seenAt: 20, lastPresentAt: 20, checkedEmptyAt: 41 },
    { ...oldWater, family: 'water', kind: 'fresh_water', seenAt: 36, lastPresentAt: 36 },
    { ...oldWater, family: 'water', kind: 'salt_water', seenAt: 30, lastPresentAt: 30 },
  ])
  assert.deepEqual(resumedListener.spatialMemory, listener.spatialMemory)
  assert.equal(resumedListener.locationSightings, undefined)
  const raw = await openDB(name, 1)
  try { assert.deepEqual(await raw.get('world', 'state'), rawState) } finally { raw.close() }

  const oldLocations = structuredClone(resumedWalker.locationSightings)
  const live = new SimulationEngine(loaded.world, undefined, loaded.clock)
  assert.ok(live.usePower({ power: 'illuminate', humanId: resumedWalker.id }).ok)
  assert.deepEqual(resumedWalker.locationSightings, oldLocations)
  assert.deepEqual(resumedWalker.illuminationMind?.terrain, walker.exploration.terrain)
  await writer.save(loaded)
  assert.deepEqual((await reader.load())?.world, loaded.world)
})

test('un atlas commun conserve les lieux vus des deux profils sans rétablir les indices écartés', async t => {
  const { writer, reader } = saveSlot(t)
  await writer.load()
  const world = generateWorld(913)
  world.elapsedSeconds = 16
  const [walker, illuminated] = world.humans
  walker.locationSightings = []
  walker.resourceSightings = [{ kind: 'fresh_water', x: walker.x, y: walker.y, seenAt: 1 }]
  illuminated.illuminatedAtAge = illuminated.age
  const position = { x: illuminated.x, y: illuminated.y }
  illuminated.locationSightings = [
    { ...position, family: 'material', kind: 'branch', form: 'loose', id: 'object-100', stock: 'present', stockKg: 0.25,
      seenAt: 9, lastPresentAt: 9, handledAt: 15 },
    { ...position, family: 'material', kind: 'stone', form: 'deposit', id: 'deposit-8', stock: 'depleted', stockKg: 0,
      seenAt: 11, checkedEmptyAt: 14 },
    { ...position, family: 'material', kind: 'meat', form: 'loose', id: 'object-101', stock: 'present', stockKg: 0.2,
      foodStage: 'cooked', seenAt: 11 },
    { ...position, family: 'shelter', kind: 'cave', id: 'cave-main', seenAt: 12 },
  ]
  illuminated.illuminationMind = { landmarks: [{ ...position, kind: 'food', at: 8 }] }
  const expected = structuredClone(world)
  const writing = writer.save({ world, clock })
  illuminated.locationSightings.pop()
  await writing
  const loaded = await reader.load()
  assert.ok(loaded)
  assert.deepEqual(loaded.world, expected)
  assert.deepEqual(loaded.clock, clock)
})

test('les deux profils enregistrent un objet vu par le moteur sans figer un contact temporaire', async t => {
  const { writer, reader } = saveSlot(t)
  await writer.load()
  const world = generateWorld(913)
  const cell = world.tiles.findIndex((tile, index) => tile.island === 'main' && tile.biome === 'grass' && !tile.freshwater &&
    index % world.width < world.width - 3 && [1, 2, 3].every(offset => {
      const step = world.tiles[index + offset]
      return step.island === 'main' && step.biome === 'grass' && !step.freshwater
    }))
  assert.ok(cell >= 0)
  const point = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
  const [walker, illuminated] = world.humans
  Object.assign(walker, point)
  Object.assign(illuminated, point)
  illuminated.illuminatedAtAge = illuminated.age
  world.objects = []
  for (let offset = 1; offset <= 3; offset++) world.tiles[cell + offset].elevation = world.tiles[cell].elevation
  const branch = depositMaterial(world, 'branch', { x: point.x + 2, y: point.y }, 0.3)
  assert.ok(branch)
  const engine = new SimulationEngine(world)
  engine.advance(0.05)
  for (const person of [walker, illuminated]) {
    const observed: LocationSighting | undefined = person.locationSightings?.find(site => site.family === 'material' && site.id === branch.id)
    assert.ok(observed)
    assert.equal(observed.kind, 'branch')
    assert.equal(observed.stockKg, 0.3)
    for (const transient of ['objectId', 'inReach', 'gestures', 'contact']) assert.equal(Object.hasOwn(observed, transient), false)
  }
  await writer.save({ world, clock: engine.clock })
  assert.deepEqual((await reader.load())?.world, world)
})

test('la sauvegarde valide les familles, les limites et le contenu historique de l’atlas', () => {
  const world = generateWorld(42091)
  const [walker] = world.humans
  world.elapsedSeconds = 20
  const { x, y } = walker
  const valid: LocationSighting = { x, y, family: 'material', kind: 'branch', id: 'object-102',
    form: 'loose', stock: 'present', stockKg: 0.3, seenAt: 12 }
  const withData = (locationSightings: unknown) => isValidWorld({
    ...world, humans: [{ ...walker, locationSightings }, ...world.humans.slice(1)],
  }, world.tiles)
  assert.ok(withData([valid, { x, y, family: 'water', kind: 'salt_water', seenAt: 14, directPathBlocked: true }]))
  for (const bad of [
    { ...valid, family: 'water' }, { ...valid, x: world.width }, { ...valid, id: '' },
    { ...valid, stock: 'absent' }, { ...valid, stockKg: -1 }, { ...valid, seenAt: 21 },
    { ...valid, checkedEmptyAt: 11 }, { ...valid, lastPresentAt: 13 }, { ...valid, directPathBlocked: false },
    { ...valid, handledAt: 21 }, { ...valid, family: 'water', kind: 'salt_water', handledAt: 10 }, { ...valid, foodStage: 'cooked' },
    { ...valid, inReach: true }, { ...valid, contact: { x, y } },
  ]) assert.equal(withData([bad]), false)
  assert.equal(withData(Array.from({ length: MAX_LOCATION_SIGHTINGS + 1 }, (_, index) => ({ ...valid, id: `object-${index + 200}` }))), false)
})
