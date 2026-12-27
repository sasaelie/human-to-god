import { injuryLabels } from '../types/damage'
import { validSleepMemory } from '../engine/brain/sleepLearning'
import { DAYS_PER_YEAR } from '../engine/worldUnits'
import { maxRefuges, refugeIssues, refugeKinds } from '../engine/brain/refugeMemory'
import { validProjectMemory } from '../engine/brain/projectMemory'
import { validPlanning } from '../engine/brain/dynaPlanning'
import { validPassages } from '../engine/brain/routeLearning'
import { validDecisionTrail } from '../engine/brain/decisionTrace'
import { validCampPlan } from '../engine/illumination/campCooking'
import { workEffects, workRefusals, type WorkAction } from '../engine/workResult'
import { validHuts } from '../engine/illumination/huts'
import { validCanoes } from '../engine/illumination/canoes'
import { isWorkName, pursuits } from '../engine/illumination/mind'
import { validExplorationMemory } from '../engine/illumination/explorationMemory'
import { validShelterProject } from '../engine/illumination/projects'
import { measuredKnowledgeFields } from '../types/simulation'
import type { Tile, World } from '../types/simulation'
import { animalSpecies, isAnimalSpecies, isPredatorSpecies, isPreySpecies, treeSizes, treeSpeciesKinds } from '../types/simulation'
import { isNeuralContext, isNeuralMemory } from '../engine/brain/neuralMemory'
import { forestTrees, MAX_TREE_BRANCH_KG } from '../engine/forest'
import { MAX_CUT_KG, validTreeStock } from '../engine/woodcutting'
import { SHRUB_FIBER_CAPACITY_KG } from '../engine/systems/resourceSystem'
import { frenchWords, normalizeWord, personalWordLimit, wordbookLimit } from '../engine/language'
import { materialKinds } from '../types/materials'
import { materialGestures, practiceLimit } from '../types/materialPractice'
import { SALT_SOLUBILITY_KG_PER_KG_WATER } from '../types/chemistry'
import { boneYields, MATERIAL_HAND_LIMIT, MATERIAL_PART_LIMIT, MAX_PART_MASS } from '../engine/materials'
import { craterDepth, craterRadius, MAX_ASTEROIDS, MAX_TSUNAMIS, waveRange, WAVE_STEP_SECONDS } from '../engine/disasterTerrain'
import { GROUND_CLIMATE_BANDS, MAX_SNOW_CM, WAVE_GROUND_INTERVAL } from '../engine/climate'
import { APPARITION_DURATION_SECONDS, MAX_APPARITIONS } from '../engine/divinePresence'
import { ILLUMINATION_YEARS } from '../engine/humanLife'
import { validImplementMemory } from '../engine/huntingEquipment'
import { acceptsStock, implementLife, isImplementKind, shapingAbrasionLimit } from '../engine/implementUse'
import { validCaveSmoke } from '../engine/caveSmoke'
import { validTracks } from '../engine/tracks'
import { validWolfScents } from '../engine/scent'
import { maxFailedSurveys, maxSurveySectors, ordinaryTerrainPatches, surveySectorSize } from '../engine/ordinaryExploration'
import { isLocationObservation, MAX_LOCATION_SIGHTINGS, MAX_RESOURCE_SIGHTINGS } from '../engine/brain/resourceSightings'
import { validSensoryMemory } from '../types/sensoryMemory'
import { validCaveResidents } from '../engine/caves'
import { validShelterMemory } from '../types/shelterMemory'
import { PHYSIOLOGY } from '../engine/constants'
import { isFrozenFamilyRecord } from '../engine/family'
import { guideResponses } from '../types/apparitionMemory'

type Fields = Record<string, unknown>
type Check = (value: unknown) => boolean

const traits = ['speed', 'curiosity', 'caution', 'strength', 'sociability']
const topics = ['berry_safe', 'berry_toxic', 'prey', 'predator', 'human']
const islandIds = new Set(['main', 'northwest', 'southeast'])
const landBiomes = new Set(['sand', 'grass', 'forest', 'rock'])
const remainsSpecies = new Set(['human', ...animalSpecies])
const treeSpecies = new Set<string>(treeSpeciesKinds)
const sizeNames = new Set<string>(treeSizes)
const familySpecies = new Set([...remainsSpecies, ...treeSpecies, 'berry_safe', 'berry_toxic'])
const materialNames = new Set<string>(materialKinds)
const gestures = new Set<string>(materialGestures)
const consumedSources = new Set(['berry_safe', 'berry_toxic', 'prey', 'fresh_water', 'salt_water', 'rawMeat', 'cookedMeat'])
const bonesBySpecies = new Map<string, number>(Object.entries(boneYields))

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
  return record(value) && between(value.value, -1, 1) && between(value.confidence, 0, 1) &&
    measuredKnowledgeFields.every(field => value[field] === undefined || between(value[field], 0, 1))
}

function validMaterialKnowledge(entries: unknown): boolean {
  const seen = new Set<string>()
  return list(entries, entry => {
    if (!record(entry) || !text(entry.gesture) || !gestures.has(entry.gesture) ||
        !text(entry.material) || !materialNames.has(entry.material) || !knowledge(entry) || !between(entry.change, 0, 1) ||
        (entry.source !== 'experience' && entry.source !== 'testimony' && entry.source !== 'observation')) return false
    const usesPair = entry.gesture === 'rub' || entry.gesture === 'join'
    if (usesPair ? !text(entry.otherMaterial) || !materialNames.has(entry.otherMaterial) : entry.otherMaterial !== undefined) return false
    const key = [entry.gesture, entry.material, entry.otherMaterial].join(':')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }, practiceLimit)
}

function validWorkOutcome(value: Fields): boolean {
  if (!text(value.action) || !Object.hasOwn(workEffects, value.action) ||
      !optional(value.targetId, id => text(id) && id.length <= 160)) return false
  const noMetrics = value.massKg === undefined && value.energySpent === undefined &&
    value.progress === undefined && value.distance === undefined
  if (value.state === 'refused') return noMetrics && value.effect === undefined &&
    workRefusals.some(reason => reason === value.reason)
  const effects: readonly string[] = workEffects[value.action as WorkAction]
  if (value.reason !== undefined || !text(value.effect) || !effects.includes(value.effect)) return false
  if (value.state === 'pending') return value.effect === 'paddling' && noMetrics
  if (value.state !== 'performed' || !optional(value.energySpent, gauge)) return false
  const delivered = ['frameAdded', 'coverAdded', 'hutReady', 'billetSplit', 'hullWood', 'hullFiber',
    'portionCut', 'placedByFire', 'hearthWood', 'hearthStone', 'woodVentilated'].includes(value.effect)
  const progressed = ['frameAdded', 'coverAdded', 'hutReady', 'treeCut', 'treeFelled', 'hullShaped', 'hullReady'].includes(value.effect)
  const travelled = ['paddling', 'paddled', 'paddleInterrupted'].includes(value.effect)
  return (delivered ? finite(value.massKg) && value.massKg > 0 : value.massKg === undefined) &&
    (progressed ? between(value.progress, 0, 1) : value.progress === undefined) &&
    (travelled ? finite(value.distance) && value.distance > 0 && gauge(value.energySpent) : value.distance === undefined)
}

function validActionOutcome(value: unknown, now: number, inside: (point: Fields) => boolean): boolean {
  if (!record(value) || !between(value.at, 0, now)) return false
  if (value.kind === 'work') return validWorkOutcome(value)
  if (value.kind === 'move') {
    const direction = value.direction
    return (value.state === 'refused' || value.state === 'walking' || value.state === 'blocked' || value.state === 'arrived') &&
      nonNegative(value.distance) && record(value.position) && inside(value.position) && record(direction) &&
      finite(direction.x) && finite(direction.y) && Math.abs(Math.hypot(direction.x, direction.y) - 1) < 1e-8 &&
      optional(value.materialSite, site => record(site) && text(site.id) && text(site.kind) && materialNames.has(site.kind))
  }
  if (value.kind === 'manipulate') {
    const action = value.action
    if (!record(action) || !text(action.gesture) || !gestures.has(action.gesture) || !text(action.targetId)) return false
    const paired = action.gesture === 'rub' || action.gesture === 'join'
    if (paired ? !text(action.otherId) || action.otherId === action.targetId : action.otherId !== undefined) return false
    if (action.material !== undefined && (action.gesture !== 'detach' || !text(action.material) || !materialNames.has(action.material))) return false
    return optional(value.effect, effect => record(effect) && effect.gesture === action.gesture &&
      text(effect.material) && materialNames.has(effect.material) &&
      (paired ? text(effect.otherMaterial) && materialNames.has(effect.otherMaterial) : effect.otherMaterial === undefined) &&
      gauge(effect.energySpent) && nonNegative(effect.massMoved) && between(effect.abrasionGain, 0, 1) &&
      typeof effect.joined === 'boolean' && typeof effect.success === 'boolean')
  }
  if (value.kind !== 'contact' || (value.action !== 'interact' && value.action !== 'eatStored' && value.action !== 'eatMeat') ||
      (value.action === 'eatStored' ? value.targetId !== undefined : !text(value.targetId))) return false
  if (value.state === 'refused') return value.consumption === undefined
  return value.state === 'performed' && optional(value.consumption, effect => record(effect) && text(effect.source) &&
    consumedSources.has(effect.source) && ['deltaHunger', 'deltaThirst', 'deltaEnergy', 'deltaHealth']
      .every(key => between(effect[key], -100, 100)))
}

function validCooperation(value: unknown, owner: unknown, inside: (point: Fields) => boolean, now: number): boolean {
  const otherPerson = (id: unknown) => text(id) && id !== owner
  const observation = (entry: unknown): entry is Fields => record(entry) && text(entry.predatorId) &&
    inside(entry) && between(entry.at, 0, now) && between(entry.strength, 0, 1)
  const peers = new Set<string>()
  return record(value) && optional(value.nextCallAt, nonNegative) && optional(value.nextDisplayAt, nonNegative) &&
    optional(value.displayKnowledge, knowledge) &&
    optional(value.rally, rally => record(rally) && text(rally.predatorId) && between(rally.at, 0, now) &&
      optional(rally.leaderId, otherPerson)) &&
    optional(value.lastFollow, follow => record(follow) && otherPerson(follow.leaderId) && text(follow.predatorId) &&
      between(follow.at, 0, now) && optional(follow.hurt, flag => flag === true)) &&
    optional(value.sighting, observation) &&
    optional(value.witnesses, witnesses => !!value.sighting && list(witnesses, otherPerson, 8)) &&
    optional(value.warning, warning => observation(warning) && otherPerson(warning.fromId) &&
      optional(warning.confirmed, flag => flag === true)) &&
    optional(value.ties, ties => list(ties, tie => {
      if (!record(tie) || !text(tie.id) || tie.id === owner || peers.has(tie.id) || !between(tie.trust, 0, 1)) return false
      peers.add(tie.id)
      return true
    }, 4))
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

function validMind(value: unknown, width: number, height: number, elapsed: number, inside: (point: Fields) => boolean): boolean {
  const need = (n: unknown) => n === 'water' || n === 'food'
  const at = (n: unknown) => between(n, 0, elapsed + 1e-8)
  const note = (s: unknown) => text(s) && s.length <= 240
  const place = (p: unknown) => record(p) && inside(p)
  const checkedSites = (sites: unknown) => list(sites, p => record(p) && inside(p) && need(p.need) && at(p.at), 6)
  if (!record(value) || !optional(value.project, p => validShelterProject(p, width, height)) ||
      !optional(value.terrain, terrain => validExplorationMemory(terrain, width, height)) ||
      !optional(value.checkedSites, checkedSites) ||
      !optional(value.camp, camp => validCampPlan(camp, width, height)) ||
      !optional(value.work, work => record(work) && isWorkName(work.name) && optional(work.paused, paused => paused === true) &&
        (work.name === 'hearth' ? typeof work.cell === 'number' && uint32(work.cell) && work.cell < width * height : work.cell === undefined)) ||
      !optional(value.hutTrip, trip => record(trip) && place(trip.site) && (trip.need === 'frame' || trip.need === 'cover')) ||
      !optional(value.toolStones, items => list(items, place, 4)) ||
      !optional(value.woodTrip, p => record(p) && (p.project === 'cabane' || p.project === 'pirogue') &&
        text(p.treeId) && p.treeId.length <= 160 && place(p.origin) && at(p.startedAt) && optional(p.destination, place) &&
        optional(p.finished, flag => flag === true)) ||
      !optional(value.flints, items => list(items, p => record(p) && inside(p) && text(p.id), 6)) || !optional(value.survey, place) ||
      !optional(value.visited, items => list(items, place, 16)) ||
      !optional(value.occupation, o => record(o) && pursuits.some(kind => kind === o.focus) && at(o.since) &&
        record(o.attempted) && Object.entries(o.attempted).every(([key, time]) => pursuits.some(kind => kind === key) && at(time))) ||
      !optional(value.refugeTrip, t => record(t) && inside(t) && nonNegative(t.distance) && (t.against === 'cold' || t.against === 'heat')) ||
      !optional(value.suspended, s => s === true) || !optional(value.thought, note) || !optional(value.history, h => list(h, note, 6)) ||
      !optional(value.landmarks, l => list(l, p => record(p) && inside(p) && need(p.kind) && at(p.at), 12))) return false
  return optional(value.survival, s => record(s) && need(s.need) && at(s.since) && optional(s.lastLevel, gauge) &&
    optional(s.preparation, p => record(p) && inside(p) && between(p.steps, 0, 3) && Number.isInteger(p.steps) &&
      between(p.quality, 0, 1) && at(p.startedAt)) && optional(s.hunt, h => record(h) && text(h.id) && nonNegative(h.distance) && at(h.progressAt) && optional(h.retryAt, nonNegative)) &&
    optional(s.searching, v => v === true) && optional(s.destination, p => record(p) && inside(p) && optional(p.id, text)) &&
    optional(s.evidence, source => source === 'seen' || source === 'remembered' || source === 'reported') &&
    optional(s.rejected, checkedSites))
}

function validOrdinaryExploration(value: unknown, width: number, height: number, elapsed: number,
  inside: (point: Fields) => boolean): boolean {
  const at = (time: unknown) => between(time, 0, elapsed + 1e-8)
  const columns = Math.ceil(width / surveySectorSize)
  const sectors = new Set<number>()
  return record(value) && Array.isArray(value.terrain) && value.terrain.length <= ordinaryTerrainPatches &&
    validExplorationMemory(value.terrain, width, height) && list(value.visits, visit => {
      if (!record(visit) || !finite(visit.x) || !finite(visit.y) || !inside(visit) || !at(visit.at)) return false
      const sector = Math.floor(visit.y / surveySectorSize) * columns + Math.floor(visit.x / surveySectorSize)
      if (sectors.has(sector)) return false
      sectors.add(sector)
      return true
    }, maxSurveySectors) && optional(value.destination, place => record(place) && inside(place) &&
      at(place.progressAt) && nonNegative(place.remaining)) && optional(value.failed, sites => list(sites, place =>
      record(place) && inside(place) && at(place.at), maxFailedSurveys))
}

function validResourceSightings(value: unknown, elapsed: number, inside: (point: Fields) => boolean): boolean {
  return list(value, sighting => record(sighting) && inside(sighting) &&
    (sighting.kind === 'fresh_water' || sighting.kind === 'salt_water' || sighting.kind === 'berry_safe' || sighting.kind === 'berry_toxic') &&
    optional(sighting.directPathBlocked, blocked => blocked === true) &&
    between(sighting.seenAt, 0, elapsed + 1e-8) && optional(sighting.checkedEmptyAt, at =>
      finite(sighting.seenAt) && between(at, sighting.seenAt, elapsed + 1e-8)), MAX_RESOURCE_SIGHTINGS)
}

function validLocationSightings(value: unknown, elapsed: number, inside: (point: Fields) => boolean): boolean {
  return list(value, sighting => record(sighting) && inside(sighting) && isLocationObservation(sighting) &&
    sighting.objectId === undefined && sighting.inReach === undefined && sighting.gestures === undefined && sighting.contact === undefined &&
    between(sighting.seenAt, 0, elapsed + 1e-8) && optional(sighting.lastPresentAt, at =>
      finite(sighting.seenAt) && between(at, 0, sighting.seenAt)) &&
    optional(sighting.handledAt, at => sighting.family === 'material' && between(at, 0, elapsed + 1e-8)) &&
    optional(sighting.checkedEmptyAt, at => finite(sighting.seenAt) && between(at, sighting.seenAt, elapsed + 1e-8)),
  MAX_LOCATION_SIGHTINGS)
}

function validHealthHistory(data: unknown, archived = false): boolean {
  if (!record(data) || !record(data.losses) || !gauge(data.initial) || !nonNegative(data.healed)) return false
  let total = 0
  for (const [kind, amount] of Object.entries(data.losses)) {
    if (!Object.hasOwn(injuryLabels, kind) || !nonNegative(amount)) return false
    total += amount
  }
  return Number.isFinite(total) && total <= data.initial + data.healed + 1e-6 &&
    optional(data.finalLoss, amount => archived && gauge(amount) && amount > 0 && amount <= total + 1e-6)
}

function human(person: Fields, inside: (point: Fields) => boolean, maxGeneration: number, elapsedSeconds: number, width: number, height: number): boolean {
  const encounter = (value: unknown): value is Fields => record(value) && text(value.sourceId) &&
    inside(value) && between(value.at, 0, elapsedSeconds)
  if (!optional(person.sex, sex => sex === 'female' || sex === 'male') ||
      !optional(person.courtshipAttempt, a => record(a) && text(a.targetId) && a.targetId !== person.id &&
        between(a.startedAt, 0, elapsedSeconds) && optional(a.retryAt, nonNegative))) return false
  if (!optional(person.courtship, signal => record(signal) && text(signal.targetId) && signal.targetId !== person.id &&
      between(signal.at, 0, elapsedSeconds) && gauge(signal.healthAtChoice))) return false
  if (!optional(person.sleepDebt, gauge) || !optional(person.smokeLoad, dose => between(dose, 0, 1)) ||
      !validSensoryMemory(person.sensoryMemory, elapsedSeconds, point => inside({ ...point }))) return false
  if (!optional(person.apparitionMemory, memory => record(memory) &&
      optional(memory.fright, sight => encounter(sight) && between(sight.strength, 0, 1)) &&
      optional(memory.guide, sight => encounter(sight) && guideResponses.some(response => response === sight.response)) &&
      optional(memory.guideTrust, knowledge))) return false
  if (!optional(person.implementMemory, validImplementMemory) || !validShelterMemory(person, elapsedSeconds, inside, MATERIAL_PART_LIMIT)) return false
  if (!optional(person.materialKnowledge, validMaterialKnowledge) ||
      !optional(person.cooperation, exchanges => validCooperation(exchanges, person.id, inside, elapsedSeconds))) return false
  if (!optional(person.language, language => validLanguage(language, inside, elapsedSeconds))) return false
  if (person.kind !== 'human' || !text(person.name) || !positiveInteger(person.generation) ||
      person.generation > maxGeneration) return false
  if (![person.health, person.hunger, person.energy].every(gauge)) return false
  if (!optional(person.fatalInjury, reason => person.health === 0 && text(reason))) return false
  if (!optional(person.illuminationMind, mind => person.illuminatedAtAge !== undefined && validMind(mind, width, height, elapsedSeconds, inside)) ||
      !optional(person.moveWaypoint, point => record(point) && inside(point))) return false
  if (person.illuminatedAtAge === undefined) {
    if (!gauge(person.age)) return false
  } else if (!between(person.illuminatedAtAge, 0, PHYSIOLOGY.maxAge) ||
      !between(person.age, person.illuminatedAtAge, PHYSIOLOGY.maxAge + ILLUMINATION_YEARS)) return false
  if (!optional(person.thought, thought => record(thought) && between(thought.at, 0, elapsedSeconds) &&
      text(thought.text) && thought.text.length <= 240)) return false
  if (!optional(person.consolidation, memory => validSleepMemory(memory, elapsedSeconds))) return false
  if (!optional(person.projectMemory, memory => person.illuminatedAtAge !== undefined && validProjectMemory(memory, elapsedSeconds))) return false
  if (!optional(person.planning, memory => validPlanning(memory, width, height, elapsedSeconds))) return false
  if (!optional(person.passages, entries => validPassages(entries, width, height, elapsedSeconds))) return false
  if (!optional(person.decisionTrail, trail => validDecisionTrail(trail, elapsedSeconds))) return false
  if (!optional(person.lastAction, outcome => validActionOutcome(outcome, elapsedSeconds, inside))) return false
  if (!optional(person.exploration, exploration => validOrdinaryExploration(exploration, width, height, elapsedSeconds, inside)) ||
      !optional(person.resourceSightings, sightings => validResourceSightings(sightings, elapsedSeconds, inside)) ||
      !optional(person.locationSightings, sightings => validLocationSightings(sightings, elapsedSeconds, inside))) return false
  if (!optional(person.neuralMemory, memory => isNeuralMemory(memory, elapsedSeconds, point => inside({ x: point.x, y: point.y }), person.illuminatedAtAge !== undefined)) ||
      !optional(person.restStartContext, context => isNeuralContext(context, elapsedSeconds))) return false
  const thermalIndex = (value: unknown) => between(value, -100, 100)
  if (!optional(person.thermalLoad, thermalIndex) || !optional(person.previousThermalLoad, thermalIndex) ||
      !optional(person.hideWarmth, knowledge) || !optional(person.wornTrial, trial =>
        record(trial) && inside(trial) && between(trial.at, 0, elapsedSeconds) &&
        isAnimalSpecies(trial.hide) && thermalIndex(trial.initialLoad) && thermalIndex(trial.uncoveredLoad) &&
        (trial.weather === 'clear' || trial.weather === 'rain' || trial.weather === 'snow') &&
        optional(trial.ambientExchange, finite) && optional(trial.learned, flag => flag === true))) return false
  if (!optional(person.sawMeatCook, flag => flag === true) || !optional(person.mealKnowledge, entry =>
    record(entry) && Object.keys(entry).every(kind => kind === 'raw' || kind === 'cooked') &&
    optional(entry.raw, knowledge) && optional(entry.cooked, knowledge))) return false
  if (!optional(person.wetness, gauge) || !optional(person.thirst, gauge) || !optional(person.waterKnowledge, entry =>
    record(entry) && knowledge(entry.fresh_water) && knowledge(entry.salt_water))) return false
  if (![person.slowRemaining, person.reproductionCooldown].every(nonNegative)) return false

  if (!optional(person.barkGuard, value => typeof value === 'boolean') ||
      !optional(person.guardKnowledge, knowledge)) return false
  if (!optional(person.craftKnowledge, knowledge) || !optional(person.basket, basket => record(basket) &&
      (basket.berry === undefined || basket.berry === 'berry_safe' || basket.berry === 'berry_toxic'))) return false

  if (!validParents(person.parentIds, person.id) || !optional(person.hide, isAnimalSpecies) ||
      !optional(person.hideKnowledge, knowledge)) return false
  if (!optional(person.belief, belief => record(belief) && between(belief.confidence, 0, 1) &&
    (belief.source === 'revelation' || belief.source === 'testimony') &&
    optional(belief.fromId, text) && optional(belief.fromName, text))) return false

  const dna = person.dna
  const table = person.knowledge
  if (!record(dna) || !traits.every(trait => between(dna[trait], 0.1, 1))) return false
  if (!record(table) || !topics.every(topic => knowledge(table[topic]))) return false
  if (!list(person.spatialMemory, memory => record(memory) && inside(memory) &&
      (memory.kind === 'food' || memory.kind === 'danger' || memory.kind === 'water' ||
       (memory.kind === 'ingestionRisk' && (memory.consumedKind === 'berry_safe' || memory.consumedKind === 'berry_toxic' ||
         memory.consumedKind === 'fresh_water' || memory.consumedKind === 'salt_water')) ||
       memory.kind === 'coldRelief' || memory.kind === 'coldStress' || memory.kind === 'heatRelief' || memory.kind === 'heatStress') &&
      nonNegative(memory.timestamp) && optional(memory.source, source => source === 'reported') &&
      optional(memory.observedAir, air => between(air, -100, 100)) &&
      optional(memory.thermalConfidence, confidence => between(confidence, 0, 1)) && between(memory.strength, 0, 1), 12)) return false
  if (!optional(person.healthHistory, value => validHealthHistory(value))) return false
  if (!optional(person.retreat, t => record(t) && inside(t) && text(t.id) && between(t.at, 0, elapsedSeconds) &&
      nonNegative(t.range) && optional(t.referenceRate, finite) && between(t.failures, 0, 8) && Number.isInteger(t.failures) &&
      record(t.direction) && between(t.direction.x, -1, 1) && between(t.direction.y, -1, 1))) return false
  if (!optional(person.refuges, entries => list(entries, place => record(place) && inside(place) &&
      refugeKinds.some(k => k === place.kind) && (place.against === 'cold' || place.against === 'heat') &&
      between(place.at, 0, elapsedSeconds) && between(place.air, -100, 100) &&
      between(place.equilibrium, -100, 100) && between(place.confidence, 0, 1) &&
      between(place.relief, 0, 100) && optional(place.issue, issue => refugeIssues.some(k => k === issue)) &&
      optional(place.restedAt, at => between(at, 0, elapsedSeconds)), maxRefuges))) return false
  if (!list(person.logs, text, 10)) return false

  const activity = person.activity
  if (activity !== undefined && activity !== 'idle' && activity !== 'acting' && activity !== 'sleeping') return false
  return optional(person.moveDirection, direction => record(direction) && finite(direction.x) && finite(direction.y)) &&
    optional(person.nextDecisionAt, nonNegative) && optional(person.nextSocialAt, nonNegative) &&
    optional(person.restStartEnergy, gauge) && optional(person.restStartHealth, gauge) &&
    optional(person.restingHealthGained, gauge) && optional(person.restKnowledge, knowledge)
}

function animal(entry: Fields, inside: (point: Fields) => boolean, now: number): boolean {
  if (!optional(entry.scentWatch, watch => entry.species === 'deer' && record(watch) && between(watch.at, 0, now) &&
        between(watch.strength, 0, 1) && watch.strength > 0) ||
      !optional(entry.smokeLoad, dose => between(dose, 0, 1)) ||
      !optional(entry.fireInjury, injury => record(injury) && between(injury.at, 0, now) && between(injury.strength, 0, 1) &&
        optional(injury.spot, point => record(point) && inside(point))) ||
      !optional(entry.fireEncounter, sight => record(sight) && inside(sight) && between(sight.at, 0, now) && text(sight.cueId) &&
        (sight.source === 'hearth' || sight.source === 'wildfire' || sight.source === 'torch') &&
        (sight.reaction === 'hesitate' || sight.reaction === 'circle' || sight.reaction === 'retreat') &&
        optional(sight.towardHumanId, text))) return false
  const speciesMatches = (entry.kind === 'prey' && isPreySpecies(entry.species)) ||
    (entry.kind === 'predator' && isPredatorSpecies(entry.species))
  if (!speciesMatches || !optional(entry.health, health => gauge(health) && health !== 0) ||
      !optional(entry.hunger, gauge) || !optional(entry.thirst, gauge) || !optional(entry.energy, gauge) ||
      !optional(entry.thermalLoad, load => between(load, -100, 100)) ||
      !optional(entry.bodyActivity, activity => activity === 'drinking' || activity === 'resting' || activity === 'sheltering') ||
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
    optional(entry.fiberReserveKg, mass => between(mass, 0, SHRUB_FIBER_CAPACITY_KG)) &&
    optional(entry.parentIds, parents => validParents(parents, entry.id)) && optional(entry.generation, positiveInteger) &&
    optional(entry.germinatesAt, nonNegative) && optional(entry.pollination, pollen => record(pollen) &&
      text(pollen.partnerId) && pollen.partnerId !== entry.id && nonNegative(pollen.at)) &&
    optional(entry.stressSignal, signal => record(signal) && text(signal.fromId) && signal.fromId !== entry.id && nonNegative(signal.at))
}

function humanSerial(id: string): number {
  const serial = /^human-(\d+)$/.exec(id)
  return serial ? Number(serial[1]) : 0
}

function validHumanSerial(id: string, nextHumanId: number): boolean {
  return humanSerial(id) < nextHumanId
}

type ArchivedIndividual = Fields & { id: string; species: string; generation: number; parentIds: readonly [string, string] | null }
function validArchiveEntry(entry: unknown, at: number): entry is ArchivedIndividual {
  return record(entry) && text(entry.id) && text(entry.label) && text(entry.species) && familySpecies.has(entry.species) &&
    positiveInteger(entry.generation) && validParents(entry.parentIds, entry.id) &&
    optional(entry.death, death => (entry.species === 'human' || isAnimalSpecies(entry.species)) && record(death) && text(death.cause) &&
      between(death.at, 0, at + 1e-8) && (entry.species === 'human' ? nonNegative(death.age) : optional(death.age, nonNegative)) &&
      optional(death.healthHistory, data => entry.species === 'human' && validHealthHistory(data, true)) &&
      list(death.logs, text, 10) && optional(death.decisions, entries => entry.species === 'human' && list(entries, text, 6)))
}

function parentMatches(parent: Fields, species: unknown, generation: unknown): boolean {
  return (parent.species ?? parent.kind) === species &&
    (!finite(parent.generation) || !finite(generation) || parent.generation < generation)
}

interface ExpectedParent { species: string | null; youngerGeneration: number }

/** Index only the immutable prefix. New living identities still have to match old references. */
export class FamilyArchiveValidation {
  private entries: readonly unknown[] = []
  private reusable = true
  private highestSerial = 0
  private latestDeath = 0
  private archived = new Map<string, Fields>()
  private missing = new Map<string, ExpectedParent>()

  index(input: unknown, nextHumanId: number, at: number): ReadonlyMap<string, Fields> | undefined {
    const entries = input === undefined ? [] : input
    if (!Array.isArray(entries)) return
    const append = this.reusable && this.entries.length <= entries.length && this.entries.every((entry, index) => entry === entries[index])
    let highestSerial = append ? this.highestSerial : 0
    let latestDeath = append ? this.latestDeath : 0
    let reusable = true
    const first = append ? this.entries.length : 0
    const added = new Map<string, ArchivedIndividual>()
    const newExpectations = new Map<string, ExpectedParent>()
    for (let index = first; index < entries.length; index++) {
      const entry: unknown = entries[index]
      if (!validArchiveEntry(entry, at) || added.has(entry.id) || (append && this.archived.has(entry.id))) return
      highestSerial = Math.max(highestSerial, humanSerial(entry.id))
      if (record(entry.death) && finite(entry.death.at)) latestDeath = Math.max(latestDeath, entry.death.at)
      reusable &&= isFrozenFamilyRecord(entry)
      added.set(entry.id, entry)
    }
    if (highestSerial >= nextHumanId || latestDeath > at + 1e-8) return
    for (const [id, entry] of added) {
      if (append && !this.accepts(id, entry)) return
      for (const parentId of entry.parentIds ?? []) {
        const parent = added.get(parentId) ?? (append ? this.archived.get(parentId) : undefined)
        if (parent) {
          if (!parentMatches(parent, entry.species, entry.generation)) return
        } else {
          const previous = newExpectations.get(parentId) ?? (append ? this.missing.get(parentId) : undefined)
          newExpectations.set(parentId, {
            species: previous && previous.species !== entry.species ? null : entry.species,
            youngerGeneration: Math.min(entry.generation, previous?.youngerGeneration ?? Infinity),
          })
        }
      }
    }
    if (!append) {
      this.archived.clear()
      this.missing.clear()
    }
    for (const [id, entry] of added) {
      this.archived.set(id, entry)
      this.missing.delete(id)
    }
    for (const [id, expected] of newExpectations) this.missing.set(id, expected)
    if (!append || first !== entries.length) this.entries = entries.slice()
    this.reusable = reusable
    this.highestSerial = highestSerial
    this.latestDeath = latestDeath
    return this.archived
  }

  accepts(id: string, parent: Fields): boolean {
    const expected = this.missing.get(id)
    return !expected || parentMatches(parent, expected.species, expected.youngerGeneration)
  }

  reuseFrozenEntries(): void {
    this.reusable = this.entries.every(entry => record(entry) && isFrozenFamilyRecord(entry))
  }
}

function validRemains(
  entries: unknown, inside: (point: Fields) => boolean, ids: Set<string>, archived: ReadonlyMap<string, Fields>,
  present: Map<string, Fields>, nextHumanId: number,
): boolean {
  return list(entries, entry => {
    if (!record(entry) || !inside(entry) || !text(entry.sourceId) || ids.has(entry.sourceId) ||
        !validHumanSerial(entry.sourceId, nextHumanId) ||
        !text(entry.species) || !remainsSpecies.has(entry.species) || !optional(entry.name, text) ||
        !between(entry.decay, 0, 1) || (entry.species === 'human' && entry.decay === 1) ||
        !optional(entry.meatTaken, flag => entry.species !== 'human' && typeof flag === 'boolean') ||
        !optional(entry.hideTaken, flag => entry.species !== 'human' && typeof flag === 'boolean')) return false
    const availableBones = bonesBySpecies.get(entry.species) ?? 0
    if (!optional(entry.bonesTaken, count => between(count, 0, availableBones) && Number.isInteger(count))) return false
    const savedSpecies = archived.get(entry.sourceId)?.species
    if (savedSpecies !== undefined && savedSpecies !== entry.species) return false
    if (savedSpecies === undefined) present.set(entry.sourceId, entry)
    ids.add(entry.sourceId)
    return true
  })
}

function validFamilyLinks(validation: FamilyArchiveValidation, archived: ReadonlyMap<string, Fields>,
  present: ReadonlyMap<string, Fields>): boolean {
  for (const [id, child] of present) {
    if (!validation.accepts(id, child)) return false
    if (!Array.isArray(child.parentIds)) continue
    const species = child.species ?? child.kind
    const generation = child.generation
    for (const id of child.parentIds) {
      const parent = typeof id === 'string' ? present.get(id) ?? archived.get(id) : undefined
      // Old saves may still name a parent whose full identity was never archived.
      if (!parent) continue
      if (!parentMatches(parent, species, generation)) return false
    }
  }
  return true
}

function objectSerial(id: unknown): number {
  if (!text(id) || !/^object-[1-9]\d*$/.test(id)) return 0
  const serial = Number(id.slice('object-'.length))
  return positiveInteger(serial) ? serial : 0
}

function validObjects(world: Fields, inside: (point: Fields) => boolean, living: ReadonlyMap<string, Fields>,
  occupiedIds: Set<string>, archived: ReadonlyMap<string, Fields>): boolean {
  const hands = new Map<string, number>()
  const wearing = new Set<string>()
  const tools = new Set<string>()
  const nextId = world.nextObjectId
  if (!optional(nextId, positiveInteger) ||
      !optional(world.materialStockPending, flag => flag === true && Array.isArray(world.objects))) return false
  return optional(world.objects, objects => list(objects, object => {
    if (!record(object) || !record(object.location) || !text(object.id) ||
        !between(object.wetness, 0, 1) || !between(object.abrasion, 0, 1) ||
        !Array.isArray(object.parts) || !record(object.parts[0]) || object.parts[0].id !== object.id) return false
    const location = object.location
    const tool = location.tool
    const craft = object.implement
    if (craft !== undefined) {
      const part = object.parts[0]
      const stock = materialKinds.find(kind => kind === part.kind)
      if (!record(craft) || !isImplementKind(craft.kind) || !between(craft.uses, 0, implementLife) || !Number.isInteger(craft.uses) ||
          object.parts.length !== 1 || !stock || !finite(part.mass) || !acceptsStock(craft.kind, stock, part.mass) ||
          part.fireStone !== undefined || part.lit !== undefined || tool !== undefined || location.worn !== undefined ||
          (craft.uses === 0 ? object.abrasion !== 1 : object.abrasion >= shapingAbrasionLimit)) return false
    }
    if (tool !== undefined && ((tool !== 'basket' && tool !== 'barkGuard') || object.parts.length !== 1 ||
        object.parts[0].kind !== (tool === 'basket' ? 'fiber' : 'branch'))) return false
    if (location.kind === 'carried') {
      if (!text(location.humanId) || location.x !== undefined || location.y !== undefined || location.berry !== undefined) return false
      const owner = living.get(location.humanId)
      if (!owner) return false
      if (tool === 'basket' || tool === 'barkGuard') {
        if (location.worn !== undefined || !owner[tool]) return false
        const slot = location.humanId + '/' + tool
        if (tools.has(slot)) return false
        tools.add(slot)
      } else if (record(craft)) {
        const slot = location.humanId + '/' + craft.kind
        if (!craft.uses || tools.has(slot)) return false
        tools.add(slot)
      } else if (location.worn === undefined) {
        const count = (hands.get(location.humanId) ?? 0) + 1
        if (count > MATERIAL_HAND_LIMIT) return false
        hands.set(location.humanId, count)
      } else {
        const hide = object.parts[0]
        if (location.worn !== true || wearing.has(location.humanId) || object.parts.length !== 1 || hide.kind !== 'hide' ||
            !text(hide.species) || hide.species !== owner.hide || hide.fragmentOf !== undefined) return false
        wearing.add(location.humanId)
      }
    } else if (location.kind !== 'ground' || !inside(location) || location.humanId !== undefined || location.worn !== undefined ||
        !optional(location.berry, berry => tool === 'basket' && (berry === 'berry_safe' || berry === 'berry_toxic'))) return false
    return list(object.parts, part => {
      if (!record(part) || !text(part.id) || !text(part.kind) || !materialNames.has(part.kind) ||
          !finite(part.mass) || part.mass <= 0 || part.mass > MAX_PART_MASS ||
          !optional(part.sourceId, text) || !optional(part.heatExposure, heat => between(heat, 0, 5)) ||
          occupiedIds.has(part.id) || archived.has(part.id)) return false
      if (!optional(part.woodForm, shape => shape === 'billet' && part.kind === 'branch' && text(part.sourceId)) ||
          !optional(part.cooked, amount => part.kind === 'meat' && between(amount, 0, 1)) ||
          !optional(part.decay, amount => part.kind === 'meat' && between(amount, 0, 1)) ||
          !optional(part.fireStone, flag => flag === true && part.kind === 'stone') ||
          !optional(part.lit, flag => flag === true && part.kind === 'branch') ||
          !optional(part.species, species => part.kind === 'hide' && isAnimalSpecies(species)) ||
          !optional(part.fragmentOf, id => (part.kind === 'bone' || part.kind === 'hide' || part.kind === 'branch' || part.kind === 'charcoal') &&
            id !== part.id && objectSerial(id) > 0)) return false
      const serial = objectSerial(part.id)
      if (!serial || (typeof nextId === 'number' && serial >= nextId)) return false
      occupiedIds.add(part.id)
      return true
    }, MATERIAL_PART_LIMIT)
  }))
}

function validBrine(world: Fields, inside: (point: Fields) => boolean): boolean {
  const ids = new Set<string>()
  const maxCapacityKg = 100
  return optional(world.emittedMatterKg, nonNegative) && optional(world.brinePools, pools => list(pools, pool => {
    if (!record(pool) || !text(pool.id) || !/^brine-[1-9]\d*$/.test(pool.id) || ids.has(pool.id) ||
        !inside(pool) || !between(pool.capacityKg, 0, maxCapacityKg) || pool.capacityKg === 0 ||
        !between(pool.waterKg, 0, pool.capacityKg) || !between(pool.dissolvedSaltKg, 0, maxCapacityKg * SALT_SOLUBILITY_KG_PER_KG_WATER) ||
        !optional(pool.runoffSaltKg, nonNegative)) return false
    ids.add(pool.id)
    return true
  }, 3))
}

function validIslandHistory(world: Fields, cellCount: number): boolean {
  if (!validCaveResidents(world.caveResidents) || !optional(world.fireStonesSeeded, flag => flag === true)) return false
  const translations = new Set<string>()
  if (!optional(world.wordbook, book => list(book, entry => {
    if (!record(entry) || !wordForm(entry.word) || !wordConcept(entry.concept)) return false
    const key = `${entry.concept}/${entry.word}`
    if (translations.has(key)) return false
    translations.add(key)
    return true
  }, wordbookLimit))) return false
  const bands = (values: unknown, maximum: number) => Array.isArray(values) && values.length === GROUND_CLIMATE_BANDS &&
    list(values, entry => between(entry, 0, maximum), GROUND_CLIMATE_BANDS)
  if (!optional(world.groundClimate, ground => record(ground) && bands(ground.snowCm, MAX_SNOW_CM) &&
      bands(ground.soilMoisture, 1))) return false
  if (!optional(world.surfaceMoisture, moisture => between(moisture, 0, 1)) ||
      !optional(world.weatherControl, mode => mode === 'natural' || mode === 'wet' || mode === 'dry') ||
      !optional(world.burnRevision, uint32)) return false
  const forestSignal = (signal: unknown) => record(signal) && text(signal.fromId) &&
    text(signal.toId) && signal.fromId !== signal.toId && nonNegative(signal.at)
  if (!optional(world.forestPollen, trace => list(trace, forestSignal, 12)) ||
      !optional(world.forestStress, trace => list(trace, forestSignal, 24))) return false
  const cellIndex = (id: unknown) => finite(id) && Number.isInteger(id) && id >= 0 && id < cellCount
  if (!optional(world.waveGround, ground => {
    if (!record(ground) || !between(ground.elapsed, 0, WAVE_GROUND_INTERVAL)) return false
    const seen = new Set<number>()
    return list(ground.cells, patch => {
      if (!record(patch) || !finite(patch.cell) || !cellIndex(patch.cell) || seen.has(patch.cell) ||
          !between(patch.snowCm, 0, MAX_SNOW_CM) || !between(patch.soilMoisture, 0, 1)) return false
      seen.add(patch.cell)
      return true
    }, cellCount)
  })) return false
  if (!optional(world.burnScars, scars => Array.isArray(scars) && list(scars, cellIndex, cellCount) &&
      new Set(scars).size === scars.length)) return false
  const burning = new Set<number>()
  if (!optional(world.fires, fires => list(fires, fire => {
    if (!record(fire) || !finite(fire.cell) || !cellIndex(fire.cell) || burning.has(fire.cell) ||
        !optional(fire.hearth, flag => flag === true) || !between(fire.intensity, 0, 1) || !between(fire.fuel, 0, 1)) return false
    burning.add(fire.cell)
    return true
  }, cellCount))) return false
  return optional(world.journal, entries => list(entries, entry => record(entry) && nonNegative(entry.at) &&
    (entry.category === 'nature' || entry.category === 'human' || entry.category === 'divine') &&
    text(entry.message) && optional(entry.individualId, text) && optional(entry.humanId, text) && optional(entry.newbornId, text) &&
    optional(entry.prayer, flag => flag === true && entry.category === 'human' && text(entry.humanId)), 120))
}

function validDisasters(world: Fields, tiles: unknown[], width: number, at: number, inside: (point: Fields) => boolean): boolean {
  const centered = (point: Fields): point is Fields & { x: number; y: number } => inside(point) && finite(point.x) && finite(point.y) &&
    point.x % 1 === 0.5 && point.y % 1 === 0.5
  const projectile = (entry: unknown): entry is Fields & { charge: number; startedAt: number } => record(entry) && inside(entry) &&
    between(entry.charge, 0, 1) && between(entry.startedAt, 0, at)
  const craterCenters = new Set<number>()
  if (!optional(world.fallingAsteroids, incoming => list(incoming, projectile, MAX_ASTEROIDS)) ||
      !optional(world.craters, craters => list(craters, crater => {
        if (!record(crater) || !centered(crater) ||
            !between(crater.radius, craterRadius(0), craterRadius(1)) ||
            !between(crater.depth, craterDepth(0), craterDepth(1))) return false
        const cell = Math.floor(crater.y) * width + Math.floor(crater.x)
        if (craterCenters.has(cell)) return false
        craterCenters.add(cell)
        return true
      }, tiles.length))) return false
  const maxRange = waveRange(1)
  const waveLimit = Math.min(tiles.length, 1 + 2 * maxRange * (maxRange + 1))
  const cellIsValid = (cell: unknown): cell is number => between(cell, 0, tiles.length - 1) && Number.isInteger(cell)
  return optional(world.tsunamis, waves => list(waves, wave => {
    if (!projectile(wave) || !centered(wave) || !between(wave.step, 0, waveRange(wave.charge)) || !Number.isInteger(wave.step) ||
        wave.startedAt + wave.step * WAVE_STEP_SECONDS > at + 1e-8 ||
        !Array.isArray(wave.visited) || !list(wave.visited, cellIsValid, waveLimit) ||
        !Array.isArray(wave.front) || !wave.front.length || !list(wave.front, cellIsValid, waveLimit)) return false
    const origin = Math.floor(wave.y) * width + Math.floor(wave.x)
    const tile = tiles[origin]
    if (!record(tile) || (tile.biome !== 'shallow_water' && tile.biome !== 'deep_water')) return false
    const visited = new Set<number>(wave.visited)
    const step = wave.step
    for (const cell of visited) {
      const distance = Math.abs(Math.floor(wave.x) - cell % width) + Math.abs(Math.floor(wave.y) - Math.floor(cell / width))
      if (distance > step) return false
    }
    return visited.has(origin) && visited.size === wave.visited.length && new Set(wave.front).size === wave.front.length &&
      wave.front.every(cell => visited.has(cell))
  }, MAX_TSUNAMIS))
}

function validWorldFields(value: unknown, validatedTiles: readonly Tile[] | undefined, archive: FamilyArchiveValidation): value is World {
  if (!record(value)) return false
  const { width, height, tiles, maxGeneration, nextHumanId, elapsedSeconds } = value
  if (!positiveInteger(width) || !positiveInteger(height) || !Array.isArray(tiles) ||
      tiles.length !== width * height) return false
  if (!validIslandHistory(value, tiles.length) || !optional(value.hydrologyVersion, positiveInteger)) return false
  if (!uint32(value.seed) || !uint32(value.randomState) || !nonNegative(elapsedSeconds)) return false
  if (!optional(value.calendar, calendar => record(calendar) && calendar.version === 2 &&
      between(calendar.legacyUntil, 0, elapsedSeconds) &&
      optional(calendar.startDay, day => calendar.legacyUntil === 0 && positiveInteger(day) && day <= DAYS_PER_YEAR))) return false
  if (!positiveInteger(maxGeneration) || !positiveInteger(nextHumanId) ||
      !optional(value.nextAnimalId, positiveInteger) || !optional(value.nextResourceId, positiveInteger)) return false

  const inside = (point: Fields) => finite(point.x) && point.x >= 0 && point.x < width &&
    finite(point.y) && point.y >= 0 && point.y < height
  if (!validCaveSmoke(value.caveSmoke) || !validTracks(value.tracks, width, height, elapsedSeconds) ||
      !validWolfScents(value.wolfScents, elapsedSeconds, inside)) return false
  const ids = new Set<string>()
  const archived = archive.index(value.familyArchive, nextHumanId, elapsedSeconds)
  if (!archived) return false
  const present = new Map<string, Fields>()
  if (!optional(value.remains, entries => validRemains(entries, inside, ids, archived, present, nextHumanId))) return false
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

  const entities = (group: unknown, check: (entry: Fields) => boolean, limit = Infinity): boolean => {
    return list(group, entry => {
      if (!record(entry) || !inside(entry) || !text(entry.id) || ids.has(entry.id) || archived.has(entry.id) || !check(entry)) return false
      ids.add(entry.id)
      return true
    }, limit)
  }
  if (!validDisasters(value, tiles, width, elapsedSeconds, inside) || !optional(value.nextApparitionId, positiveInteger) ||
      !optional(value.apparitions, visitors => entities(visitors, entry => {
        if (!text(entry.id) || !/^apparition-[1-9]\d*$/.test(entry.id) ||
            !between(entry.appearedAt, 0, elapsedSeconds) || !finite(entry.expiresAt) ||
            entry.expiresAt !== entry.appearedAt + APPARITION_DURATION_SECONDS || entry.expiresAt < elapsedSeconds) return false
        const serial = Number(entry.id.slice('apparition-'.length))
        return positiveInteger(serial) && (typeof value.nextApparitionId !== 'number' || serial < value.nextApparitionId) &&
          ((entry.kind === 'dread' && entry.destination === undefined) ||
           (entry.kind === 'angel' && optional(entry.destination, point => record(point) && inside(point))))
      }, MAX_APPARITIONS))) return false
  const individual = (entry: Fields) => {
    if (!text(entry.id)) return false
    present.set(entry.id, entry)
    return true
  }
  if (!optional(value.forestRecruits, recruits => entities(recruits, entry =>
    text(entry.species) && treeSpecies.has(entry.species) && nonNegative(entry.bornAt) &&
    optional(entry.stoppedAt, time => finite(entry.bornAt) && between(time, entry.bornAt, elapsedSeconds)) &&
    positiveInteger(entry.generation) && Array.isArray(entry.parentIds) && validParents(entry.parentIds, entry.id) && individual(entry),
    Math.max(24, width * height)))) return false
  const plantedCells = new Set<number>()
  if (!optional(value.nativePines, pines => list(pines, pine => {
    if (!record(pine) || !inside(pine) || !finite(pine.x) || !finite(pine.y) ||
        !optional(pine.stoppedAt, time => between(time, 0, elapsedSeconds))) return false
    const cell = Math.floor(pine.y) * width + Math.floor(pine.x)
    const id = `tree-native-pine-${plantedCells.size + 1}`
    if (plantedCells.has(cell) || ids.has(id) || archived.has(id)) return false
    ids.add(id)
    present.set(id, { species: 'pine', generation: 1 })
    plantedCells.add(cell)
    return true
  }, 6))) return false
  if (!optional(value.plantedTrees, planted => entities(planted, entry => {
    if (!text(entry.id) || !/^tree-divine-[1-9]\d*$/.test(entry.id) || !positiveInteger(Number(entry.id.slice('tree-divine-'.length))) ||
        !text(entry.species) || !treeSpecies.has(entry.species) || !text(entry.size) || !sizeNames.has(entry.size) ||
        !between(entry.plantedAt, 0, elapsedSeconds) ||
        !optional(entry.stoppedAt, time => finite(entry.plantedAt) && between(time, entry.plantedAt, elapsedSeconds)) ||
        !finite(entry.x) || !finite(entry.y)) return false
    const cell = Math.floor(entry.y) * width + Math.floor(entry.x)
    if (plantedCells.has(cell)) return false
    plantedCells.add(cell)
    present.set(entry.id, { species: entry.species, generation: 1 })
    return true
  }, tiles.length))) return false
  const harvests = new Set<string>()
  if (!optional(value.treeHarvests, entries => list(entries, entry => {
    if (!record(entry) || !text(entry.treeId) || harvests.has(entry.treeId) || !between(entry.at, 0, elapsedSeconds) ||
        !between(entry.removedKg, 0, MAX_TREE_BRANCH_KG) || entry.removedKg === 0) return false
    harvests.add(entry.treeId)
    return true
  }))) return false
  const cuts = new Set<string>()
  if (!optional(value.woodcuts, rows => list(rows, cut => {
    if (!record(cut) || !text(cut.treeId) || cuts.has(cut.treeId) || !between(cut.progress, 0, 1) || cut.progress === 0 ||
        !between(cut.totalKg, 0, MAX_CUT_KG) || cut.totalKg === 0 || !between(cut.remainingKg, 0, cut.totalKg)) return false
    if (cut.progress === 1 ? !between(cut.fallenAt, 0, elapsedSeconds) :
        cut.fallenAt !== undefined || cut.remainingKg !== cut.totalKg) return false
    cuts.add(cut.treeId)
    return true
  }))) return false
  const grazedCells = new Set<number>()
  if (!optional(value.foragePatches, patches => list(patches, patch => {
    if (!record(patch) || !between(patch.cell, 0, tiles.length - 1) || !Number.isInteger(patch.cell) ||
        grazedCells.has(patch.cell) || !between(patch.at, 0, elapsedSeconds) || !between(patch.remaining, 0, 1)) return false
    grazedCells.add(patch.cell)
    return true
  }, tiles.length))) return false
  const livingHumans = new Map<string, Fields>()
  return entities(value.humans, entry => {
    // Births use this counter directly. Parents may have died and left the island.
    if (!text(entry.id) || !human(entry, inside, maxGeneration, elapsedSeconds, width, height) || !validHumanSerial(entry.id, nextHumanId)) return false
    if (finite(entry.health) && entry.health > 0) livingHumans.set(entry.id, entry)
    return individual(entry)
  }) && entities(value.animals, entry => animal(entry, inside, elapsedSeconds) && individual(entry)) &&
    entities(value.resources, entry => resource(entry) && individual(entry)) && validObjects(value, inside, livingHumans, ids, archived) &&
    validBrine(value, inside) && validFamilyLinks(archive, archived, present)
}

/** Reconstruct tree IDs only after validating their seed, terrain and all dynamic records. */
export function isValidWorld(value: unknown, validatedTiles?: readonly Tile[], archive = new FamilyArchiveValidation()): value is World {
  if (!validWorldFields(value, validatedTiles, archive)) return false
  if (value.canoes !== undefined && !validCanoes(value.canoes, value)) return false
  if (value.huts !== undefined && !validHuts(value.huts, value.width, value.height)) return false
  if (!value.treeHarvests?.length && !value.woodcuts?.length) {
    return !value.objects?.some(object => object.parts.some(part => part.woodForm === 'billet'))
  }
  const sources = new Map(forestTrees(value).map(tree => [tree.id, tree]))
  if (value.treeHarvests?.some(harvest => !sources.has(harvest.treeId)) ||
      value.woodcuts?.some(cut => {
        const tree = sources.get(cut.treeId)
        return !tree || !validTreeStock(cut, tree)
      })) return false
  // Traces survive transport, assembly and toolmaking. Timber still attached to its trunk cannot
  // simultaneously exist as loose billets. Other uses may already have consumed their wood.
  const extracted = new Map((value.woodcuts ?? []).filter(cut => cut.fallenAt !== undefined)
    .map(cut => [cut.treeId, cut.totalKg - cut.remainingKg]))
  for (const object of value.objects ?? []) for (const part of object.parts) {
    if (part.woodForm !== 'billet' || !part.sourceId) continue
    const available = extracted.get(part.sourceId)
    if (available === undefined || part.mass > available + 1e-7) return false
    extracted.set(part.sourceId, available - part.mass)
  }
  return true
}
