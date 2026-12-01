import type { Tile, World } from '../types/simulation'
import { isNeuralContext, isNeuralMemory } from '../engine/brain/neuralMemory'
import { frenchWords, normalizeWord, personalWordLimit, wordbookLimit } from '../engine/language'

type Fields = Record<string, unknown>
type Check = (value: unknown) => boolean

const traits = ['speed', 'curiosity', 'caution', 'strength', 'sociability']
const topics = ['berry_safe', 'berry_toxic', 'prey', 'predator', 'human']
const islandIds = new Set(['main', 'northwest', 'southeast'])
const landBiomes = new Set(['sand', 'grass', 'forest', 'rock'])
const remainsSpecies = new Set(['human', 'rabbit', 'deer', 'wolf'])
const familySpecies = new Set([...remainsSpecies, 'oak', 'alder', 'berry_safe', 'berry_toxic'])

function record(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function between(value: unknown, min: number, max: number): value is number {
  return finite(value) && value >= min && value <= max
}

function positiveInteger(value: unknown): value is number {
  return finite(value) && Number.isSafeInteger(value) && value > 0
}

const nonNegative = (value: unknown): value is number => finite(value) && value >= 0
const gauge = (value: unknown) => between(value, 0, 100)
const uint32 = (value: unknown) => between(value, 0, 0xffffffff) && Number.isInteger(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const optional = (value: unknown, check: Check) => value === undefined || check(value)

function list(value: unknown, check: Check, limit = Infinity): boolean {
  if (!Array.isArray(value) || value.length > limit) return false
  // Array.every skips holes, which would later yield undefined inside the simulation.
  for (const entry of value) if (!check(entry)) return false
  return true
}

function knowledge(value: unknown): boolean {
  return record(value) && between(value.value, -1, 1) && between(value.confidence, 0, 1)
}

const wordConcept = (value: unknown) => typeof value === 'string' && Object.hasOwn(frenchWords, value)
const wordForm = (value: unknown) => typeof value === 'string' && normalizeWord(value) === value

function validLanguage(language: unknown, inside: (point: Fields) => boolean, now: number): boolean {
  const words = new Set<string>()
  if (!record(language) || !list(language.words, entry => {
    if (!record(entry) || !text(entry.word) || !wordForm(entry.word) || words.has(entry.word) ||
        !wordConcept(entry.concept) || !between(entry.confidence, 0, 1) || typeof entry.playerWord !== 'boolean' ||
        (entry.source !== 'invented' && entry.source !== 'heard' && entry.source !== 'taught')) return false
    words.add(entry.word)
    return true
  }, personalWordLimit)) return false
  return optional(language.taughtByPlayer, flag => flag === true) && optional(language.nextSpeechAt, nonNegative) &&
    optional(language.lastUse, use => record(use) && between(use.at, 0, now) && inside(use) && wordConcept(use.concept)) &&
    optional(language.prayer, prayer => record(prayer) && between(prayer.at, 0, now) && wordForm(prayer.word) &&
      wordConcept(prayer.concept) && typeof prayer.understood === 'boolean' && optional(prayer.reply, wordForm))
}

function validParents(parents: unknown, childId: unknown): boolean {
  return parents === null || (Array.isArray(parents) && parents.length === 2 && list(parents, text) &&
    parents[0] !== parents[1] && !parents.includes(childId))
}

function human(person: Fields, inside: (point: Fields) => boolean, maxGeneration: number, elapsedSeconds: number): boolean {
  if (!optional(person.language, language => validLanguage(language, inside, elapsedSeconds))) return false
  if (person.kind !== 'human' || !text(person.name) || !positiveInteger(person.generation) ||
      person.generation > maxGeneration) return false
  if (![person.age, person.health, person.hunger, person.energy].every(gauge)) return false
  if (!optional(person.thought, thought => record(thought) && between(thought.at, 0, elapsedSeconds) &&
      text(thought.text) && thought.text.length <= 240)) return false
  if (!optional(person.neuralMemory, memory => isNeuralMemory(memory, elapsedSeconds)) ||
      !optional(person.restStartContext, context => isNeuralContext(context, elapsedSeconds))) return false
  if (!optional(person.wetness, gauge) || !optional(person.thirst, gauge) || !optional(person.waterKnowledge, entry =>
    record(entry) && knowledge(entry.fresh_water) && knowledge(entry.salt_water))) return false
  if (![person.slowRemaining, person.reproductionCooldown].every(nonNegative)) return false

  if (!optional(person.barkGuard, value => typeof value === 'boolean') ||
      !optional(person.guardKnowledge, knowledge)) return false
  if (!optional(person.craftKnowledge, knowledge) || !optional(person.basket, basket => record(basket) &&
      (basket.berry === undefined || basket.berry === 'berry_safe' || basket.berry === 'berry_toxic'))) return false

  if (!validParents(person.parentIds, person.id) || !optional(person.hide, hide =>
    hide === 'rabbit' || hide === 'deer' || hide === 'wolf') || !optional(person.hideKnowledge, knowledge)) return false
  if (!optional(person.belief, belief => record(belief) && between(belief.confidence, 0, 1) &&
    (belief.source === 'revelation' || belief.source === 'testimony') &&
    optional(belief.fromId, text) && optional(belief.fromName, text))) return false

  const dna = person.dna
  const table = person.knowledge
  if (!record(dna) || !traits.every(trait => between(dna[trait], 0.1, 1))) return false
  if (!record(table) || !topics.every(topic => knowledge(table[topic]))) return false
  if (!list(person.spatialMemory, memory => record(memory) && inside(memory) &&
      (memory.kind === 'food' || memory.kind === 'danger' || memory.kind === 'water') &&
      nonNegative(memory.timestamp) && between(memory.strength, 0, 1), 12)) return false
  if (!list(person.logs, text, 10)) return false

  const activity = person.activity
  if (activity !== undefined && activity !== 'idle' && activity !== 'acting' && activity !== 'sleeping') return false
  return optional(person.moveDirection, direction => record(direction) && finite(direction.x) && finite(direction.y)) &&
    optional(person.nextDecisionAt, nonNegative) && optional(person.nextSocialAt, nonNegative) &&
    optional(person.restStartEnergy, gauge) && optional(person.restKnowledge, knowledge)
}

function animal(entry: Fields, inside: (point: Fields) => boolean): boolean {
  const speciesMatches = (entry.kind === 'prey' && (entry.species === 'rabbit' || entry.species === 'deer')) ||
    (entry.kind === 'predator' && entry.species === 'wolf')
  if (!speciesMatches || (entry.hunger !== undefined && (entry.kind !== 'predator' || !gauge(entry.hunger))) ||
      !optional(entry.parentIds, parents => validParents(parents, entry.id)) ||
      !optional(entry.generation, positiveInteger) || !optional(entry.age, nonNegative) ||
      !optional(entry.reproductionCooldown, nonNegative) || !optional(entry.breedingReserve, value => between(value, 0, 1)) ||
      !optional(entry.nextSignalAt, nonNegative) || !optional(entry.logs, logs => list(logs, text, 6))) return false
  const signalKind = entry.kind === 'prey' ? 'alarm' : 'hunt'
  if (!optional(entry.signal, signal => record(signal) && signal.kind === signalKind && text(signal.fromId) &&
      inside(signal) && nonNegative(signal.until))) return false
  return optional(entry.motion, motion => record(motion) &&
    finite(motion.heading) && nonNegative(motion.wanderRemaining) && nonNegative(motion.biteCooldown))
}

function resource(entry: Fields): boolean {
  return (entry.kind === 'berry_safe' || entry.kind === 'berry_toxic') && nonNegative(entry.regrowthRemaining) &&
    optional(entry.parentIds, parents => validParents(parents, entry.id)) && optional(entry.generation, positiveInteger) &&
    optional(entry.germinatesAt, nonNegative) && optional(entry.pollination, pollen => record(pollen) &&
      text(pollen.partnerId) && pollen.partnerId !== entry.id && nonNegative(pollen.at)) &&
    optional(entry.stressSignal, signal => record(signal) && text(signal.fromId) && signal.fromId !== entry.id && nonNegative(signal.at))
}

function validHumanSerial(id: string, nextHumanId: number): boolean {
  const serial = /^human-(\d+)$/.exec(id)
  return !serial || Number(serial[1]) < nextHumanId
}

function validFamilyArchive(entries: unknown, archived: Map<string, string>, nextHumanId: number): boolean {
  return list(entries, entry => {
    if (!record(entry) || !text(entry.id) || archived.has(entry.id) || !validHumanSerial(entry.id, nextHumanId) ||
        !text(entry.label) || !text(entry.species) || !familySpecies.has(entry.species) ||
        !positiveInteger(entry.generation) || !validParents(entry.parentIds, entry.id)) return false
    archived.set(entry.id, entry.species)
    return true
  })
}

function validRemains(
  entries: unknown, inside: (point: Fields) => boolean, ids: Set<string>, archived: ReadonlyMap<string, string>, nextHumanId: number,
): boolean {
  return list(entries, entry => {
    if (!record(entry) || !inside(entry) || !text(entry.sourceId) || ids.has(entry.sourceId) ||
        !validHumanSerial(entry.sourceId, nextHumanId) ||
        !text(entry.species) || !remainsSpecies.has(entry.species) || !optional(entry.name, text) ||
        !between(entry.decay, 0, 1) || (entry.species === 'human' && entry.decay === 1) ||
        !optional(entry.hideTaken, flag => entry.species !== 'human' && typeof flag === 'boolean')) return false
    const savedSpecies = archived.get(entry.sourceId)
    if (savedSpecies !== undefined && savedSpecies !== entry.species) return false
    ids.add(entry.sourceId)
    return true
  })
}

function validIslandHistory(world: Fields, cellCount: number): boolean {
  const translations = new Set<string>()
  if (!optional(world.wordbook, book => list(book, entry => {
    if (!record(entry) || !wordForm(entry.word) || !wordConcept(entry.concept)) return false
    const key = `${entry.concept}/${entry.word}`
    if (translations.has(key)) return false
    translations.add(key)
    return true
  }, wordbookLimit))) return false
  if (!optional(world.surfaceMoisture, moisture => between(moisture, 0, 1)) ||
      !optional(world.weatherControl, mode => mode === 'natural' || mode === 'wet' || mode === 'dry') ||
      !optional(world.burnRevision, uint32)) return false
  const forestSignal = (signal: unknown) => record(signal) && text(signal.fromId) &&
    text(signal.toId) && signal.fromId !== signal.toId && nonNegative(signal.at)
  if (!optional(world.forestPollen, trace => list(trace, forestSignal, 12)) ||
      !optional(world.forestStress, trace => list(trace, forestSignal, 24))) return false
  const cellIndex = (id: unknown) => finite(id) && Number.isInteger(id) && id >= 0 && id < cellCount
  if (!optional(world.burnScars, scars => Array.isArray(scars) && list(scars, cellIndex, cellCount) &&
      new Set(scars).size === scars.length)) return false
  const burning = new Set<number>()
  if (!optional(world.fires, fires => list(fires, fire => {
    if (!record(fire) || !finite(fire.cell) || !cellIndex(fire.cell) || burning.has(fire.cell) ||
        !between(fire.intensity, 0, 1) || !between(fire.fuel, 0, 1)) return false
    burning.add(fire.cell)
    return true
  }, cellCount))) return false
  return optional(world.journal, entries => list(entries, entry => record(entry) && nonNegative(entry.at) &&
    (entry.category === 'nature' || entry.category === 'human' || entry.category === 'divine') &&
    text(entry.message) && optional(entry.humanId, text) && optional(entry.newbornId, text) &&
    optional(entry.prayer, flag => flag === true && entry.category === 'human' && text(entry.humanId)), 120))
}

/** Validate data read back from IndexedDB before giving it to the engine or the renderer. */
export function isValidWorld(value: unknown, validatedTiles?: readonly Tile[]): value is World {
  if (!record(value)) return false
  const { width, height, tiles, maxGeneration, nextHumanId, elapsedSeconds } = value
  if (!positiveInteger(width) || !positiveInteger(height) || !Array.isArray(tiles) ||
      tiles.length !== width * height) return false
  if (!validIslandHistory(value, tiles.length) || !optional(value.hydrologyVersion, positiveInteger)) return false
  if (!uint32(value.seed) || !uint32(value.randomState) || !nonNegative(elapsedSeconds)) return false
  if (!positiveInteger(maxGeneration) || !positiveInteger(nextHumanId) ||
      !optional(value.nextAnimalId, positiveInteger) || !optional(value.nextResourceId, positiveInteger)) return false

  const inside = (point: Fields) => finite(point.x) && point.x >= 0 && point.x < width &&
    finite(point.y) && point.y >= 0 && point.y < height
  const ids = new Set<string>()
  const archived = new Map<string, string>()
  if (!optional(value.familyArchive, entries => validFamilyArchive(entries, archived, nextHumanId)) ||
      !optional(value.remains, entries => validRemains(entries, inside, ids, archived, nextHumanId))) return false
  const islands = new Set<string>()
  if (!list(value.islands, island => {
    if (!record(island) || !inside(island) || !text(island.id) || !islandIds.has(island.id) ||
        islands.has(island.id) || !text(island.name)) return false
    islands.add(island.id)
    return true
  }) || islands.size !== islandIds.size) return false
  if (tiles !== validatedTiles) {
    const land = new Set<string>()
    if (!list(tiles, tile => {
      if (!record(tile) || !between(tile.elevation, -1, 1)) return false
      if (tile.biome === 'deep_water' || tile.biome === 'shallow_water') return tile.island === null && tile.freshwater === undefined
      if (!text(tile.biome) || !landBiomes.has(tile.biome) || !text(tile.island) || !islands.has(tile.island)) return false
      if (tile.freshwater !== undefined && tile.freshwater !== 'river' &&
          tile.freshwater !== 'lake' && tile.freshwater !== 'spring') return false
      land.add(tile.island)
      return true
    }) || land.size !== islands.size) return false
  }

  function entities(group: unknown, check: (entry: Fields) => boolean, limit = Infinity): boolean {
    return list(group, entry => {
      if (!record(entry) || !inside(entry) || !text(entry.id) || ids.has(entry.id) || archived.has(entry.id) || !check(entry)) return false
      ids.add(entry.id)
      return true
    }, limit)
  }
  if (!optional(value.forestRecruits, recruits => entities(recruits, entry =>
    (entry.species === 'oak' || entry.species === 'alder') && nonNegative(entry.bornAt) &&
    positiveInteger(entry.generation) && Array.isArray(entry.parentIds) && validParents(entry.parentIds, entry.id), 24))) return false
  return entities(value.humans, entry => {
    // Births use this counter directly. Parents may have died and left the island.
    return text(entry.id) && human(entry, inside, maxGeneration, elapsedSeconds) && validHumanSerial(entry.id, nextHumanId)
  }) && entities(value.animals, entry => animal(entry, inside)) && entities(value.resources, resource)
}
