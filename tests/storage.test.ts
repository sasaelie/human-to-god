import { requestMeeting } from './courtshipFixture'
import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { IDBObjectStore as FakeObjectStore } from 'fake-indexeddb'
import { deleteDB, openDB } from 'idb'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { TICK_SECONDS } from '../src/engine/constants'
import { elapsedAtWorldYear, worldYearsAt } from '../src/engine/time'
import { LEGACY_SECONDS_PER_YEAR, SECONDS_PER_YEAR } from '../src/engine/worldUnits'
import type { SimulationClock, World } from '../src/types/simulation'
import { applyDecision, learnFromExposure, senseContext } from '../src/engine/systems/interactionSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { readTeachingKnowledge, teachingKinds } from '../src/engine/teaching'
import { WorldTimeline } from '../src/engine/worldTimeline'
import { apparitionPerception } from '../src/engine/apparitionExperience'
import { placeApparition } from '../src/engine/divinePresence'
import { graze } from '../src/engine/animalSociety'
import { availableForage } from '../src/engine/forage'
import { forestTrees, inspectTree, plantTree, treeBranchSource } from '../src/engine/forest'
import { archiveDeath } from '../src/engine/family'
import { applyMaterialAction, availableBones, depositMaterial } from '../src/engine/materials'
import { leaveRemains, updateRemains } from '../src/engine/remains'
import { availableShrubFiber, canHarvestBerry, harvestBerry } from '../src/engine/systems/resourceSystem'
import { interceptBite, useTool } from '../src/engine/toolSystem'
import { igniteFromLightning } from '../src/engine/fireSystem'
import { worldCaves, refreshCaveResidents } from '../src/engine/caves'
import { isValidWorld } from '../src/storage/validateWorld'
import { InvalidSaveError, SaveConflictError, UnreadableSaveError, WorldStorage } from '../src/storage/worldStorage'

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

/** Recreate the released v1 envelope directly in IndexedDB, without running today's writer. */
async function seedLegacyClock(name: string, world: World, clock: SimulationClock): Promise<void> {
  const { seed, width, height, tiles, islands, hydrologyVersion, ...simulation } = world
  delete simulation.calendar
  const raw = await openDB(name, 1)
  try {
    const tx = raw.transaction('world', 'readwrite')
    await tx.store.put({ seed, width, height, tiles, islands, hydrologyVersion }, 'terrain')
    await tx.store.put({ version: 1, savedAt: 2000, simulatedThrough: 1500, remainingReplayMs: 1200,
      awaitingReplayChoice: true, simulation, clock }, 'state')
    await tx.store.put('01'.repeat(16), 'revision')
    await tx.done
  } finally { raw.close() }
}

test('un brassard brisé puis carbonisé se sauvegarde avec la masse et la provenance de ses fragments', async t => {
  const db = database(t), writer = db.open()
  await writer.load()
  const world = generateWorld(319)
  world.weatherControl = 'dry'
  world.objects = []
  const human = world.humans[0]
  const tree = forestTrees(world).find(candidate =>
    world.tiles[Math.floor(candidate.y) * world.width + Math.floor(candidate.x)]?.biome === 'forest' &&
    (treeBranchSource(world, candidate.id)?.availableKg ?? 0) >= 0.45)
  assert.ok(tree)
  Object.assign(human, { x: tree.x, y: tree.y })
  assert.ok(applyMaterialAction(world, human, { gesture: 'detach', targetId: tree.id, material: 'branch' })?.success)
  assert.ok(useTool(world, human, { type: 'makeGuard' }, () => 0))
  const guard = world.objects.find(item => item.location.tool === 'barkGuard')
  assert.ok(guard)
  assert.ok(interceptBite(world, human))
  const fragments = world.objects.filter(item => item.parts[0].fragmentOf === guard.id)
  assert.equal(fragments.length, 2)
  const masses = new Map(fragments.map(fragment => [fragment.id, fragment.parts[0].mass]))
  const engine = new SimulationEngine(world, { decide: () => ({ type: 'idle' }), learn: previous => ({ ...previous }) })
  await writer.save({ world, clock: engine.clock })
  assert.ok(igniteFromLightning(world, tree))
  engine.advance(12)
  for (const fragment of fragments) {
    const part = fragment.parts[0]
    assert.equal(part.kind, 'charcoal')
    assert.equal(part.sourceId, tree.id)
    assert.equal(part.fragmentOf, guard.id)
    assert.ok(Math.abs(part.mass - 0.18 * masses.get(fragment.id)!) < 1e-12)
  }
  await writer.save({ world, clock: engine.clock })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.deepEqual(resumed.world.objects?.filter(item => masses.has(item.id)), fragments)
})

test('un vêtement essayé juste avant la sauvegarde peut encore être associé au soulagement à la reprise', async t => {
  const db = database(t), writer = db.open()
  await writer.load()
  const world = generateWorld(319)
  const human = world.humans[0], deer = world.animals.splice(0, 1)[0]
  Object.assign(deer, { x: human.x, y: human.y })
  leaveRemains(world, deer)
  world.weatherControl = 'dry'
  human.thermalLoad = -60
  const brain = new NeuralLearningBrain()
  applyDecision(world, human, { type: 'takeHide', targetId: deer.id }, brain, () => 0)
  assert.ok(human.wornTrial)
  const weather = { weather: 'clear', season: 'winter', temperature: 0 } as const
  const clock = { speed: 0, remainder: 0 } as const
  updatePhysiology(world, TICK_SECONDS, () => 0.5, weather)
  world.elapsedSeconds += TICK_SECONDS
  assert.ok(!human.hideWarmth)
  await writer.save({ world, clock })
  const reader = db.open(), resumed = await reader.load()
  assert.ok(resumed)
  assert.deepEqual(resumed.world.humans[0].wornTrial, human.wornTrial)
  for (const island of [world, resumed.world]) {
    const wearer = island.humans[0]
    updatePhysiology(island, 1, () => 0.5, weather)
    island.elapsedSeconds++
    learnFromExposure(island, wearer, brain, senseContext(island, wearer, weather.temperature))
    assert.ok(wearer.hideWarmth && wearer.hideWarmth.confidence > 0)
    assert.equal(wearer.wornTrial?.learned, true)
  }
  assert.deepEqual(world.humans[0].hideWarmth, resumed.world.humans[0].hideWarmth)
  await reader.save({ world: resumed.world, clock })
  const learned = await db.open().load()
  assert.deepEqual(learned?.world.humans[0].hideWarmth, world.humans[0].hideWarmth)
})

test('une sauvegarde accepte le trajet direct d’un humain ordinaire vers une peau', async t => {
  const db = database(t), writer = db.open()
  await writer.load()
  const world = generateWorld(319)
  const human = world.humans[0]
  const point = { x: human.x + 2.7, y: human.y }
  const hide = depositMaterial(world, 'hide', point, 0.5)!
  hide.parts[0].species = 'rabbit'
  human.thermalLoad = -80
  applyDecision(world, human, { type: 'move', reason: 'seekHide', purpose: 'warmthTrial', targetId: hide.id,
    direction: { x: 1, y: 0 } }, new NeuralLearningBrain(), () => 0.99)
  assert.deepEqual(human.moveWaypoint, point)
  await writer.save({ world, clock: { speed: 0, remainder: 0 } })
  const resumed = await db.open().load()
  assert.deepEqual(resumed?.world.humans[0].moveWaypoint, point)
})

test('une personne illuminée de plus de deux siècles retrouve son don après reprise', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(931)
  const first = world.humans[0], witness = world.humans[1]
  first.age = 25
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: first.id }).ok)
  first.age = 230
  // A direct lesson from an earlier version still carries its own history.
  witness.belief = { source: 'revelation', confidence: 0.8 }
  await writer.save({ world, clock: { speed: 0, remainder: 0 } })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.equal(resumed.world.humans[0].age, 230)
  assert.equal(resumed.world.humans[0].illuminatedAtAge, 25)
  assert.equal(resumed.world.humans[1].illuminatedAtAge, undefined)
  assert.deepEqual(resumed.world.humans[0].language, first.language)
  for (const invalid of [
    { age: 24 }, { age: 286 }, { illuminatedAtAge: -1 }, { illuminatedAtAge: 100 },
    { shelterLesson: { materials: new Array<unknown>(2), relief: 0.6, confidence: 1, at: 0 } },
    { implementMemory: [{ parts: new Array<unknown>(2), value: 1, trials: 1 }] },
  ]) {
    assert.equal(isValidWorld({ ...world, humans: [{ ...first, ...invalid }, ...world.humans.slice(1)] }, world.tiles), false)
  }
})

test('une ancienne partie traverse un hiver et retrouve à la reprise la neige, les habitants et leurs acquis', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const legacy = generateWorld(91)
  legacy.elapsedSeconds = 43
  legacy.surfaceMoisture = 0.4
  legacy.weatherControl = 'wet'
  legacy.humans[0].knowledge.predator = { value: -0.75, confidence: 0.83 }
  const id = legacy.humans[0].id
  await seedLegacyClock(db.name, legacy, { speed: 0, remainder: 0 })
  const reader = db.open()
  const first = await reader.load()
  assert.ok(first)
  assert.deepEqual(first.world.humans[0].knowledge.predator, legacy.humans[0].knowledge.predator)
  const live = new SimulationEngine(first.world, undefined, first.clock)
  assert.equal(live.advance(86400), 0)
  live.setSpeed(1)
  live.advance(2)
  assert.ok(live.world.groundClimate?.snowCm.some(cm => cm > 0))
  const resident = live.world.humans.find(human => human.id === id)
  assert.ok(resident && (resident.thermalLoad ?? 0) < 0)
  live.setSpeed(0)
  await reader.save({ world: live.world, clock: live.clock })
  const saved = await db.open().load()
  assert.ok(saved)
  const restored = new SimulationEngine(saved.world, undefined, saved.clock)
  restored.advance(86400)
  assert.deepEqual(restored.world, live.world)
  for (const engine of [live, restored]) { engine.setSpeed(3); engine.advance(1.75) }
  assert.deepEqual(restored.world, live.world)
})

test('la reprise rejoue une seule fois les impacts et les cases inondées après une interruption', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(376)
  const live = new SimulationEngine(world)
  const center = world.tiles.findIndex((tile, cell) => tile.biome === 'shallow_water' &&
    world.tiles[cell + 1]?.biome === 'sand' && cell % world.width < world.width - 1)
  assert.ok(center >= 0)
  const coast = { x: center % world.width + 0.5, y: Math.floor(center / world.width) + 0.5 }
  const land = { x: world.humans[0].x, y: world.humans[0].y }
  assert.ok(live.usePower({ power: 'asteroid', point: land, radius: 1, charge: 1 }).ok)
  assert.ok(live.usePower({ power: 'tsunami', point: coast, radius: 1, charge: 1 }).ok)
  live.advance(0.39)
  assert.equal(world.fallingAsteroids?.length, 1)
  assert.ok(world.tsunamis?.[0] && world.tsunamis[0].step > 0 && world.tsunamis[0].visited.length > 1)
  assert.ok(world.waveGround?.cells.length, 'la vague a détrempé les terres du rivage avant la sauvegarde')
  const animal = world.animals[0]
  animal.health = 42.5
  live.setSpeed(0)
  await store.save({ world, clock: live.clock })
  const reader = db.open()
  const saved = await reader.load()
  assert.ok(saved)
  const replay = new SimulationEngine(saved.world, undefined, saved.clock)
  assert.equal(replay.advance(30_000), 0)
  assert.deepEqual(replay.world, world)
  for (const engine of [live, replay]) {
    engine.setSpeed(1)
    engine.advance(1.37)
    assert.equal(engine.world.fallingAsteroids?.length ?? 0, 0)
    assert.equal(engine.world.craters?.length, 1)
    assert.equal(engine.world.craters[0].radius, 9)
  }
  assert.deepEqual(replay.world, world)
  assert.deepEqual(replay.clock, live.clock)
  await reader.save({ world: replay.world, clock: replay.clock })
  const afterImpactStore = db.open()
  const afterImpact = await afterImpactStore.load()
  assert.ok(afterImpact)
  const resumeAgain = new SimulationEngine(afterImpact.world, undefined, afterImpact.clock)
  for (const engine of [live, resumeAgain]) engine.advance(10)
  assert.ok((resumeAgain.world.tsunamis?.[0].step ?? 0) > 40)
  assert.deepEqual(resumeAgain.world, world)
  await afterImpactStore.save({ world: resumeAgain.world, clock: resumeAgain.clock })
  const savedFront = await db.open().load()
  assert.ok(savedFront)
  const lastStretch = new SimulationEngine(savedFront.world, undefined, savedFront.clock)
  for (const engine of [live, lastStretch]) engine.advance(5)
  assert.equal(lastStretch.world.tsunamis?.length ?? 0, 0)
  assert.deepEqual(lastStretch.world, world)
})

test('une apparition et ses témoins reprennent avant puis après son expiration sans recréer de visite', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(377)
  const human = world.humans[0]
  const origin = { x: human.x, y: human.y }
  const guide = placeApparition(world, 'angel', origin, { x: human.x + 0.2, y: human.y })
  const fright = placeApparition(world, 'dread', origin)
  assert.ok(guide.ok && fright.ok)
  const observed = apparitionPerception(world, human, true)
  assert.equal(observed?.guide?.sourceId, guide.apparitionId)
  assert.equal(observed?.fright?.sourceId, fright.apparitionId)
  // Start one tick before expiry, retaining the observations made at the start of the visit.
  const expiresAt = world.apparitions?.[0].expiresAt
  assert.ok(expiresAt)
  world.elapsedSeconds = expiresAt - TICK_SECONDS
  const live = new SimulationEngine(world, undefined, { speed: 0, resumeSpeed: 3, remainder: 0 })
  await store.save({ world, clock: live.clock })
  const reader = db.open()
  const saved = await reader.load()
  assert.ok(saved)
  const replay = new SimulationEngine(saved.world, undefined, saved.clock)
  assert.deepEqual(replay.world, world)
  assert.equal(replay.advance(40_000), 0)
  for (const engine of [live, replay]) {
    engine.setSpeed(1)
    engine.advance(2 * TICK_SECONDS)
  }
  assert.deepEqual(replay.world, world)
  assert.equal(replay.world.apparitions?.length ?? 0, 0)
  await reader.save({ world: replay.world, clock: replay.clock })
  const again = await db.open().load()
  assert.ok(again)
  assert.deepEqual(again.world, world)
  const witness = again.world.humans.find(candidate => candidate.id === human.id)
  assert.equal(witness?.apparitionMemory?.guide?.sourceId, guide.apparitionId)
  assert.equal(witness?.apparitionMemory?.fright?.sourceId, fright.apparitionId)
  const apparition = placeApparition(again.world, 'dread', origin)
  assert.ok(apparition.ok && apparition.apparitionId !== guide.apparitionId && apparition.apparitionId !== fright.apparitionId)
})

test('les anciennes îles sans catastrophe se chargent et une vague corrompue est refusée à la lecture', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(378)
  const clock = { speed: 0, remainder: 0 } as const
  await store.save({ world, clock })
  const previous = await db.open().load()
  assert.ok(previous)
  assert.deepEqual(previous.world, world)
  for (const field of ['tsunamis', 'fallingAsteroids', 'craters', 'apparitions', 'nextApparitionId']) {
    assert.ok(!Object.hasOwn(previous.world, field))
  }
  world.elapsedSeconds = 1
  const point = { x: 0.5, y: 0.5 }
  assert.equal(world.tiles[0].biome, 'deep_water')
  const wave = { ...point, charge: 0.75, startedAt: 0, step: 1, visited: [0, 1], front: [1] }
  const mark = { ...point, radius: 2, depth: 0.12 }
  const visitor = { ...point, id: 'apparition-2', kind: 'angel', appearedAt: 0, expiresAt: 250, destination: point }
  const memory = { ...point, sourceId: visitor.id, at: 0, response: 'noticed' }
  const valid = (fields: Record<string, unknown>) => isValidWorld({ ...world, ...fields }, world.tiles)
  assert.ok(valid({ tsunamis: [wave], craters: [mark], apparitions: [visitor], nextApparitionId: 3 }))
  const inlandCell = world.tiles.findIndex(tile => tile.biome === 'grass')
  const inland = { x: inlandCell % world.width + 0.5, y: Math.floor(inlandCell / world.width) + 0.5 }
  for (const change of [
    { fallingAsteroids: [{ ...wave, charge: Infinity }] }, { fallingAsteroids: [{ ...wave, startedAt: 2 }] },
    { tsunamis: [{ ...wave, visited: [1] }] }, { tsunamis: [{ ...wave, front: [2] }] },
    { tsunamis: [{ ...wave, visited: [0, 10], front: [10] }] }, { tsunamis: [{ ...wave, startedAt: 1 }] },
    { tsunamis: [{ ...wave, visited: [0, 1, 1] }] }, { tsunamis: [{ ...wave, front: [1, 1] }] },
    { tsunamis: [{ ...wave, front: [] }] }, { tsunamis: [{ ...wave, visited: [0, world.tiles.length] }] },
    { tsunamis: [{ ...wave, step: 41 }] }, { tsunamis: [{ ...wave, ...inland, visited: [inlandCell], front: [inlandCell] }] },
    { craters: [mark, mark] }, { craters: [{ ...mark, depth: 0.55 }] }, { craters: [{ ...mark, x: 0.25 }] },
    { apparitions: [visitor, visitor] }, { apparitions: [{ ...visitor, kind: 'dread' }] },
    { apparitions: [{ ...visitor, appearedAt: 2, expiresAt: 252 }] }, { apparitions: [{ ...visitor, expiresAt: 249 }] },
    { apparitions: [visitor], nextApparitionId: 2 }, { apparitions: [{ ...visitor, destination: { x: world.width, y: 0 } }] },
    { humans: [{ ...world.humans[0], apparitionMemory: { guide: { ...memory, x: -1 } } }] },
    { humans: [{ ...world.humans[0], apparitionMemory: { guide: { ...memory, response: 'invented' } } }] },
    { humans: [{ ...world.humans[0], apparitionMemory: { fright: { ...memory, strength: 1.5 } } }] },
    { animals: [{ ...world.animals[0], health: 0 }] }, { animals: [{ ...world.animals[0], health: 100.1 }] },
  ]) assert.equal(valid(change), false)
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object' && 'simulation' in state)
    assert.ok(state.simulation && typeof state.simulation === 'object')
    await raw.put('world', { ...state, simulation: { ...state.simulation, tsunamis: [{ ...wave, front: [3] }] } }, 'state')
  } finally { raw.close() }
  await assert.rejects(db.open().load(), InvalidSaveError)
})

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

test('les leçons et l’humidité se conservent et la pluie agit aussi pendant une absence', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const live = new SimulationEngine(generateWorld(97))
  const student = live.world.humans[0]
  live.setSpeed(0)
  for (const kind of teachingKinds) {
    assert.ok(live.usePower({ power: 'teach', humanId: student.id, kind }).ok)
  }
  assert.ok(live.usePower({ power: 'weather', mode: 'wet' }).ok)
  student.wetness = 17.5
  const start = Date.UTC(2026, 11, 1)
  await writer.save({ world: live.world, clock: live.clock, simulatedThrough: start })
  const saved = await db.open().load()
  assert.ok(saved)
  const replay = new SimulationEngine(saved.world, undefined, saved.clock)
  const timeline = new WorldTimeline(replay, saved.simulatedThrough)
  timeline.advanceToward(start + 60_000)
  const learner = replay.world.humans[0]
  assert.equal(learner.wetness, 17.5)
  for (const kind of teachingKinds) {
    assert.equal(readTeachingKnowledge(learner, kind).confidence, 1)
  }
  assert.deepEqual(replay.world, live.world)

  live.setSpeed(3)
  replay.setSpeed(3)
  const target = timeline.simulatedThrough + 2_500
  live.advance(2.5)
  while (timeline.remaining(target) > 0) timeline.advanceToward(target)
  assert.ok((learner.wetness ?? 0) > 17.5)
  assert.deepEqual(replay.world, live.world)
})

test('une ancienne partie reprend à sec et une humidité hors limites est refusée', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(99)
  for (const human of world.humans) delete human.wetness
  const first = world.humans[0]
  const clock = { speed: 1, remainder: 0 } as const
  await writer.save({ world, clock })
  const saved = await db.open().load()
  assert.ok(saved)
  const baseline = structuredClone(world)
  for (const human of baseline.humans) human.wetness = 0
  const replay = new SimulationEngine(saved.world, undefined, saved.clock)
  const control = new SimulationEngine(baseline, undefined, clock)
  for (const engine of [replay, control]) {
    assert.ok(engine.usePower({ power: 'weather', mode: 'wet' }).ok)
    engine.advance(1)
  }
  assert.deepEqual(replay.world, control.world)
  for (const wetness of [0, 100]) {
    assert.ok(isValidWorld({ ...world, humans: [{ ...first, wetness }] }, world.tiles))
  }
  for (const wetness of [-1, 100.1, NaN, Infinity, null, '23']) {
    assert.equal(isValidWorld({ ...world, humans: [{ ...first, wetness }] }, world.tiles), false)
  }
})

test('la mémoire apprise et un repos en cours reprennent à l’identique, le nouveau-né reste novice', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(181)
  world.animals = []
  const [learner, partner] = world.humans
  const fruit = world.resources.find(plant => plant.kind === 'berry_safe' && plant.regrowthRemaining === 0)
  assert.ok(fruit)
  world.humans = [learner, partner]
  for (const adult of world.humans) {
    Object.assign(adult, { x: fruit.x, y: fruit.y, age: 24, health: 100, hunger: 25, energy: 75,
      reproductionCooldown: 0, nextDecisionAt: 1, nextSocialAt: 2 })
  }
  const brain = new NeuralLearningBrain()
  const live = new SimulationEngine(world, brain)
  assert.ok(!Object.hasOwn(learner, 'neuralMemory'))
  applyDecision(world, learner, { type: 'interact', targetId: fruit.id }, brain, () => 0.5)
  assert.equal(learner.hunger, 0)
  assert.ok(learner.neuralMemory && learner.neuralMemory.learned > 0)
  requestMeeting(world, learner, partner)
  live.advance(TICK_SECONDS)
  applyDecision(world, learner, { type: 'sleep' }, brain, () => 0.5)
  const child = world.humans.find(human => human.parentIds?.includes(learner.id))
  assert.ok(child)
  assert.equal(child.neuralMemory, undefined)
  assert.ok(learner.restStartContext)
  const initialMemory = structuredClone(learner.neuralMemory)
  const savedSleep = structuredClone(learner.restStartContext)
  await store.save({ world, clock: live.clock, simulatedThrough: 1_000 })
  const saved = await db.open().load()
  assert.ok(saved)
  const restored = saved.world.humans[0]
  assert.deepEqual(restored.neuralMemory, initialMemory)
  assert.deepEqual(restored.restStartContext, savedSleep)
  assert.equal(saved.world.humans.find(human => human.id === child.id)?.neuralMemory, undefined)

  const replay = new SimulationEngine(saved.world, undefined, saved.clock)
  const timeline = new WorldTimeline(replay, saved.simulatedThrough)
  live.advance(3)
  while (timeline.remaining(4_000) > 0) timeline.advanceToward(4_000)
  assert.ok(learner.neuralMemory.learned > initialMemory.learned)
  assert.deepEqual(replay.world, live.world)
  assert.deepEqual(replay.clock, live.clock)
})

test('les anciennes mémoires vides restent valides et les réseaux malformés sont refusés à la lecture', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(182)
  const person = world.humans[0]
  assert.ok(!Object.hasOwn(person, 'neuralMemory'))
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world, clock })
  const old = await db.open().load()
  assert.ok(old)
  assert.equal(old.world.humans[0].neuralMemory, undefined)
  const berry = world.resources.find(plant => plant.kind === 'berry_safe')
  assert.ok(berry)
  Object.assign(person, { x: berry.x, y: berry.y, hunger: 50 })
  applyDecision(world, person, { type: 'interact', targetId: berry.id }, new NeuralLearningBrain(), () => 0.5)
  const good = person.neuralMemory
  assert.ok(good)
  const episode = good.recent[0]
  assert.ok(episode)
  const valid = (override: Record<string, unknown>) => isValidWorld({ ...world, humans: [{ ...person, ...override }] }, world.tiles)
  // Older saves recorded the reward and physiology without the place of the interaction.
  const { kind, reward, context } = episode
  assert.ok(valid({ neuralMemory: { ...good, recent: [{ kind, reward, context }] } }))
  for (const neuralMemory of [
    null, {}, { ...good, version: 2 }, { ...good, inputWeights: [] }, { ...good, learned: -1 },
    { ...good, inputWeights: good.inputWeights.map(() => NaN) }, { ...good, outputWeights: good.outputWeights.map(() => 1e30) },
    { ...good, recent: Array(9).fill(episode) }, { ...good, retained: Array(17).fill(episode) },
    { ...good, recent: [{ ...episode, kind: 'inconnu' }] }, { ...good, retained: [{ ...episode, reward: 2 }] },
    { ...good, recent: [{ ...episode, position: { x: world.width, y: 1 } }] },
    { ...good, retained: [{ ...episode, position: { x: 1, y: -0.5 } }] },
    { ...good, recent: [{ ...episode, context: { ...episode.context, time: world.elapsedSeconds + 1 } }] },
  ]) assert.equal(valid({ neuralMemory }), false)
  const sleep = { time: 0, hunger: 30, energy: 70, thirst: 14, wetness: 0, temperature: 12, canopyCover: 0.3 }
  for (const invalid of [{ time: 1 }, { energy: -1 }, { thirst: 150 }, { temperature: NaN }, { canopyCover: 2 }]) {
    assert.equal(valid({ restStartContext: { ...sleep, ...invalid } }), false)
  }
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object' && 'simulation' in state)
    assert.ok(state.simulation && typeof state.simulation === 'object' && 'humans' in state.simulation)
    assert.ok(Array.isArray(state.simulation.humans))
    Object.assign(state.simulation.humans[0], { neuralMemory: { ...good, outputWeights: [] } })
    await raw.put('world', state, 'state')
  } finally { raw.close() }
  await assert.rejects(db.open().load(), InvalidSaveError)
})

test('la reprise conserve chaque pièce portée, sa provenance, la saumure et les liens appris', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(319)
  const [carrier, witness] = world.humans
  carrier.hide = 'deer'
  const { x, y } = carrier
  world.objects = [{
    id: 'object-41', parts: [{ id: 'object-41', kind: 'fiber', mass: 0.1 },
      { id: 'object-39', kind: 'bone', mass: 0.3, sourceId: 'ancien-cerf', fragmentOf: 'object-7' }],
    location: { kind: 'carried', humanId: carrier.id }, wetness: 0.38, abrasion: 0.22,
  }, {
    id: 'object-42', parts: [{ id: 'object-42', kind: 'branch', mass: 0.4, heatExposure: 2 }],
    location: { kind: 'ground', x, y }, wetness: 0.4, abrasion: 0,
  }, {
    id: 'object-38', parts: [{ id: 'object-38', kind: 'hide', species: 'deer', mass: 0.6, sourceId: 'ancien-cerf' }],
    location: { kind: 'carried', humanId: carrier.id, worn: true }, wetness: 0.12, abrasion: 0,
  }]
  world.nextObjectId = 43
  world.brinePools = [{ id: 'brine-1', x, y, waterKg: 8, capacityKg: 12, dissolvedSaltKg: 1.4, runoffSaltKg: 0.2 }]
  world.emittedMatterKg = 0.15
  world.remains = [{ sourceId: 'ancien-cerf', species: 'deer', decay: 1, x, y, bonesTaken: 1 }]
  carrier.materialKnowledge = [{ gesture: 'join', material: 'fiber', otherMaterial: 'bone', change: 0.6,
    source: 'experience', value: 0.2, confidence: 0.35 }]
  witness.materialKnowledge = carrier.materialKnowledge.map(practice => ({ ...practice, source: 'testimony' }))
  world.humans[2].materialKnowledge = carrier.materialKnowledge.map(practice => ({ ...practice, source: 'observation' }))
  const wolf = { predatorId: 'ancien-loup', x, y, at: 0, strength: 0.8 }
  carrier.cooperation = { warning: { ...wolf, fromId: witness.id, confirmed: true }, ties: [{ id: witness.id, trust: 0.72 }],
    nextCallAt: 3, rally: { predatorId: wolf.predatorId, at: 0, leaderId: witness.id },
    lastFollow: { predatorId: wolf.predatorId, at: 0, leaderId: witness.id, hurt: true },
    displayKnowledge: { value: 0.1, confidence: 0.2 } }
  const clock = { speed: 0, resumeSpeed: 3, remainder: TICK_SECONDS / 2 } as const
  const reference = new SimulationEngine(structuredClone(world), undefined, clock)
  const writing = writer.save({ world, clock })
  world.objects[0].parts.pop()
  await writing
  const saved = await db.open().load()
  assert.ok(saved)
  const resumed = new SimulationEngine(saved.world, undefined, saved.clock)
  assert.deepEqual(resumed.world, reference.world)
  assert.equal(resumed.advance(10_000), 0)
  for (const engine of [reference, resumed]) {
    engine.setSpeed(engine.resumeSpeed)
    engine.advance(0.125)
  }
  assert.deepEqual(resumed.clock, reference.clock)
  assert.deepEqual(resumed.world, reference.world)
})

test('une ancienne île en pause conserve son histoire et ses matières n’apparaissent qu’à la reprise', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const legacy = generateWorld(320)
  delete legacy.objects
  delete legacy.nextObjectId
  delete legacy.brinePools
  delete legacy.emittedMatterKg
  legacy.humans[0].hide = 'deer'
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world: legacy, clock })
  const read = await db.open().load()
  assert.ok(read)
  assert.deepEqual(read.world, legacy)
  const resumed = new SimulationEngine(read.world, undefined, read.clock)
  assert.equal(resumed.advance(80), 0)
  assert.ok(!Object.hasOwn(resumed.world, 'objects'))
  const reference = new SimulationEngine(structuredClone(legacy))
  resumed.setSpeed(1)
  resumed.advance(TICK_SECONDS)
  reference.advance(TICK_SECONDS)
  assert.ok((resumed.world.objects?.length ?? 0) > 0)
  const ownerId = legacy.humans[0].id
  const worn = resumed.world.objects?.filter(object => object.location.kind === 'carried' &&
    object.location.humanId === ownerId && object.location.worn)
  assert.equal(worn?.length, 1)
  assert.equal(worn?.[0].parts[0].species, 'deer')
  assert.deepEqual(resumed.world, reference.world)
  resumed.world.objects = []
  for (const human of resumed.world.humans) delete human.hide
  resumed.world.brinePools = []
  resumed.advance(TICK_SECONDS)
  assert.deepEqual(resumed.world.objects, [])
  assert.deepEqual(resumed.world.brinePools, [])
})

test('la peau libérée en pause dans une ancienne partie survit à la sauvegarde avant le premier tick', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const old = generateWorld(319)
  delete old.objects
  delete old.nextObjectId
  delete old.brinePools
  const [victim, survivor] = old.humans
  victim.hide = 'wolf'
  survivor.hide = 'deer'
  const live = new SimulationEngine(old, undefined, { speed: 0, remainder: 0 })
  assert.ok(live.usePower({ power: 'smite', point: victim, radius: 0.1 }).ok)
  const before = structuredClone(live.world)
  assert.equal(before.materialStockPending, true)
  assert.equal(before.objects?.length, 1)
  assert.equal(before.objects[0].parts[0].species, 'wolf')
  assert.equal(before.objects[0].location.kind, 'ground')
  await store.save({ world: before, clock: live.clock })
  const saved = await db.open().load()
  assert.ok(saved)
  assert.deepEqual(saved.world, before)
  const replay = new SimulationEngine(saved.world, undefined, saved.clock)
  for (const engine of [live, replay]) {
    engine.setSpeed(1)
    engine.advance(TICK_SECONDS)
    assert.equal(engine.world.materialStockPending, undefined)
    assert.ok((engine.world.objects?.length ?? 0) > 2)
    const skins = engine.world.objects?.flatMap(object => object.parts).filter(part => part.kind === 'hide')
    assert.deepEqual(skins?.map(part => part.species).sort(), ['deer', 'wolf'])
  }
  assert.deepEqual(replay.world, live.world)
})

test('les doubles emplois de matière, porteurs absents et souvenirs incohérents sont refusés', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(321)
  const person = world.humans[0]
  const part = { id: 'object-1', kind: 'fiber', mass: 0.1 } as const
  const position = { x: person.x, y: person.y }
  const location = { kind: 'ground' as const, ...position }
  const carried = { kind: 'carried' as const, humanId: person.id }
  const object = { id: part.id, parts: [part], location, wetness: 0, abrasion: 0 }
  const objectsForHands = [1, 2, 3].map(n => {
    const id = `object-${n}`
    return { ...object, id, parts: [{ ...part, id }], location: carried }
  })
  const pool = { id: 'brine-1', ...position, capacityKg: 8, waterKg: 3, dissolvedSaltKg: 1 }
  const worldWith = (changes: Record<string, unknown>) => isValidWorld({ ...world, nextObjectId: 5, objects: [object], ...changes }, world.tiles)
  const garment = { ...object, id: 'object-4', parts: [{ ...part, id: 'object-4', kind: 'hide', species: 'rabbit' }],
    location: { ...carried, worn: true } }
  assert.ok(worldWith({ brinePools: [pool], objects: objectsForHands.slice(0, 2) }))
  assert.ok(worldWith({ brinePools: [{ ...pool, capacityKg: 100, waterKg: 100, dissolvedSaltKg: 36 }] }))
  assert.ok(worldWith({ humans: [{ ...person, hide: 'rabbit' }], objects: [...objectsForHands.slice(0, 2), garment] }))
  for (const changes of [
    { nextObjectId: 1 }, { nextObjectId: 3, objects: [{ ...object, parts: [part, { ...part, id: 'object-4' }] }] },
    { materialStockPending: false }, { materialStockPending: true, objects: undefined },
    { objects: [object, object] }, { objects: objectsForHands }, { objects: [{ ...object, parts: [] }] },
    { objects: [{ ...object, id: 'object-4' }] }, { objects: [{ ...object, parts: [part, part] }] },
    { objects: [{ ...object, location: { ...carried, humanId: 'humain-absent' } }] },
    { objects: [{ ...object, location: { ...location, x: -0.5 } }] },
    { humans: [{ ...person, hide: 'wolf' }], objects: [garment] },
    { humans: [{ ...person, hide: 'rabbit' }], objects: [{ ...garment, parts: [{ ...garment.parts[0], fragmentOf: 'object-1' }] }] },
    { objects: [{ ...object, location: { ...carried, worn: true } }] },
    ...[{ kind: 'acier' }, { mass: 0 }, { heatExposure: 5.1 }, { mass: Infinity }, { fragmentOf: 'no-id' }, { species: 'wolf' }].map(fields =>
      ({ objects: [{ ...object, parts: [{ ...part, ...fields }] }] })),
    { objects: [{ ...object, wetness: -0.1 }] }, { objects: [{ ...object, abrasion: NaN }] },
    { brinePools: [pool, pool] }, { brinePools: [{ ...pool, waterKg: 9 }] }, { brinePools: [{ ...pool, runoffSaltKg: -1 }] },
    { brinePools: [{ ...pool, dissolvedSaltKg: 36.1 }] },
    { emittedMatterKg: -0.1 }, { remains: [{ sourceId: 'lapin-ancien', ...position, species: 'rabbit', decay: 1, bonesTaken: 4 }] },
  ]) assert.equal(worldWith(changes), false)
  const practice = { gesture: 'join', material: 'fiber', otherMaterial: 'branch', value: 0, confidence: 0.3, source: 'experience', change: 0.5 }
  const warning = { predatorId: 'ancien-loup', ...position, at: 0, strength: 1, fromId: 'ancien-humain' }
  for (const fields of [
    { materialKnowledge: [practice, practice] }, { materialKnowledge: [{ ...practice, otherMaterial: undefined }] },
    { materialKnowledge: [{ ...practice, gesture: 'take' }] }, { materialKnowledge: [{ ...practice, source: 'divine' }] },
    { materialKnowledge: [{ ...practice, change: 1.01 }] }, { cooperation: { warning: { ...warning, at: 8 } } },
    { cooperation: { warning: { ...warning, fromId: person.id } } }, { cooperation: { ties: [{ id: person.id, trust: 0.5 }] } },
    { cooperation: { lastFollow: { predatorId: 'ancien-loup', leaderId: person.id, at: 0 } } },
    { cooperation: { displayKnowledge: { value: 2, confidence: 0.3 } } },
  ]) assert.equal(worldWith({ humans: [{ ...person, ...fields }] }), false)
  const clock = { speed: 0, remainder: 0 } as const
  world.objects = [object]
  world.nextObjectId = 5
  await store.save({ world, clock })
  world.objects.push(object)
  await assert.rejects(store.save({ world, clock }), InvalidSaveError)
  assert.deepEqual((await db.open().load())?.world.objects, [object])
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object' && 'simulation' in state)
    assert.ok(state.simulation && typeof state.simulation === 'object')
    await raw.put('world', { ...state, simulation: { ...state.simulation, objects: [object, object] } }, 'state')
  } finally { raw.close() }
  await assert.rejects(db.open().load(), InvalidSaveError)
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
  assert.equal(replay.resumeSpeed, 1)
  assert.equal(replay.advance(60), 0)
  assert.equal(replay.getStats().population, 4)
  replay.setSpeed(1)
  assert.equal(replay.advance(TICK_SECONDS * 0.25), 1)
})

test('une partie à ×50 conserve son âge et sa dernière vitesse après une pause et une reprise', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(21)
  const anniversary = elapsedAtWorldYear(world, 1)
  world.elapsedSeconds = anniversary - TICK_SECONDS
  const engine = new SimulationEngine(world)
  engine.setSpeed(50)
  engine.advance(TICK_SECONDS / 50)
  assert.equal(engine.getStats().ageYears, 1)
  await writer.save({ world: engine.world, clock: engine.clock })
  const running = await db.open().load()
  assert.ok(running)
  assert.equal(running.clock.speed, 50)
  engine.setSpeed(0)
  await writer.save({ world: engine.world, clock: engine.clock })
  const saved = await db.open().load()
  assert.ok(saved)
  const resumed = new SimulationEngine(saved.world, undefined, saved.clock)
  assert.equal(resumed.speed, 0)
  assert.equal(resumed.advance(86400), 0)
  assert.equal(resumed.getStats().ageYears, 1)
  assert.equal(resumed.resumeSpeed, 50)
  resumed.setSpeed(resumed.resumeSpeed)
  resumed.advance(1)
  assert.equal(resumed.getStats().ageYears, 1)
  assert.ok(Math.abs(resumed.world.elapsedSeconds - anniversary - 50) < 1e-8)
})

test('Continuer vérifie uniquement la révision de la partie déjà chargée et repère une sauvegarde concurrente', async t => {
  const db = database(t)
  const owner = db.open()
  await owner.load()
  assert.equal(await owner.isCurrent(), false)
  const engine = new SimulationEngine(generateWorld(208))
  await owner.save({ world: engine.world, clock: engine.clock })
  const other = db.open()
  const snapshot = await other.load()
  assert.ok(snapshot)
  const touched: IDBValidKey[] = []
  const get = FakeObjectStore.prototype.get
  const reads = t.mock.method(FakeObjectStore.prototype, 'get', function (this: IDBObjectStore, key: IDBValidKey) {
    touched.push(key)
    return get.call(this, key)
  })
  assert.ok(await other.isCurrent())
  assert.deepEqual(touched, ['revision'])
  reads.mock.restore()
  engine.advance(0.1)
  await owner.save({ world: engine.world, clock: engine.clock })
  assert.equal(await other.isCurrent(), false)
  const updated = await other.load()
  assert.ok(updated)
  assert.deepEqual(updated.world, engine.world)
  assert.ok(await other.isCurrent())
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

test('deux onglets retrouvent le même solde ancien sans modifier la partie ni prolonger son absence', async t => {
  const db = database(t)
  let now = Date.UTC(2026, 8, 24)
  t.mock.method(Date, 'now', () => now)
  const writer = db.open()
  await writer.load()
  const engine = new SimulationEngine(generateWorld(1625))
  engine.setSpeed(10)
  engine.advance(0.013)
  const through = now - 11_000
  await writer.save({ world: engine.world, clock: engine.clock, simulatedThrough: through })
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object')
    Reflect.deleteProperty(state, 'remainingReplayMs')
    Reflect.deleteProperty(state, 'awaitingReplayChoice')
    await raw.put('world', state, 'state')
    const revision: unknown = await raw.get('world', 'revision')
    const terrain: unknown = await raw.get('world', 'terrain')
    now += 1_000
    const [first, second] = [db.open(), db.open()]
    const [a, b] = await Promise.all([first.load(), second.load()])
    assert.ok(a && b)
    assert.equal(a.remainingReplayMs, 12_000)
    assert.equal(a.awaitingReplayChoice, true)
    assert.deepEqual(a.clock, engine.clock)
    assert.deepEqual(a, b)

    now += 7 * 86400_000
    const later = await db.open().load()
    assert.deepEqual(later, a)
    assert.deepEqual(await raw.get('world', 'state'), state)
    assert.deepEqual(await raw.get('world', 'terrain'), terrain)
    assert.equal(await raw.get('world', 'revision'), revision)

    await first.save({ ...a, remainingReplayMs: 8_000, awaitingReplayChoice: false })
    await assert.rejects(second.save({ ...b, remainingReplayMs: 0, awaitingReplayChoice: false }), SaveConflictError)
    const continued = await db.open().load()
    assert.equal(continued?.remainingReplayMs, 8_000)
    assert.equal(continued?.awaitingReplayChoice, false)
    const replacement = generateWorld(1626)
    await first.reset({ world: replacement, clock: engine.clock })
    const fresh = await db.open().load()
    assert.equal(fresh?.remainingReplayMs, 0)
    assert.equal(fresh?.world.seed, replacement.seed)
  } finally { raw.close() }
})

test('un échec pendant la migration ne touche pas à la sauvegarde et une ancienne pause ne crée aucun solde', async t => {
  const db = database(t)
  const session = db.open()
  await session.load()
  const world = generateWorld(1627)
  const snapshot = { world, clock: { speed: 3, remainder: 0.02 } as const, simulatedThrough: 1_000 }
  await session.save(snapshot)
  for (const invalid of [-1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(session.save({ ...snapshot, remainingReplayMs: invalid }), InvalidSaveError)
  }
  await assert.rejects(session.save({ ...snapshot, awaitingReplayChoice: true }), InvalidSaveError)
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object')
    Reflect.deleteProperty(state, 'remainingReplayMs')
    Reflect.deleteProperty(state, 'awaitingReplayChoice')
    await raw.put('world', state, 'state')
    const revision: unknown = await raw.get('world', 'revision')
    const put = FakeObjectStore.prototype.put
    const blocked = t.mock.method(FakeObjectStore.prototype, 'put', function (
      this: IDBObjectStore, value: unknown, key?: IDBValidKey,
    ) {
      if (key === 'legacyAbsence') this.transaction.abort()
      return put.call(this, value, key)
    })
    try { await assert.rejects(db.open().load()) }
    finally { blocked.mock.restore() }
    assert.deepEqual(await raw.get('world', 'state'), state)
    assert.equal(await raw.get('world', 'revision'), revision)
    assert.equal(await raw.get('world', 'legacyAbsence'), undefined)

    const pausedClock = { speed: 0, resumeSpeed: 3, remainder: 0.02 }
    await raw.put('world', { ...state, clock: pausedClock }, 'state')
    const paused = await db.open().load()
    assert.equal(paused?.remainingReplayMs, 0)
    assert.deepEqual(paused?.clock, pausedClock)
    assert.equal(await raw.get('world', 'legacyAbsence'), undefined)
    await raw.put('world', { ...state, remainingReplayMs: null }, 'state')
    await assert.rejects(db.open().load(), InvalidSaveError)
  } finally { raw.close() }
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

test('une ancienne sauvegarde conserve son journal et ses liens familiaux sans reconstituer des morts', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(62)
  world.journal = [{ at: 0, category: 'human', message: 'Élia est morte.', humanId: 'première-habitante' }]
  world.humans[0].parentIds = ['première-habitante', 'premier-habitant']
  world.humans[0].generation = world.maxGeneration = 2
  world.remains = []
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world, clock })
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object' && 'simulation' in state)
    assert.ok(state.simulation && typeof state.simulation === 'object')
    for (const key of ['remains', 'familyArchive']) Reflect.deleteProperty(state.simulation, key)
    assert.ok('animals' in state.simulation && Array.isArray(state.simulation.animals))
    for (const animal of state.simulation.animals) {
      for (const key of ['age', 'reproductionCooldown', 'parentIds', 'generation', 'breedingReserve', 'logs', 'signal', 'nextSignalAt']) {
        Reflect.deleteProperty(animal, key)
      }
    }
    assert.ok('humans' in state.simulation && Array.isArray(state.simulation.humans))
    for (const human of state.simulation.humans) {
      for (const key of ['belief', 'hide', 'hideKnowledge']) Reflect.deleteProperty(human, key)
    }
    await raw.put('world', state, 'state')
  } finally { raw.close() }
  const reader = db.open()
  const legacy = await reader.load()
  assert.ok(legacy)
  assert.deepEqual(legacy.world.remains ?? [], [])
  assert.deepEqual(legacy.world.journal, world.journal)
  assert.deepEqual(legacy.world.familyArchive ?? [], [])
  assert.deepEqual(legacy.world.humans[0].parentIds, world.humans[0].parentIds)
  assert.equal(legacy.world.humans[0].belief, undefined)
  assert.equal(legacy.world.humans[0].hide, undefined)
  assert.equal(legacy.world.animals[0].generation ?? 1, 1)
  assert.equal(legacy.world.animals[0].parentIds ?? null, null)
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
    { decay: -0.1 }, { decay: 1.01 }, { decay: 1, species: 'human' }, { decay: NaN },
    { hideTaken: 'oui' }, { species: 'human', hideTaken: true },
  ]
  const invalidEntries = invalidFields.map(fields => [{ ...valid, ...fields }])
  for (const entries of [null, {}, [null], [valid, valid], ...invalidEntries]) {
    assert.equal(isValidWorld({ ...world, remains: entries }, world.tiles), false)
  }
  world.remains = [{ ...valid, species: 'human', decay: 1 }]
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

test('un squelette animal, une lignée éteinte, la croyance et la peau d’un humain survivent à la reprise', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(73)
  const wolf = world.animals.find(animal => animal.species === 'wolf')
  assert.ok(wolf)
  world.animals = world.animals.filter(animal => animal.species !== 'wolf')
  world.familyArchive = [
    { id: 'mère-louve', label: 'Louve', species: 'wolf', parentIds: null, generation: 1 },
    { id: 'père-loup', label: 'Loup', species: 'wolf', parentIds: null, generation: 1 },
    { id: wolf.id, label: 'Dernier loup', species: 'wolf', parentIds: ['mère-louve', 'père-loup'], generation: 2 },
  ]
  world.remains = [{ sourceId: wolf.id, species: 'wolf', decay: 1, hideTaken: true, x: wolf.x, y: wolf.y }]
  const human = world.humans[0]
  human.hide = 'wolf'
  human.hideKnowledge = { value: 0.6, confidence: 0.7 }
  human.belief = { source: 'testimony', confidence: 0.56, fromId: 'témoin-ancien', fromName: 'Élia' }
  world.humans[1].belief = { source: 'revelation', confidence: 0.8 }
  const deer = world.animals.find(animal => animal.species === 'deer')
  assert.ok(deer)
  deer.age = 2.75
  deer.generation = 2
  deer.parentIds = ['ancêtre-cerf', 'ancêtre-biche']
  deer.breedingReserve = 0.75
  deer.reproductionCooldown = 18.5
  deer.nextSignalAt = 8
  deer.logs = ['A entendu un cri.']
  deer.signal = { kind: 'alarm', fromId: 'animal-disparu', x: deer.x, y: deer.y, until: 7 }
  const captured = structuredClone(world)
  const clock = { speed: 0, remainder: TICK_SECONDS / 2 } as const
  const write = writer.save({ world, clock })
  world.familyArchive.pop()
  human.belief.confidence = 0.1
  await write

  const reader = db.open()
  const restored = await reader.load()
  assert.ok(restored)
  assert.deepEqual(restored.world, captured)
  const simulation = new SimulationEngine(restored.world, undefined, restored.clock)
  assert.equal(simulation.advance(300), 0)
  assert.deepEqual(simulation.world.remains, captured.remains)
  simulation.setSpeed(3)
  simulation.advance(2.5)
  await reader.save({ world: simulation.world, clock: simulation.clock })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.deepEqual(resumed.world.familyArchive, captured.familyArchive)
  assert.deepEqual(resumed.world.remains?.find(body => body.sourceId === wolf.id), captured.remains?.[0])
  assert.equal(resumed.world.humans.find(candidate => candidate.id === human.id)?.hide, 'wolf')
  assert.deepEqual(resumed.clock, simulation.clock)
})

test('bouquetin, castor et renard conservent une seule dépouille, une seule peau et un stock d’os fini', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(93)
  const living = [{ kind: 'prey', species: 'ibex' }, { kind: 'prey', species: 'beaver' },
    { kind: 'predator', species: 'fox' }] as const
  for (const [index, animal] of living.entries()) {
    const human = world.humans[index]
    world.animals.push({ ...animal, x: human.x, y: human.y, id: `faune-${animal.species}`,
      generation: 2, parentIds: [`mère-${animal.species}`, `père-${animal.species}`] })
  }
  const clock = { speed: 0, remainder: TICK_SECONDS / 2 } as const
  await store.save({ world, clock })
  const reader = db.open()
  const read = await reader.load()
  assert.ok(read)
  assert.deepEqual(read.world, world)
  const live = new SimulationEngine(read.world, undefined, read.clock)
  for (const [index, { species }] of living.entries()) {
    const victim = live.world.animals.find(animal => animal.id === `faune-${species}`)
    assert.ok(victim)
    const strike = { power: 'smite', point: victim, radius: 1, targetId: victim.id } as const
    assert.ok(live.usePower(strike).ok)
    assert.equal(live.usePower(strike).ok, false)
    const survivor = live.world.humans[index]
    const request = { type: 'takeHide', targetId: victim.id } as const
    assert.ok(useTool(live.world, survivor, request, () => 0))
    assert.equal(useTool(live.world, survivor, request, () => 0), undefined)
    assert.equal(survivor.hide, species)
    assert.equal(live.world.familyArchive?.filter(person => person.id === victim.id).length, 1)
  }
  updateRemains(live.world, 200_000, 18)
  for (const [index, { species }] of living.entries()) {
    const human = live.world.humans[index]
    const sourceId = `faune-${species}`
    const body = live.world.remains?.find(body => body.sourceId === sourceId)
    assert.ok(body && body.hideTaken && body.decay === 1)
    const stock = availableBones(body)
    assert.ok(stock > 0)
    const removed = applyMaterialAction(live.world, human, { gesture: 'detach', targetId: sourceId })
    assert.ok(removed?.success)
    assert.equal(availableBones(body), stock - 1)
    const materials = live.world.objects?.flatMap(object => object.parts).filter(part => part.sourceId === sourceId)
    assert.deepEqual(materials?.map(part => part.kind).sort(), ['bone', 'hide'])
  }
  await reader.save({ world: live.world, clock: live.clock })
  const latest = await db.open().load()
  assert.ok(latest)
  const resumed = new SimulationEngine(latest.world, undefined, latest.clock)
  assert.equal(resumed.advance(500), 0)
  assert.deepEqual(resumed.world, live.world)
  for (const engine of [live, resumed]) {
    engine.setSpeed(1)
    engine.advance(1)
  }
  assert.deepEqual(resumed.world, live.world)
})

test('réouvrir la forêt conserve les réserves récoltées, les pièces obtenues et la famille des pins', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(42091)
  const bush = world.resources.find(plant => availableShrubFiber(world, plant) > 0)
  assert.ok(bush)
  const pines: string[] = []
  for (const [index, tile] of world.tiles.entries()) {
    if (tile.island !== 'main' || tile.biome !== 'grass' || tile.freshwater) continue
    const point = { x: index % world.width + 0.5, y: Math.floor(index / world.width) + 0.5 }
    const { id } = plantTree(world, point, 'pine', 'adult')
    if (id) pines.push(id)
    if (pines.length === 2) break
  }
  assert.equal(pines.length, 2)
  const tree = treeBranchSource(world, pines[0])
  assert.ok(tree)
  world.forestRecruits = [{ id: 'tree-young-7', species: 'pine', generation: 2, parentIds: [pines[0], pines[1]],
    x: tree.x + 0.2, y: tree.y, bornAt: 0 }]
  const human = world.humans[0]
  for (const target of [tree, bush]) {
    Object.assign(human, { x: target.x, y: target.y })
    const outcome = applyMaterialAction(world, human, { gesture: 'detach', targetId: target.id })
    assert.ok(outcome?.success)
    const object = world.objects?.find(item => item.location.kind === 'carried' &&
      item.location.humanId === human.id && item.parts[0].sourceId === target.id)
    assert.ok(object)
    assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: object.id })?.success)
  }
  const remainingWood = treeBranchSource(world, tree.id)?.availableKg ?? 0
  const remainingFiber = availableShrubFiber(world, bush)
  const meadow = world.tiles.findIndex(tile => tile.island === 'main' && tile.biome === 'grass' && !tile.freshwater)
  assert.ok(meadow >= 0)
  const grazer = world.animals.find(animal => animal.species === 'rabbit')
  assert.ok(grazer)
  Object.assign(grazer, { x: meadow % world.width + 0.5, y: Math.floor(meadow / world.width) + 0.5, breedingReserve: 0.1 })
  graze(world, grazer, 4)
  const grass = availableForage(world, grazer)
  assert.ok(grass < 1)
  assert.ok(remainingWood < tree.availableKg)
  assert.ok(bush.fiberReserveKg !== undefined && remainingFiber === bush.fiberReserveKg)
  const clock = { speed: 0, remainder: 0 } as const
  await store.save({ world, clock })
  const read = await db.open().load()
  assert.ok(read)
  const sim = new SimulationEngine(read.world, undefined, read.clock)
  assert.equal(sim.advance(30_000), 0)
  assert.deepEqual(sim.world, world)
  assert.equal(treeBranchSource(sim.world, tree.id)?.availableKg ?? 0, remainingWood)
  const savedBush = sim.world.resources.find(plant => plant.id === bush.id)
  assert.ok(savedBush)
  assert.equal(availableShrubFiber(sim.world, savedBush), remainingFiber)
  assert.equal(availableForage(sim.world, grazer), grass)
  assert.deepEqual(inspectTree(sim.world, 'tree-young-7')?.parentIds, pines)
  assert.ok(inspectTree(sim.world, pines[0])?.children.includes('tree-young-7'))
  assert.equal(forestTrees(world).length, forestTrees(sim.world).length)
  const nativeIds = (world.nativePines ?? []).map((_, index) => `tree-native-pine-${index + 1}`)
  assert.ok(nativeIds.length > 0)
  for (const id of nativeIds) {
    assert.equal(inspectTree(sim.world, id)?.species, 'pine')
    assert.deepEqual(inspectTree(sim.world, id), inspectTree(world, id))
  }
  const reference = new SimulationEngine(world, undefined, clock)
  for (const engine of [sim, reference]) { engine.setSpeed(1); engine.advance(1) }
  assert.deepEqual(sim.world, reference.world)
})

test('un panier historique plein et son brassard passent au sol à la mort puis changent de porteur après reprise', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(96)
  const [owner, heir] = world.humans
  const position = { x: owner.x, y: owner.y }
  Object.assign(heir, position)
  owner.basket = { berry: 'berry_toxic' }
  owner.barkGuard = true
  const clock = { speed: 0, remainder: 0 } as const
  await store.save({ world, clock })
  const reader = db.open()
  const read = await reader.load()
  assert.ok(read)
  assert.deepEqual(read.world, world)
  const simulation = new SimulationEngine(read.world, undefined, read.clock)
  assert.ok(simulation.usePower({ power: 'smite', point: position, targetId: owner.id, radius: 1 }).ok)
  const drops = read.world.objects?.filter(object => object.location.kind === 'ground' && object.location.tool)
  assert.equal(drops?.length, 2)
  assert.ok(drops.every(object => object.parts.length === 1 && object.parts[0].sourceId === undefined))
  const basket = drops.find(object => object.location.tool === 'basket')
  assert.ok(basket && basket.location.kind === 'ground')
  assert.equal(basket.location.berry, 'berry_toxic')
  await reader.save(read)
  const loaded = await db.open().load()
  assert.ok(loaded)
  assert.deepEqual(loaded.world, read.world)
  const nextOwner = loaded.world.humans.find(human => human.id === heir.id)
  assert.ok(nextOwner)
  for (const drop of drops) {
    assert.ok(applyMaterialAction(loaded.world, nextOwner, { gesture: 'take', targetId: drop.id })?.success)
    assert.equal(applyMaterialAction(loaded.world, nextOwner, { gesture: 'take', targetId: drop.id }), undefined)
  }
  assert.equal(nextOwner.basket?.berry, 'berry_toxic')
  assert.equal(nextOwner.barkGuard, true)
  assert.ok(isValidWorld(loaded.world))
})

test('les anciennes espèces restent acceptées et les stocks, arbres et outils incohérents sont refusés', () => {
  const world = generateWorld(95)
  const owner = world.humans[0]
  const point = { x: owner.x, y: owner.y }
  const source = forestTrees(world).find(tree => /^tree-\d+$/.test(tree.id))
  assert.ok(source)
  const tree = { id: 'tree-divine-1', ...point, species: 'pine', size: 'adult', plantedAt: 0 }
  const harvest = { treeId: source.id, at: 0, removedKg: 0.12 }
  const pasture = { cell: Math.floor(owner.y) * world.width + Math.floor(owner.x), at: 0, remaining: 0.2 }
  const bush = world.resources[0]
  const valid = (overrides: Record<string, unknown>) => isValidWorld({ ...world, ...overrides }, world.tiles)
  assert.ok(valid({ nativePines: [], plantedTrees: [tree], treeHarvests: [harvest], foragePatches: [pasture] }))
  assert.ok(valid({ resources: [{ ...bush, fiberReserveKg: 0 }] }))
  assert.ok(valid({ resources: [{ ...bush, fiberReserveKg: undefined }], plantedTrees: undefined, treeHarvests: undefined }))
  const location = { kind: 'carried', humanId: owner.id, tool: 'barkGuard' }
  const tool = { id: 'object-1', parts: [{ id: 'object-1', kind: 'branch', mass: 0.3 }],
    location, wetness: 0, abrasion: 0 }
  assert.ok(valid({ humans: [{ ...owner, barkGuard: true }], objects: [tool] }))
  const droppedBasket = { ...tool, parts: [{ ...tool.parts[0], kind: 'fiber' }],
    location: { kind: 'ground', ...point, tool: 'basket', berry: 'berry_toxic' } }
  assert.ok(valid({ objects: [droppedBasket] }))
  for (const fields of [
    { plantedTrees: [{ ...tree, species: 'fir' }] }, { plantedTrees: [{ ...tree, size: 'dwarf' }] },
    { plantedTrees: [{ ...tree, plantedAt: 1 }] }, { plantedTrees: [{ ...tree, stoppedAt: -1 }] },
    { plantedTrees: [tree, { ...tree, id: 'tree-divine-2' }] }, { plantedTrees: [{ ...tree, id: source.id }] },
    { nativePines: [point, point] }, { nativePines: [point, { x: world.width, y: 1 }] },
    { nativePines: [{ ...point, stoppedAt: 1 }] },
    { nativePines: [point], plantedTrees: [tree] },
    { treeHarvests: [harvest, harvest] }, { treeHarvests: [{ ...harvest, treeId: 'tree-divine-404' }] },
    { treeHarvests: [{ ...harvest, at: 1 }] }, { treeHarvests: [{ ...harvest, removedKg: 12.1 }] },
    { foragePatches: [pasture, pasture] }, { foragePatches: [{ ...pasture, cell: world.tiles.length }] },
    { foragePatches: [{ ...pasture, remaining: 1.01 }] }, { foragePatches: [{ ...pasture, at: 2 }] },
    { resources: [{ ...bush, fiberReserveKg: -0.01 }] }, { resources: [{ ...bush, fiberReserveKg: 0.181 }] },
    { animals: [{ ...point, id: 'faune', kind: 'prey', species: 'fox' }] },
    { animals: [{ ...point, id: 'faune', kind: 'predator', species: 'ibex' }] },
    { objects: [tool] }, { objects: [{ ...tool, location: { ...location, kind: 'ground', ...point } }] },
    { objects: [{ ...droppedBasket, location: { ...droppedBasket.location, tool: undefined } }] },
    { objects: [{ ...droppedBasket, location: { ...droppedBasket.location, berry: 'acorn' } }] },
    { humans: [{ ...owner, barkGuard: true }], objects: [{ ...tool, location: { ...location, worn: true } }] },
    { humans: [{ ...owner, basket: {} }], objects: [{ ...tool, location: { ...location, tool: 'basket' } }] },
  ]) assert.equal(valid(fields), false)
})

test('la validation distingue une identité archivée de sa dépouille et contrôle les nouveaux champs facultatifs', () => {
  const world = generateWorld(74)
  const saved = { id: 'ancien-lapin', label: 'Lapin', species: 'rabbit' as const, generation: 1, parentIds: null }
  const register = [saved]
  const { x, y } = world.humans[0]
  const body = { sourceId: saved.id, species: saved.species, x, y, decay: 1 }
  const valid = { ...world, familyArchive: register, remains: [body] }
  assert.ok(isValidWorld(valid, world.tiles))
  const deceased = { ...saved, id: 'ancien-parent', species: 'human' }
  const death = { age: 234, at: 0, cause: 'sous la foudre', logs: ['A succombé sous la foudre.'] }
  assert.ok(isValidWorld({ ...world, familyArchive: [deceased, saved] }, world.tiles))
  assert.ok(isValidWorld({ ...world, familyArchive: [{ ...deceased, death }, saved] }, world.tiles))
  assert.ok(isValidWorld({ ...valid, familyArchive: [{ ...saved, death: { ...death, age: 2 } }] }, world.tiles))
  for (const changes of [
    { familyArchive: [{ ...saved, death: { ...death, age: -1 } }] },
    { familyArchive: [{ ...deceased, death: { ...death, age: undefined } }] }, { familyArchive: [{ ...deceased, death: { ...death, at: 1 } }] },
    { familyArchive: [{ ...deceased, death: { ...death, cause: '' } }] },
    { familyArchive: [saved, saved] }, { familyArchive: [{ ...saved, id: world.humans[0].id }] },
    { familyArchive: [{ ...saved, generation: 0 }] }, { familyArchive: [{ ...saved, label: '' }] },
    { familyArchive: [{ ...saved, parentIds: [saved.id, 'autre'] }] }, { familyArchive: [{ ...saved, parentIds: ['même', 'même'] }] },
    { remains: [{ ...body, species: 'wolf' }] },
  ]) assert.equal(isValidWorld({ ...valid, ...changes }, world.tiles), false)
  const person = world.humans[0]
  for (const changes of [
    { belief: { source: 'guess', confidence: 0.5 } }, { belief: { source: 'testimony', confidence: 2 } },
    { belief: { source: 'testimony', confidence: 0.5, fromId: 7 } }, { hide: 'human' }, { hideKnowledge: {} },
  ]) assert.equal(isValidWorld({ ...world, humans: [{ ...person, ...changes }] }, world.tiles), false)
  const rabbit = world.animals.find(animal => animal.species === 'rabbit')
  assert.ok(rabbit)
  for (const changes of [
    { thirst: -1 }, { energy: 101 }, { thermalLoad: -101 }, { thermalLoad: 101 }, { bodyActivity: 'inventé' },
    { generation: 1.5 }, { age: -1 }, { parentIds: [rabbit.id, 'autre'] }, { breedingReserve: 2 },
    { reproductionCooldown: -1 }, { nextSignalAt: -1 }, { logs: Array(7).fill('Cri.') },
    { signal: { kind: 'hunt', fromId: 'autre', x, y, until: 2 } },
    { signal: { kind: 'alarm', fromId: 'autre', x: world.width, y, until: 2 } },
  ]) assert.equal(isValidWorld({ ...world, animals: [{ ...rabbit, ...changes }] }, world.tiles), false)
})

test('une graine en pause conserve sa filiation et les signaux végétaux jusqu’à la germination', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(88)
  const [mother, donor] = world.resources.filter(plant => plant.kind === 'berry_safe')
  const cell = world.tiles.findIndex(tile => tile.island === 'main' && tile.biome === 'forest' && !tile.freshwater)
  assert.ok(cell >= 0)
  const x = cell % world.width + 0.5, y = Math.floor(cell / world.width) + 0.5
  world.elapsedSeconds = 13
  world.resources.push({
    id: 'graine-sauvée', kind: 'berry_safe', x, y, parentIds: [mother.id, donor.id], generation: 2,
    germinatesAt: 32, regrowthRemaining: 79,
  })
  mother.pollination = { partnerId: donor.id, at: 12 }
  donor.pollination = { partnerId: mother.id, at: 12 }
  donor.stressSignal = { fromId: 'ancien-buisson', at: 13 }
  world.forestRecruits = [{ id: 'jeune-chêne', x, y, bornAt: 0, parentIds: ['tree-1', 'tree-2'], generation: 2, species: 'oak' }]
  world.forestPollen = [{ fromId: 'tree-1', toId: 'tree-2', at: 12 }]
  world.forestStress = [{ fromId: 'tree-3', toId: 'tree-4', at: 11 }]
  world.familyArchive = [{ id: 'ancien-buisson', label: 'Buisson ambré', species: 'berry_safe', parentIds: null, generation: 1 }]
  const recruit = world.forestRecruits[0]
  const pollen = world.forestPollen[0]
  for (const changes of [
    { forestPollen: [{ ...pollen, toId: pollen.fromId }] }, { forestPollen: Array(13).fill(pollen) },
    { forestStress: [{ ...pollen, at: -1 }] }, { forestStress: Array(25).fill(pollen) },
    { forestRecruits: [{ ...recruit, parentIds: null }] }, { forestRecruits: [{ ...recruit, species: 'cactus' }] },
    { forestRecruits: [recruit, recruit] }, { remains: [{ sourceId: 'oak', species: 'oak', x, y, decay: 1 }] },
    { resources: [{ ...mother, germinatesAt: -1 }] }, { resources: [{ ...mother, pollination: { partnerId: mother.id, at: 12 } }] },
    { resources: [{ ...mother, stressSignal: { fromId: '', at: 13 } }] },
  ]) assert.equal(isValidWorld({ ...world, ...changes }, world.tiles), false)
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world, clock })
  const reader = db.open()
  const loaded = await reader.load()
  assert.ok(loaded)
  assert.deepEqual(loaded.world, world)
  const engine = new SimulationEngine(loaded.world, undefined, loaded.clock)
  assert.equal(engine.advance(60), 0)
  engine.setSpeed(1)
  engine.advance(20)
  const sprout = engine.world.resources.find(plant => plant.id === 'graine-sauvée')
  assert.ok(sprout && sprout.regrowthRemaining > 0 && sprout.germinatesAt === 32)
  assert.ok(engine.world.journal?.some(entry => entry.message.includes('graine-sauvée') && entry.message.includes('germé')))
  await reader.save({ world: engine.world, clock: engine.clock })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.deepEqual(resumed.world.resources.find(plant => plant.id === sprout.id), sprout)
  assert.deepEqual(resumed.world.forestRecruits, engine.world.forestRecruits)
})

test('la sauvegarde distingue le destinataire de deux révélations de la personne qui a entendu son récit', async t => {
  const db = database(t)
  const store = db.open()
  await store.load()
  const world = generateWorld(184)
  const [direct, hearer] = world.humans
  world.humans = [direct, hearer]
  Object.assign(hearer, { x: direct.x, y: direct.y })
  const engine = new SimulationEngine(world)
  engine.setSpeed(0)
  assert.ok(engine.usePower({ power: 'teach', kinds: ['fresh_water', 'rest'], humanId: direct.id }).ok)
  for (let meeting = 0; meeting < 3; meeting++) {
    transmitCulture(world, () => 0)
    world.elapsedSeconds += 10
  }
  assert.equal(hearer.belief?.source, 'testimony')
  // The ten recent log entries and the island journal may eventually contain newer events only.
  for (const human of world.humans) human.logs = []
  world.journal = []
  await store.save({ world, clock: engine.clock })
  const read = await db.open().load()
  assert.ok(read)
  const [witness, neighbour] = read.world.humans
  assert.equal(witness.belief?.source, 'revelation')
  assert.equal(neighbour.belief?.source, 'testimony')
  assert.equal(neighbour.belief.fromId, witness.id)
  assert.equal(witness.neuralMemory, undefined)
  assert.equal(neighbour.neuralMemory, undefined)
})

test('une révélation ancienne est restaurée uniquement pour le témoin identifié, sans altérer un savoir naturel', async t => {
  const db = database(t)
  const writer = db.open()
  await writer.load()
  const world = generateWorld(93)
  const [personal, island, natural] = world.humans
  const recent = structuredClone(natural)
  recent.id = `human-${world.nextHumanId++}`
  recent.belief = { source: 'testimony', confidence: 0.42, fromId: personal.id, fromName: personal.name }
  world.humans.push(recent)
  const lesson = 'les loups sont dangereux'
  personal.logs = [`A appris par révélation que ${lesson}.`]
  island.logs = ['A exploré la prairie.']
  const toxic = world.resources.find(plant => plant.kind === 'berry_toxic')
  assert.ok(toxic)
  natural.x = toxic.x
  natural.y = toxic.y
  applyDecision(world, natural, { type: 'interact', targetId: toxic.id }, new LocalLearningBrain(), () => 0.5)
  assert.ok(natural.knowledge.berry_toxic.value < 0 && natural.knowledge.berry_toxic.confidence > 0)
  recent.logs = [...personal.logs]
  for (const human of world.humans) human.knowledge.predator = { value: -1, confidence: 1 }
  world.journal = [
    { at: 0, category: 'divine', message: `${island.name} sait désormais que ${lesson}.`, humanId: island.id },
    { at: 0, category: 'divine', message: `${natural.name} sait désormais que ${lesson}.` },
    { at: 0, category: 'human', message: `${natural.name} sait désormais que ${lesson}.`, humanId: natural.id },
    { at: 0, category: 'divine', message: 'La foudre a frappé un arbre.', humanId: natural.id },
  ]
  const clock = { speed: 0, remainder: TICK_SECONDS / 2 } as const
  await writer.save({ world, clock })
  const reader = db.open()
  const loaded = await reader.load()
  assert.ok(loaded)
  const direct = { confidence: 0.8, source: 'revelation' }
  const expected = structuredClone(world)
  expected.humans[0].belief = { confidence: 0.8, source: 'revelation' }
  expected.humans[1].belief = { confidence: 0.8, source: 'revelation' }
  assert.deepEqual(loaded.world.humans.map(human => human.belief), [direct, direct, undefined, recent.belief])
  assert.deepEqual(loaded.world, expected)
  assert.deepEqual(loaded.clock, clock)
  await reader.save(loaded)
  const resaved = await db.open().load()
  assert.ok(resaved)
  assert.deepEqual(resaved.world, expected)
  const control = new SimulationEngine(expected, undefined, clock)
  const replay = new SimulationEngine(resaved.world, undefined, resaved.clock)
  for (const simulation of [control, replay]) {
    simulation.setSpeed(3)
    simulation.advance(1.02)
  }
  assert.deepEqual(replay.world, control.world)
  assert.deepEqual(replay.clock, control.clock)
})

test('un foyer, une torche portée et la cuisson en cours reprennent à la même grotte', async t => {
  const db = database(t), writer = db.open()
  await writer.load()
  const world = generateWorld(319)
  const cave = worldCaves(world)[0]
  assert.ok(cave)
  const human = world.humans[0]
  Object.assign(human, { x: cave.x, y: cave.y })
  refreshCaveResidents(world)
  const torch = depositMaterial(world, 'branch', cave)
  const stone = depositMaterial(world, 'stone', cave)
  const supper = depositMaterial(world, 'meat', cave)
  assert.ok(torch && stone && supper)
  torch.location = { kind: 'carried', humanId: human.id }
  torch.parts[0].lit = true
  stone.parts[0].fireStone = true
  supper.parts[0].cooked = 0.4
  world.fireStonesSeeded = true
  world.fires = [{ cell: Math.floor(cave.y) * world.width + Math.floor(cave.x), intensity: 0.6, fuel: 0.72, hearth: true }]
  human.mealKnowledge = { cooked: { value: 0.7, confidence: 0.6 } }
  human.sawMeatCook = true
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world, clock })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.deepEqual(worldCaves(resumed.world), worldCaves(world))
  assert.deepEqual(resumed.world.caveResidents, world.caveResidents)
  assert.deepEqual(resumed.world.objects, world.objects)
  assert.deepEqual(resumed.world.fires, world.fires)
  assert.deepEqual(resumed.world.humans[0].mealKnowledge, human.mealKnowledge)
  assert.equal(resumed.world.humans[0].sawMeatCook, true)
  assert.equal(resumed.clock.speed, 0)
  torch.parts[0].cooked = 0.4
  assert.equal(isValidWorld(world), false)
})

test('une reprise conserve les empreintes, les odeurs, les fumées et le souvenir d’une brûlure', async t => {
  const db = database(t), writer = db.open()
  await writer.load()
  const world = generateWorld(319)
  const person = world.humans[0], animal = world.animals[0]
  const deer = world.animals.find(a => a.species === 'deer')
  assert.ok(deer)
  deer.scentWatch = { at: 9, strength: 0.62 }
  const cave = worldCaves(world)[0]
  assert.ok(cave)
  Object.assign(person, { x: cave.x, y: cave.y, smokeLoad: 0.3 })
  world.elapsedSeconds = 12
  person.sensoryMemory = { tracks: { hoof: { sharp: 0.5, worn: -0.3 } }, refuge: { x: cave.x, y: cave.y, at: 9, trust: 0.6 } }
  world.caveSmoke = { [cave.id]: 0.45 }
  const point = { x: animal.x, y: animal.y }
  world.tracks = [{ ...point, species: animal.species, surface: 'mud', heading: 0.4, at: 9, strength: 0.62 }]
  world.wolfScents = [{ ...point, at: 10, strength: 0.5 }]
  animal.fireInjury = { at: 8, strength: 0.75, spot: point }
  animal.fireEncounter = { at: 11, ...point, cueId: 'torch-9', source: 'torch', reaction: 'retreat' }
  const clock = { speed: 0, remainder: 0 } as const
  await writer.save({ world, clock })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.deepEqual(resumed.world.tracks, world.tracks)
  assert.deepEqual(resumed.world.wolfScents, world.wolfScents)
  assert.deepEqual(resumed.world.caveSmoke, world.caveSmoke)
  assert.deepEqual(resumed.world.humans[0].smokeLoad, person.smokeLoad)
  assert.deepEqual(resumed.world.humans[0].sensoryMemory, person.sensoryMemory)
  assert.deepEqual(resumed.world.animals[0].fireEncounter, animal.fireEncounter)
  assert.deepEqual(resumed.world.animals[0].fireInjury, animal.fireInjury)
  assert.deepEqual(resumed.world.animals.find(a => a.id === deer.id)?.scentWatch, deer.scentWatch)
  assert.equal(new SimulationEngine(resumed.world, undefined, resumed.clock).advance(50), 0)
  for (const candidate of [world, resumed.world]) new SimulationEngine(candidate).advance(1)
  assert.deepEqual(resumed.world.tracks, world.tracks)
  assert.deepEqual(resumed.world.wolfScents, world.wolfScents)
  assert.deepEqual(resumed.world.caveSmoke, world.caveSmoke)
  deer.scentWatch = { at: world.elapsedSeconds + 1, strength: 0.62 }
  assert.equal(isValidWorld(world), false)
  delete deer.scentWatch
  world.caveSmoke = { main: 2 }
  assert.equal(isValidWorld(world), false)
})

test('un décès animal garde sa cause, son journal et son unique dépouille après rechargement', async t => {
  const db = database(t), writer = db.open()
  await writer.load()
  const world = generateWorld(319)
  const animal = world.animals[0]
  delete animal.age // An individual from an older save may never have had its age recorded.
  animal.logs = ['A entendu un appel.']
  const engine = new SimulationEngine(world)
  const strike = engine.usePower({ power: 'smite', point: animal, targetId: animal.id, radius: 1 })
  assert.ok(strike.ok)
  await writer.save({ world, clock: engine.clock })
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.equal(resumed.world.animals.some(other => other.id === animal.id), false)
  assert.equal(resumed.world.remains?.filter(body => body.sourceId === animal.id).length, 1)
  const deaths = resumed.world.familyArchive?.filter(person => person.id === animal.id)
  assert.equal(deaths?.length, 1)
  const death = deaths?.[0].death
  assert.ok(death)
  assert.equal(death.at, world.elapsedSeconds)
  assert.equal(death.cause, 'sous la foudre')
  assert.equal(death.age, undefined)
  assert.deepEqual(death.logs, ['A entendu un appel.', 'A succombé sous la foudre.'])
})

test('la migration v1 conserve les dates historiques, les corps, les échéances et le solde de reprise', async t => {
  const db = database(t), reader = db.open()
  await reader.load()
  const old = generateWorld(791)
  old.elapsedSeconds = 125
  const human = old.humans[0]
  Object.assign(human, { age: 31.25, energy: 73, hunger: 37, thirst: 28, reproductionCooldown: 24,
    nextDecisionAt: 125.75, slowRemaining: 3 })
  const [knownParent, archivedParent, unrecordedParent, founder] = old.animals
  Object.assign(knownParent, { age: 3.75, reproductionCooldown: 4 })
  archivedParent.reproductionCooldown = 3
  unrecordedParent.reproductionCooldown = 22
  founder.reproductionCooldown = 4
  old.animals.push({ ...knownParent, id: 'petit-vivant', age: 0.1, generation: 2, reproductionCooldown: 0,
    parentIds: [knownParent.id, 'parent-distant'] })
  old.journal = [{ at: 50, category: 'human', humanId: human.id, message: 'A reconnu un voisin.' }]
  old.familyArchive = [{ id: 'ancêtre', label: 'Sira', species: 'human', generation: 1, parentIds: null,
    death: { at: 75, age: 28, cause: 'de froid', logs: ['A succombé de froid.'] } },
    { id: 'petit-archivé', label: 'Petit', species: archivedParent.species, generation: 2,
      parentIds: ['autre-parent', archivedParent.id] }]
  const clock = { speed: 0, resumeSpeed: 10, remainder: 0.037 } as const
  await seedLegacyClock(db.name, old, clock)
  const raw = await openDB(db.name, 1)
  try {
    const stateBefore: unknown = await raw.get('world', 'state')
    const first = await reader.load()
    assert.ok(first)
    const expected = structuredClone(old)
    expected.calendar = { version: 2, legacyUntil: 125 }
    const ratio = SECONDS_PER_YEAR / LEGACY_SECONDS_PER_YEAR
    expected.humans[0].reproductionCooldown = 24 * ratio
    expected.animals[0].reproductionCooldown = 4 * ratio
    expected.animals[1].reproductionCooldown = 3 * ratio
    expected.animals[2].reproductionCooldown = 22 * ratio
    assert.deepEqual(first.world, expected)
    assert.equal(first.world.animals[3].reproductionCooldown, 4)
    assert.deepEqual(first.clock, clock)
    assert.equal(first.simulatedThrough, 1500)
    assert.equal(first.remainingReplayMs, 1200)
    assert.equal(first.awaitingReplayChoice, true)
    assert.equal(worldYearsAt(first.world), 2.5)
    assert.equal(worldYearsAt(first.world, first.world.journal![0].at), 1)
    assert.equal(worldYearsAt(first.world, first.world.familyArchive![0].death!.at), 1.5)
    assert.deepEqual(await raw.get('world', 'state'), stateBefore)
    assert.deepEqual((await db.open().load())?.world.calendar, first.world.calendar)

    // One modern day past the transition must survive a second load with the very same anchor.
    first.world.elapsedSeconds += 120
    assert.ok(Math.abs(worldYearsAt(first.world) - 2.5 - 1 / 365) < 1e-12)
    await reader.save(first)
    const rawState: unknown = await raw.get('world', 'state')
    assert.ok(rawState && typeof rawState === 'object' && 'version' in rawState && rawState.version === 3)
    const restored = await db.open().load()
    assert.ok(restored)
    assert.deepEqual(restored.world, first.world)
    assert.deepEqual(restored.clock, clock)
    assert.equal(worldYearsAt(restored.world, 50), 1)
    assert.equal(worldYearsAt(restored.world), worldYearsAt(first.world))
  } finally { raw.close() }
})

test('une rivière nouvelle contourne le point de récolte conservé dans une partie en pause', async t => {
  const db = database(t), storage = db.open()
  await storage.load()
  const world = generateWorld(42091, 'landscape')
  const cell = world.tiles.findIndex(tile => tile.island === 'main' && tile.freshwater === 'river')
  assert.ok(cell >= 0)
  const point = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
  delete world.hydrologyVersion
  for (const tile of world.tiles) delete tile.freshwater
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'spawn_food', point, radius: 1, berryKind: 'berry_safe' }).ok)
  const plant = world.resources.at(-1)!
  Object.assign(world.humans[0], point)
  assert.ok(canHarvestBerry(world, plant))
  const clock = { speed: 0, remainder: 0 } as const
  await seedLegacyClock(db.name, world, clock)

  const loaded = await storage.load()
  assert.ok(loaded)
  assert.ok(loaded.world.tiles.some(tile => tile.freshwater === 'river'))
  assert.equal(loaded.world.tiles[cell].freshwater, undefined)
  assert.equal(loaded.world.randomState, world.randomState)
  assert.equal(loaded.world.elapsedSeconds, world.elapsedSeconds)
  assert.deepEqual(loaded.world.resources.find(entry => entry.id === plant.id), plant)
  await storage.save(loaded)
  const resumed = await db.open().load()
  assert.ok(resumed)
  assert.deepEqual(resumed.clock, clock)
  assert.deepEqual(resumed.world, loaded.world)
  assert.equal(harvestBerry(resumed.world, resumed.world.humans[0], plant.id), 'berry_safe')
})

test('les filiations contrôlent les parents retrouvés et conservent les anciennes références incomplètes', () => {
  const world = generateWorld(73)
  const mother = world.humans[0], child = world.humans[1], rabbit = world.animals.find(entry => entry.species === 'rabbit')!
  child.generation = world.maxGeneration = 2
  child.parentIds = [mother.id, 'parent-historique-inconnu']
  assert.ok(isValidWorld(world))
  child.parentIds[0] = rabbit.id
  assert.equal(isValidWorld(world), false)
  child.parentIds[0] = mother.id
  mother.parentIds = [child.id, 'autre-parent-inconnu']
  assert.equal(isValidWorld(world), false)
  mother.parentIds = null
  world.humans.splice(0, 1)
  archiveDeath(world, mother)
  assert.ok(isValidWorld(world))
  child.parentIds[0] = 'parent-sans-registre'
  world.familyArchive![0] = { ...world.familyArchive![0], id: child.parentIds[0], species: 'rabbit' }
  assert.equal(isValidWorld(world), false)
})

test('un parent redevenu identifiable reste contrôlé sans relire tout le registre déjà validé', async t => {
  const db = database(t), storage = db.open()
  await storage.load()
  const world = generateWorld(73)
  world.elapsedSeconds = 12
  const rabbit = world.animals.find(entry => entry.species === 'rabbit')!
  const wolf = world.animals.find(entry => entry.species === 'wolf')!
  const id = 'parent-sans-registre'
  archiveDeath(world, { ...rabbit, id: 'petit-archivé', parentIds: [id, 'mère-inconnue'], generation: 2 },
    { cause: 'de froid', at: 12, logs: [] })
  const clock = { speed: 0, remainder: 0 } as const
  await storage.save({ world, clock })

  world.animals.push({ ...wolf, id })
  await assert.rejects(storage.save({ world, clock }), InvalidSaveError)
  world.animals.pop()
  world.elapsedSeconds = 11
  await assert.rejects(storage.save({ world, clock }), InvalidSaveError)
  world.elapsedSeconds = 12
  archiveDeath(world, { ...wolf, id })
  await assert.rejects(storage.save({ world, clock }), InvalidSaveError)
  world.familyArchive!.pop()
  archiveDeath(world, { ...rabbit, id })
  await storage.save({ world, clock })
  assert.deepEqual((await db.open().load())?.world, world)
})

test('le registre ajoute ses nouvelles pages avec le monde et la révision, même en cas d’échec et de concurrence', async t => {
  const db = database(t), writer = db.open(), stale = db.open()
  await writer.load()
  const world = generateWorld(73)
  const clock = { speed: 0, remainder: 0 } as const
  const subject = world.animals[0]
  for (let index = 0; index < 256; index++) archiveDeath(world, { ...subject, id: `ancêtre-${index}` })
  await writer.save({ world, clock })
  const previous = await stale.load()
  assert.ok(previous)

  const put = FakeObjectStore.prototype.put
  const written: number[] = []
  let interrupt = true
  const recordWrite = t.mock.method(FakeObjectStore.prototype, 'put', function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (typeof key === 'number') written.push(key)
    if (key === 'revision' && interrupt) throw new DOMException('Échec provoqué après les autres écritures.', 'QuotaExceededError')
    return put.call(this, value, key)
  })
  archiveDeath(world, { ...subject, id: 'mort-suivante' })
  world.weatherControl = 'wet'
  await assert.rejects(writer.save({ world, clock }), { name: 'QuotaExceededError' })
  assert.deepEqual(written, [1])
  assert.deepEqual((await db.open().load())?.world, previous.world)

  interrupt = false
  written.length = 0
  await writer.save({ world, clock })
  assert.deepEqual(written, [1])
  assert.deepEqual((await db.open().load())?.world, world)
  await assert.rejects(stale.save(previous), SaveConflictError)
  written.length = 0
  await writer.save({ world, clock })
  assert.deepEqual(written, [])
  recordWrite.mock.restore()

  const raw = await openDB(db.name, 1)
  try {
    await raw.delete('world', 0)
    await assert.rejects(db.open().load(), UnreadableSaveError)
    const newGame = generateWorld(175)
    await writer.reset({ world: newGame, clock })
    assert.equal(await raw.get('world', 1), undefined)
    assert.deepEqual((await db.open().load())?.world, newGame)
  } finally { raw.close() }
})

test('un registre v2 inclus dans son ancienne sauvegarde garde son horloge et son état en adoptant les pages', async t => {
  const db = database(t), storage = db.open()
  await storage.load()
  const world = generateWorld(73)
  archiveDeath(world, { ...world.animals[0], id: 'mère-historique' })
  const { seed, width, height, tiles, islands, hydrologyVersion, ...simulation } = world
  const clock = { speed: 0, resumeSpeed: 50, remainder: TICK_SECONDS / 2 } as const
  const raw = await openDB(db.name, 1)
  try {
    const tx = raw.transaction('world', 'readwrite')
    await tx.store.put({ seed, width, height, tiles, islands, hydrologyVersion }, 'terrain')
    await tx.store.put({ version: 2, savedAt: 2000, simulatedThrough: 1500, remainingReplayMs: 1200,
      awaitingReplayChoice: true, simulation, clock }, 'state')
    await tx.store.put('02'.repeat(16), 'revision')
    await tx.done
    const loaded = await storage.load()
    assert.ok(loaded)
    assert.deepEqual(loaded, { world, clock, savedAt: 2000, simulatedThrough: 1500,
      remainingReplayMs: 1200, awaitingReplayChoice: true })
    assert.equal((await raw.get('world', 'state')).version, 2)
    assert.equal(await raw.get('world', 0), undefined)
    await storage.save(loaded)
    assert.equal((await raw.get('world', 'state')).version, 3)
    assert.deepEqual(await raw.get('world', 0), world.familyArchive)
    const resumed = await db.open().load()
    assert.deepEqual(resumed, { ...loaded, savedAt: resumed?.savedAt })
  } finally { raw.close() }
})

test('la sauvegarde moderne distingue un monde nouveau et un calendrier manquant ou endommagé', async t => {
  const db = database(t), writer = db.open()
  await writer.load()
  const world = generateWorld(479)
  assert.deepEqual(world.calendar, { version: 2, legacyUntil: 0 })
  delete world.calendar // Public in-memory fixtures can omit the marker and already use modern time.
  world.elapsedSeconds = 120
  Object.assign(world.animals[0], { bodyActivity: 'resting', energy: 17, thirst: 72, thermalLoad: -25 })
  const clock = { speed: 1, remainder: 0 } as const
  await writer.save({ world, clock })
  const loaded = await db.open().load()
  assert.ok(loaded)
  assert.deepEqual(loaded.world.calendar, { version: 2, legacyUntil: 0 })
  assert.equal(worldYearsAt(loaded.world), 1 / 365)
  assert.deepEqual(loaded.world.animals[0], world.animals[0])
  const raw = await openDB(db.name, 1)
  try {
    const state: unknown = await raw.get('world', 'state')
    assert.ok(state && typeof state === 'object' && 'simulation' in state && state.simulation && typeof state.simulation === 'object')
    for (const invalid of [undefined, null, { version: 99, legacyUntil: 0 }, { version: 2, legacyUntil: -1 },
      { version: 2, legacyUntil: world.elapsedSeconds + 1 }, { version: 2, legacyUntil: NaN }]) {
      const bad: object = { ...state, simulation: { ...state.simulation, calendar: invalid } }
      await raw.put('world', bad, 'state')
      const reader = db.open()
      await assert.rejects(reader.load(), InvalidSaveError)
      await assert.rejects(reader.save({ world, clock }), InvalidSaveError)
      assert.deepEqual(await raw.get('world', 'state'), bad)
    }
  } finally { raw.close() }
})
