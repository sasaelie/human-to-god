import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { initializeHydrology } from '../engine/hydrology'
import { ensureWaterKnowledge } from '../engine/brain/waterKnowledge'
import { HYDRATION, TICK_SECONDS } from '../engine/constants'
import type { SimulationClock, Tile, World } from '../types/simulation'
import { isAnimalSpecies, simulationSpeeds } from '../types/simulation'
import { LEGACY_SECONDS_PER_YEAR, SECONDS_PER_YEAR } from '../engine/worldUnits'
import { isValidWorld } from './validateWorld'

export interface WorldSnapshot {
  world: World
  clock: SimulationClock
  /** Wall-clock time represented by this world, including any offline time already processed. */
  simulatedThrough?: number
  /** Fixed wall-time balance from an older save, independent of later absences. */
  remainingReplayMs?: number
  awaitingReplayChoice?: boolean
}

export interface StoredWorld extends WorldSnapshot {
  simulatedThrough: number
  savedAt: number
}

export class SaveConflictError extends Error {
  constructor() {
    super('Une autre partie est déjà enregistrée. Rechargez-la avant de sauvegarder.')
    this.name = 'SaveConflictError'
  }
}

export class InvalidSaveError extends Error {
  constructor(message = 'Les données de cette sauvegarde sont incomplètes ou endommagées.') {
    super(message)
    this.name = 'InvalidSaveError'
  }
}

/** An existing archive must be reloaded or explicitly replaced before it can be written. */
export class UnreadableSaveError extends InvalidSaveError {
  constructor(message?: string) {
    super(message)
    this.name = 'UnreadableSaveError'
  }
}

interface WorldDatabase extends DBSchema {
  world: { key: 'revision' | 'terrain' | 'state' | 'legacyAbsence'; value: unknown }
}

type Terrain = Pick<World, 'seed' | 'width' | 'height' | 'islands' | 'tiles' | 'hydrologyVersion'>
type Dynamics = Omit<World, keyof Terrain>
const empty = Symbol('empty slot')
const damaged = Symbol('invalid revision')
type Revision = string | typeof empty | typeof damaged

function revisionOf(raw: unknown): Revision {
  if (raw === undefined) return empty
  return typeof raw === 'string' && /^[0-9a-f]{32}$/.test(raw) ? raw : damaged
}

// A repair or database recreation must never reuse the revision remembered by an old tab.
function freshRevision(): string {
  const words = crypto.getRandomValues(new Uint32Array(4))
  return Array.from(words, word => word.toString(16).padStart(8, '0')).join('')
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validClock(value: unknown): value is SimulationClock {
  return record(value) && simulationSpeeds.some(rate => rate === value.speed) &&
    (value.resumeSpeed === undefined || (value.speed === 0 && simulationSpeeds.some(rate => rate !== 0 && rate === value.resumeSpeed))) &&
    typeof value.remainder === 'number' && Number.isFinite(value.remainder) &&
    value.remainder >= 0 && value.remainder < TICK_SECONDS
}

function validTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 &&
    Number.isFinite(new Date(value).getTime())
}

function validReplayMs(value: unknown, awaiting: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 &&
    (awaiting === undefined || awaiting === false || (awaiting === true && value > 0))
}

/** Freeze the old clock once across tabs, keeping the simulation record and its revision intact. */
async function freezeLegacyAbsence(
  db: IDBPDatabase<WorldDatabase>, revision: string, simulatedThrough: number,
): Promise<number> {
  const firstSeen = Date.now()
  const tx = db.transaction('world', 'readwrite')
  try {
    const [current, marker] = await Promise.all([tx.store.get('revision'), tx.store.get('legacyAbsence')])
    if (current !== revision) throw new SaveConflictError()
    if (record(marker) && marker.revision === revision) {
      if (!validReplayMs(marker.remainingReplayMs, marker.awaitingReplayChoice) ||
          marker.awaitingReplayChoice !== (marker.remainingReplayMs > 0)) throw new UnreadableSaveError()
      await tx.done
      return marker.remainingReplayMs
    }
    const remainingReplayMs = Math.max(0, firstSeen - simulatedThrough)
    if (!validReplayMs(remainingReplayMs, undefined)) throw new UnreadableSaveError()
    await tx.store.put({ revision, remainingReplayMs, awaitingReplayChoice: remainingReplayMs > 0 }, 'legacyAbsence')
    await tx.done
    return remainingReplayMs
  } catch (error) {
    try { tx.abort() } catch { /* the transaction may already have aborted */ }
    await tx.done.catch(() => undefined)
    throw error
  }
}

/** The earlier save format recorded divine teaching as French text, independently of learned scores. */
function restoreRecordedRevelations(world: World): void {
  const teaching = /^(?!La foudre\b).+ sait désormais que (?:les baies ambre sont comestibles|les baies pourpres sont toxiques|les proies peuvent nourrir les humains|les loups sont dangereux)(?: \(confiance 100 %\))?\.$/u
  const taught = new Set<string>()
  for (const event of world.journal ?? []) {
    if (event.category === 'divine' && event.humanId && teaching.test(event.message)) taught.add(event.humanId)
  }
  for (const human of world.humans) {
    if (human.health <= 0 || human.belief !== undefined) continue
    const individualLesson = human.logs.some(line => /^A appris par révélation que \S/u.test(line))
    if (individualLesson || taught.has(human.id)) human.belief = { confidence: 0.8, source: 'revelation' }
  }
}

function restoreV1BirthIntervals(world: World): void {
  // A v1 founder had up to 11 engine seconds of initial dispersion. After a birth this timer represented biological time.
  const knownAnimalParents = new Set<string>()
  for (const animal of world.animals) for (const id of animal.parentIds ?? []) knownAnimalParents.add(id)
  for (const record of world.familyArchive ?? []) {
    if (isAnimalSpecies(record.species)) for (const id of record.parentIds ?? []) knownAnimalParents.add(id)
  }
  const inNewSeconds = (remaining: number): number => {
    const converted = remaining * (SECONDS_PER_YEAR / LEGACY_SECONDS_PER_YEAR)
    if (!Number.isFinite(converted)) throw new UnreadableSaveError('Le délai de reproduction enregistré est invalide.')
    return converted
  }
  for (const human of world.humans) {
    if (human.reproductionCooldown > 0) human.reproductionCooldown = inNewSeconds(human.reproductionCooldown)
  }
  for (const animal of world.animals) {
    const remaining = animal.reproductionCooldown ?? 0
    if (remaining > 0 && (remaining > 11 || knownAnimalParents.has(animal.id))) animal.reproductionCooldown = inNewSeconds(remaining)
  }
}

function restore(state: unknown, terrain: unknown): StoredWorld {
  if (!record(state) || !record(terrain)) throw new UnreadableSaveError()
  if (state.version !== 1 && state.version !== 2) throw new UnreadableSaveError('Cette version de sauvegarde est inconnue.')
  const simulatedThrough = Object.hasOwn(state, 'simulatedThrough') ? state.simulatedThrough : state.savedAt
  if (!record(state.simulation) || !validClock(state.clock) || !validTimestamp(state.savedAt) ||
      !validTimestamp(simulatedThrough)) {
    throw new UnreadableSaveError()
  }
  const { seed, width, height, islands, tiles } = terrain
  // Only the v1 envelope identifies an old clock. Every raw timestamp and recorded age stays intact.
  const calendar = state.version === 1 ? { version: 2, legacyUntil: state.simulation.elapsedSeconds } : state.simulation.calendar
  if (calendar === undefined) throw new UnreadableSaveError('Le calendrier de cette sauvegarde est incomplet.')
  const world = { ...state.simulation, calendar, seed, width, height, islands, tiles,
    ...(terrain.hydrologyVersion === undefined ? {} : { hydrologyVersion: terrain.hydrologyVersion }),
  }
  if (!isValidWorld(world)) throw new UnreadableSaveError()
  if (state.version === 1) restoreV1BirthIntervals(world)
  restoreRecordedRevelations(world)
  const restored: StoredWorld = { world, clock: state.clock, savedAt: state.savedAt, simulatedThrough }
  if (Object.hasOwn(state, 'remainingReplayMs') || Object.hasOwn(state, 'awaitingReplayChoice')) {
    if (!validReplayMs(state.remainingReplayMs, state.awaitingReplayChoice)) throw new UnreadableSaveError()
    restored.remainingReplayMs = state.remainingReplayMs
    restored.awaitingReplayChoice = state.awaitingReplayChoice === true
  }
  return restored
}

/**
 * One session follows one running world. IndexedDB serializes transactions between tabs;
 * the revision comparison prevents a stale tab from writing over a more recent save.
 */
export class WorldStorage {
  private connection?: Promise<IDBPDatabase<WorldDatabase>>
  private pending: Promise<void> = Promise.resolve()
  private revision?: Revision
  private unreadable = false
  private activeTiles?: Tile[]
  private savedTerrainVersion?: number
  private readonly terrainCache = new WeakMap<Tile[], Terrain>()

  constructor(private readonly databaseName = 'human-to-god') {}

  private database(): Promise<IDBPDatabase<WorldDatabase>> {
    if (!this.connection) {
      const opening = openDB<WorldDatabase>(this.databaseName, 1, {
        upgrade(db) { db.createObjectStore('world') },
        blocking: (_current, _requested, event) => {
          (event.target as IDBDatabase).close()
          this.connection = undefined
        },
        terminated: () => { this.connection = undefined },
      })
      this.connection = opening
      void opening.catch(() => { if (this.connection === opening) this.connection = undefined })
    }
    return this.connection
  }

  private inOrder<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation)
    this.pending = result.then(() => undefined, () => undefined)
    return result
  }

  /** The title screen can reuse its loaded world if another tab has not replaced the snapshot. */
  isCurrent(): Promise<boolean> {
    return this.inOrder(async () => {
      if (this.unreadable || typeof this.revision !== 'string') return false
      const db = await this.database()
      return this.revision === revisionOf(await db.get('world', 'revision'))
    })
  }

  load(): Promise<StoredWorld | null> {
    return this.inOrder(async () => {
      const db = await this.database()
      const tx = db.transaction('world')
      const [revision, state, terrain] = await Promise.all([
        tx.store.get('revision'), tx.store.get('state'), tx.store.get('terrain'), tx.done,
      ])
      this.revision = revisionOf(revision)
      this.activeTiles = undefined
      this.savedTerrainVersion = undefined
      this.unreadable = false
      if (this.revision === empty && state === undefined && terrain === undefined) return null
      this.unreadable = true
      if (this.revision === empty || this.revision === damaged) throw new UnreadableSaveError()
      const snapshot = restore(state, terrain)
      if (snapshot.remainingReplayMs === undefined) {
        snapshot.remainingReplayMs = snapshot.clock.speed === 0 ? 0 :
          await freezeLegacyAbsence(db, this.revision, snapshot.simulatedThrough)
        snapshot.awaitingReplayChoice = snapshot.remainingReplayMs > 0
      }
      this.activeTiles = snapshot.world.tiles
      this.savedTerrainVersion = snapshot.world.hydrologyVersion
      // An older map acquires its waterways once. The next save writes the upgraded terrain.
      initializeHydrology(snapshot.world)
      for (const human of snapshot.world.humans) {
        human.thirst ??= HYDRATION.initialThirst
        ensureWaterKnowledge(human)
      }
      this.unreadable = false
      return snapshot
    })
  }

  save(snapshot: WorldSnapshot): Promise<number> {
    return this.write(snapshot, false)
  }

  /** Atomically replace the saved terrain and residents, including after a corrupt load. */
  reset(snapshot: WorldSnapshot): Promise<number> {
    return this.write(snapshot, true)
  }

  private async write(snapshot: WorldSnapshot, replace: boolean): Promise<number> {
    const simulatedThrough = snapshot.simulatedThrough === undefined ? Date.now() : snapshot.simulatedThrough
    if (!validTimestamp(simulatedThrough)) throw new InvalidSaveError('Date de progression invalide.')
    const remainingReplayMs = snapshot.remainingReplayMs === undefined ? 0 : snapshot.remainingReplayMs
    if (!validReplayMs(remainingReplayMs, snapshot.awaitingReplayChoice)) throw new InvalidSaveError()
    const awaitingReplayChoice = snapshot.awaitingReplayChoice === true
    const { seed, width, height, tiles, islands, hydrologyVersion, ...dynamic } = snapshot.world
    const previous = this.terrainCache.get(tiles)
    const cached = !replace && previous?.hydrologyVersion === hydrologyVersion ? previous : undefined
    // Capture at the time of the request, before an earlier transaction or another tick runs.
    // A placed spring changes the tiles in place. Keep an immutable copy per terrain version.
    const terrain = cached ?? structuredClone({ seed, width, height, tiles, islands, hydrologyVersion })
    const simulation: Dynamics = structuredClone(dynamic)
    if (simulation.calendar === undefined) simulation.calendar = { version: 2, legacyUntil: 0 }
    const clock = { ...snapshot.clock }
    if (!validClock(clock) || !isValidWorld({ ...terrain, ...simulation }, cached?.tiles)) throw new InvalidSaveError()

    return this.inOrder(async () => {
      if (this.revision === undefined) throw new Error('Chargez la sauvegarde avant de la modifier.')
      if (this.unreadable && !replace) throw new UnreadableSaveError()
      if (!replace && this.activeTiles && this.activeTiles !== tiles) throw new SaveConflictError()

      const db = await this.database()
      const next = freshRevision()
      const tx = db.transaction('world', 'readwrite')
      const savedAt = Date.now()
      try {
        const actual = revisionOf(await tx.store.get('revision'))
        if (actual !== this.revision) throw new SaveConflictError()
        await tx.store.put({ version: 2, savedAt, simulatedThrough, remainingReplayMs, awaitingReplayChoice, simulation, clock }, 'state')
        if (replace || !this.activeTiles || this.savedTerrainVersion !== hydrologyVersion) {
          await tx.store.put(terrain, 'terrain')
        }
        await tx.store.put(next, 'revision')
        await tx.done
      } catch (error) {
        // A synchronous cloning failure can occur after writes were already queued.
        try { tx.abort() } catch { /* the browser may already have aborted the transaction */ }
        await tx.done.catch(() => undefined)
        throw error
      }
      this.revision = next
      this.activeTiles = tiles
      this.savedTerrainVersion = hydrologyVersion
      this.terrainCache.set(tiles, terrain)
      this.unreadable = false
      return savedAt
    })
  }

  /** Finish enqueued requests before releasing the browser connection. */
  close(): Promise<void> {
    return this.inOrder(async () => {
      const db = await this.connection
      db?.close()
      this.connection = undefined
      this.revision = undefined
      this.activeTiles = undefined
    })
  }
}
