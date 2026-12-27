import type { Human, WordAssociation, WordConcept, World } from '../types/simulation'
import type { Experience } from './brain/AgentBrain'
import { logHuman, recordIslandEvent } from './islandJournal'
import type { GodResult } from './godPowers'
import { remember, socialRadius } from './brain/cognitiveMemory'
import { canSeeAcrossRelief } from './sight'
import { traversableFraction } from './terrainMovement'
import { nearbyDrinkSites } from './hydrology'
import { canHarvestBerry } from './systems/resourceSystem'
import { bodySignals, injuryForecast } from './brain/bodySignals'
import { DECISION_SECONDS } from './constants'

export const frenchWords = { water: 'eau', food: 'nourriture', pain: 'douleur', rest: 'repos', person: 'personne',
  cold: 'froid', heat: 'chaleur' } as const
export const wordConceptLabels = { water: 'Eau', food: 'Nourriture', pain: 'Douleur', rest: 'Repos', person: 'Personne',
  cold: 'Froid', heat: 'Chaleur' } as const
export const wordConcepts = Object.keys(frenchWords) as readonly WordConcept[]
export const personalWordLimit = 12
export const wordbookLimit = 128

export type LanguageCommand =
  | { power: 'teach_word'; humanId: string; concept: WordConcept; word?: string }
  | { power: 'teach_french'; humanId: string }
  | { power: 'interpret_word'; humanId: string; concept: WordConcept; word: string }
  | { power: 'answer_prayer'; humanId: string; prayerAt: number; word: string }

export function normalizeWord(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 80) return
  const word = raw.trim().normalize('NFC').toLowerCase().replaceAll("'", '’')
  if ([...word].length <= 20 && /^\p{L}[\p{L}\p{M}]*(?:[’\-]\p{L}[\p{L}\p{M}]*)?$/u.test(word)) return word
}

export function understandsWord(world: Pick<World, 'wordbook'>, concept: WordConcept, word: string): boolean {
  return world.wordbook?.some(entry => entry.word === word && entry.concept === concept) ?? false
}

const syllables = ['ra', 'ki', 'lu', 'me', 'ta', 'no', 'pa', 'sa', 've', 'do', 'ru', 'ti', 'ba', 'ko', 'na', 'mu'] as const
const scenes = {
  water: 'en buvant', food: 'en mangeant', pain: 'après avoir été blessé',
  rest: 'en reprenant des forces après un repos', person: 'en rencontrant une autre personne',
  cold: 'en ressentant le froid', heat: 'en ressentant la chaleur',
} as const

function hash(seed: number, text: string): number {
  let bits = seed
  for (let i = 0; i < text.length; i++) bits = Math.imul(bits ^ text.charCodeAt(i), 16777619)
  return (bits ^ (bits >>> 16)) >>> 0
}

function strongest(human: Human, concept: WordConcept): WordAssociation | undefined {
  let result: WordAssociation | undefined
  for (const entry of human.language?.words ?? []) {
    if (entry.concept === concept && (!result || entry.confidence > result.confidence)) result = entry
  }
  return result
}

/** Make space only when the incoming association is stronger than the least-used one. */
function associate(human: Human, entry: WordAssociation, keep?: ReadonlySet<string>): boolean {
  const language = human.language ??= { words: [] }
  const known = language.words.find(item => item.word === entry.word)
  if (known) {
    if (known.concept !== entry.concept) return false
    known.confidence = Math.max(known.confidence, entry.confidence)
    if (entry.source === 'taught') known.source = 'taught'
    known.playerWord ||= entry.playerWord
    return true
  }
  if (language.words.length < personalWordLimit) language.words.push(entry)
  else {
    let weakest = -1
    for (let i = 0; i < language.words.length; i++) {
      if (!keep?.has(language.words[i].word) &&
          (weakest < 0 || language.words[i].confidence < language.words[weakest].confidence)) weakest = i
    }
    if (weakest < 0 || language.words[weakest].confidence > entry.confidence) return false
    language.words.splice(weakest, 1)
    language.words.push(entry)
  }
  return true
}

function perceivedConcept(experience: Experience): WordConcept | undefined {
  if (experience.action === 'exposure') return experience.kind === 'coldExposure' ? 'cold' : 'heat'
  if (experience.deltaHealth < 0) return 'pain'
  if (experience.action === 'drink') return 'water'
  if (experience.deltaHunger < 0) return 'food'
  if (experience.action === 'rest' && experience.deltaEnergy > 0) return 'rest'
  if (experience.action === 'encounter' && experience.kind === 'human') return 'person'
}

/** A form is coined or reinforced only in an experienced situation, independently of survival knowledge. */
export function groundWord(world: World, human: Human, experience: Experience): void {
  if (human.health <= 0) return
  const concept = perceivedConcept(experience)
  if (!concept) return
  const language = human.language ??= { words: [] }
  language.lastUse = { at: world.elapsedSeconds, concept, x: human.x, y: human.y }
  const familiar = strongest(human, concept)
  if (familiar) {
    familiar.confidence += 0.12 * (1 - familiar.confidence)
    return
  }
  let code = hash(world.seed, human.id + '/' + concept)
  let word: string
  do {
    word = syllables[code & 15] + syllables[(code >>> 4) & 15]
    code++
  } while (human.language?.words.some(entry => entry.word === word))
  if (associate(human, { concept, word, confidence: 0.5, source: 'invented', playerWord: false })) {
    logHuman(human, `A prononcé « ${word} » ${scenes[concept]}.`)
  }
}

function bestWord(donor: Human, recipient: Human, now: number): { entry: WordAssociation; gain: number } | undefined {
  let best: { entry: WordAssociation; gain: number } | undefined
  const personal = donor.language?.words
  if (!personal?.length) return
  const familiar = new Map(recipient.language?.words.map(entry => [entry.word, entry]))
  const sharedConcepts = new Set<WordConcept>()
  for (const entry of personal) if (familiar.get(entry.word)?.concept === entry.concept) sharedConcepts.add(entry.concept)
  const use = donor.language?.lastUse
  const witnessed = use && now >= use.at && now - use.at <= 4 && Math.hypot(recipient.x - use.x, recipient.y - use.y) <= 2.5
  for (const entry of personal) {
    const known = familiar.get(entry.word)
    if (known && known.concept !== entry.concept) continue
    // To attach a new sound to a meaning, a listener needs a visible referent or a shared synonym.
    if (!known && entry.concept !== 'person' && !(witnessed && use.concept === entry.concept) &&
      !(entry.concept === 'pain' && donor.health < 80) && !sharedConcepts.has(entry.concept)) continue
    const gain = entry.confidence * 0.82 - (known?.confidence ?? 0)
    if (gain > (best?.gain ?? 0.06)) best = { entry, gain }
  }
  return best
}

/** Called only for an awake, reachable pair in an actual social encounter. No extra population scan. */
export function exchangeWords(world: World, first: Human, second: Human): void {
  const now = world.elapsedSeconds
  if (!(first.language?.words.length || second.language?.words.length) ||
      (first.language?.nextSpeechAt ?? 0) > now || (second.language?.nextSpeechAt ?? 0) > now) return
  const roll = hash(world.seed, first.id + '/' + second.id + '/' + Math.floor(now / 5)) / 0x100000000
  const forward = bestWord(first, second, now), reverse = bestWord(second, first, now)
  const reversed = reverse && (!forward || reverse.gain > forward.gain)
  const proposal = reversed ? reverse : forward
  if (!proposal) return
  const donor = reversed ? second : first, recipient = reversed ? first : second
  if (roll >= donor.dna.sociability) return
  const word = proposal.entry
  if (!associate(recipient, { ...word, confidence: word.confidence * 0.82, source: 'heard' })) return
  if (first.language) first.language.nextSpeechAt = now + 5
  if (second.language) second.language.nextSpeechAt = now + 5
  logHuman(recipient, `A repris le mot « ${word.word} » entendu auprès de ${donor.name}.`)
}

/** A listener can attach a sound to a shared scene, even when neither has used this word before. */
function understandsUtterance(world: World, speaker: Human, listener: Human, word: WordAssociation): boolean {
  const known = listener.language?.words.find(entry => entry.word === word.word)
  if (known) return known.concept === word.concept
  if (speaker.language?.words.some(synonym => synonym.concept === word.concept &&
      listener.language?.words.some(entry => entry.word === synonym.word && entry.concept === word.concept))) return true
  if (word.concept === 'person' || (word.concept === 'pain' && speaker.health < 80)) return true
  const use = speaker.language?.lastUse
  if (use?.concept === word.concept && world.elapsedSeconds >= use.at && world.elapsedSeconds - use.at <= 4 &&
      Math.hypot(listener.x - use.x, listener.y - use.y) <= socialRadius && canSeeAcrossRelief(world, listener, use)) return true
  const shared = (point: {x: number; y: number}) => Math.hypot(listener.x - point.x, listener.y - point.y) <= socialRadius &&
    canSeeAcrossRelief(world, listener, point)
  if (word.concept === 'water') return nearbyDrinkSites(world, speaker, socialRadius).some(site => site.kind === 'fresh_water' && shared(site))
  if (word.concept === 'food') return world.resources.some(plant => plant.kind === 'berry_safe' && canHarvestBerry(world, plant) &&
    Math.hypot(speaker.x - plant.x, speaker.y - plant.y) <= socialRadius && shared(plant) && canSeeAcrossRelief(world, speaker, plant))
  return false
}

/** Explicit dialogue consumes a decision. A reply can point to an individual's remembered place. */
export function speakToPeer(world: World, speaker: Human, targetId: string, concept: WordConcept): boolean {
  const now = world.elapsedSeconds
  if (speaker.health <= 0 || speaker.activity === 'sleeping' || (speaker.language?.nextSpeechAt ?? 0) > now) return false
  const listener = world.humans.find(peer => peer.id === targetId)
  const spoken = strongest(speaker, concept)
  if (!spoken || !listener || listener === speaker || listener.health <= 0 || listener.activity === 'sleeping' ||
      Math.hypot(listener.x - speaker.x, listener.y - speaker.y) > socialRadius ||
      !canSeeAcrossRelief(world, speaker, listener) || traversableFraction(world, speaker, listener) !== 1) return false
  const understood = understandsUtterance(world, speaker, listener, spoken)
  const language = listener.language ??= { words: [] }
  const canReply = (language.nextSpeechAt ?? 0) <= now && listener.energy > 8 && listener.hunger < 90 &&
    (listener.thirst ?? 0) < 90 && listener.health > 20 &&
    hash(world.seed, listener.id + '/answer/' + Math.floor(now / 5)) / 0x100000000 < 0.4 + 0.6 * listener.dna.sociability
  const reply = strongest(listener, concept)
  const learned = understood && associate(listener, { ...spoken, source: 'heard', confidence: 0.72 * spoken.confidence })
  speaker.language!.nextSpeechAt = now + 9
  speaker.activity = 'acting'
  if (!understood || !canReply || (!learned && !reply)) {
    logHuman(speaker, `A dit « ${spoken.word} ? » à ${listener.name} et a attendu une réponse.`, world)
    logHuman(listener, understood ? `A entendu « ${spoken.word} ? » de ${speaker.name} et a gardé le silence.` :
      `A entendu ${speaker.name} dire « ${spoken.word} ? » sans en reconnaître le sens.`)
    return true
  }
  const answer = reply ?? spoken
  language.nextSpeechAt = now + 5
  let answerDetail = ''
  if (reply && (concept === 'food' || concept === 'water')) {
    const place = listener.spatialMemory.filter(memory => memory.kind === concept && memory.strength >= 0.25)
      .sort((a, b) => b.strength - a.strength)[0]
    if (place) {
      // The testimony keeps its original location, age and uncertainty. Only arriving there can verify it.
      remember(speaker, { ...place, strength: place.strength * 0.72, source: 'reported' })
      answerDetail = concept === 'water' ? ' et indiqué un point d’eau de mémoire' : ' et indiqué un lieu de nourriture de mémoire'
    }
  }
  logHuman(speaker, `A demandé « ${spoken.word} ? » à ${listener.name}, qui a répondu « ${answer.word} »${answerDetail}.`, world)
  logHuman(listener, `A répondu « ${answer.word} » à ${speaker.name}${answerDetail}.`)
  return true
}

/** Speech expresses an existing belief and an actual need using an available form. */
export function considerPrayer(world: World, human: Human): void {
  const language = human.language
  if (!human.belief || human.health <= 0 || human.activity === 'sleeping' || !language?.words.length) return
  const now = world.elapsedSeconds
  if (language.prayer && now - language.prayer.at < (language.prayer.reply ? 60 : 120)) return
  const load = human.thermalLoad ?? 0
  const risk = injuryForecast(bodySignals(human), 8 * DECISION_SECONDS)
  // An injury in progress outranks discomfort alone. When the danger has no
  // known name, pain can express distress without claiming a particular remedy.
  const needs: [WordConcept, number, number][] = [
    [load < 0 ? 'cold' : 'heat', Math.abs(load), risk.exposure],
    ['water', human.thirst ?? 0, risk.dehydration], ['food', human.hunger, risk.starvation],
    ['pain', Math.max(100 - human.health, (human.smokeLoad ?? 0) * 100), 0],
    ['rest', Math.max(100 - human.energy, human.sleepDebt ?? 0), 0],
  ]
  needs.sort((a, b) => b[2] - a[2] || b[1] - a[1])
  const [priority, urgency, riskNow] = needs[0]
  if (urgency <= 55) return
  const word = strongest(human, priority) ??
    (riskNow > 0 && human.health < 100 ? strongest(human, 'pain') : undefined)
  if (!word) return
  const chance = human.belief.confidence * urgency / 100
  if (hash(world.seed, human.id + '/prayer/' + Math.floor(now / 7)) / 0x100000000 >= chance) return
  language.prayer = { at: now, word: word.word, concept: word.concept,
    understood: word.playerWord || understandsWord(world, word.concept, word.word) }
  logHuman(human, `A prié en disant « ${word.word} ».`)
  recordIslandEvent(world, 'human', `${human.name} prie en disant « ${word.word} ».`, { prayingHumanId: human.id })
}

type Vocabulary = Readonly<Pick<WordAssociation, 'concept' | 'word'>>
const frenchVocabulary = wordConcepts.map(concept => ({ concept, word: frenchWords[concept] }))

function receiveVocabulary(human: Human, vocabulary: readonly Vocabulary[]): void {
  const protectedForms = new Set(vocabulary.map(item => item.word))
  const language = human.language ??= { words: [] }
  for (const { word, concept } of vocabulary) {
    associate(human, { word, concept, confidence: 1, source: 'taught', playerWord: true }, protectedForms)
    if (language.prayer?.word === word && language.prayer.concept === concept) language.prayer.understood = true
  }
  language.taughtByPlayer = true
}

/** A personal gift of the player's language also works when a legacy island's dictionary is full. */
export function revealFrench(world: World, human: Human): void {
  for (const { word, concept } of frenchVocabulary) {
    const existing = human.language?.words.find(entry => entry.word === word)
    if (existing) existing.concept = concept
    if (!understandsWord(world, concept, word) && (world.wordbook?.length ?? 0) < wordbookLimit) {
      (world.wordbook ??= []).push({ word, concept })
    }
  }
  receiveVocabulary(human, frenchVocabulary)
}

function teachVocabulary(world: World, human: Human, vocabulary: readonly Vocabulary[]): GodResult {
  const missing = vocabulary.filter(item => !understandsWord(world, item.concept, item.word))
  if ((world.wordbook?.length ?? 0) + missing.length > wordbookLimit) return { ok: false, message: 'Le lexique de l’archipel est plein.' }
  for (const { concept, word } of vocabulary) {
    if (human.language?.words.some(known => known.word === word && known.concept !== concept)) {
      return { ok: false, message: `${human.name} associe déjà « ${word} » à un autre sens.` }
    }
  }
  receiveVocabulary(human, vocabulary)
  if (missing.length) (world.wordbook ??= []).push(...missing.map(item => ({ ...item })))
  const first = vocabulary[0]
  const lesson = vocabulary.length === 1 ? `le mot « ${first.word} » pour le sens « ${frenchWords[first.concept]} »`
    : `les mots français « ${vocabulary.map(item => item.word).join(' », « ')} »`
  logHuman(human, `A appris ${lesson}.`)
  return { ok: true, humanId: human.id, message: `${human.name} a appris ${lesson}.`,
    event: { kind: 'teaching', humanId: human.id, from: { x: human.x, y: human.y } } }
}

export function applyLanguageCommand(world: World, command: LanguageCommand): GodResult {
  const human = world.humans.find(candidate => candidate.id === command.humanId && candidate.health > 0)
  if (!human) return { ok: false, message: 'Cet humain n’est plus sur l’île.' }
  if (command.power === 'teach_french') return teachVocabulary(world, human, frenchVocabulary)
  if (command.power === 'answer_prayer') {
    const prayer = human.language?.prayer
    if (!prayer || prayer.at !== command.prayerAt || prayer.reply) {
      return { ok: false, message: 'Cette prière ne peut plus recevoir de réponse.' }
    }
    const word = normalizeWord(command.word)
    if (!word || !human.language?.words.some(item => item.word === word)) {
      return { ok: false, message: `${human.name} ne reconnaît pas ce mot.` }
    }
    prayer.reply = word
    logHuman(human, `A reconnu « ${word} » en réponse à sa prière.`)
    return { ok: true, humanId: human.id, message: `${human.name} a reconnu votre réponse « ${word} ».` }
  }

  if (!Object.hasOwn(frenchWords, command.concept)) return { ok: false, message: 'Ce sens est inconnu.' }
  const { concept } = command
  const word = normalizeWord(command.word === undefined && command.power === 'teach_word' ? frenchWords[concept] : command.word)
  if (!word) return { ok: false, message: 'Saisissez un seul mot de 1 à 20 caractères.' }
  if (command.power === 'teach_word') return teachVocabulary(world, human, [{ word, concept }])
  const familiar = human.language?.words.find(entry => entry.word === word)
  if (familiar?.concept !== concept) {
    return { ok: false, message: 'Les observations ne confirment pas cette interprétation.' }
  }
  const inBook = understandsWord(world, concept, word)
  if (!inBook && (world.wordbook?.length ?? 0) >= wordbookLimit) return { ok: false, message: 'Le lexique de l’archipel est plein.' }
  if (!inBook) (world.wordbook ??= []).push({ word, concept })
  const prayer = human.language?.prayer
  if (prayer?.word === word && prayer.concept === concept) prayer.understood = true
  return { ok: true, humanId: human.id, message: `Vous avez traduit « ${word} » par « ${frenchWords[concept]} ».` }
}
