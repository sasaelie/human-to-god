import type { Human, SpatialMemory, World, WorldEventSink } from '../../types/simulation'
import { readKnowledge, writeKnowledge, type LearningKind } from './waterKnowledge'
import { logHuman } from '../islandJournal'
import { exchangeWords } from '../language'
import type { MaterialPractice } from '../../types/materialPractice'
import { describeGesture, samePractice, storePractice } from './materialLearning'
export { logHuman } from '../islandJournal'
import { traversableFraction } from '../terrainMovement'

const memoryLimit = 12
const mergeRadius = 2
const memoryHalfLife = 120
const forgettingThreshold = 0.04
export const socialRadius = 2.5
const socialCooldown = 5
const testimonyRetention = 0.9
const beliefRetention = 0.7

const topics = {
  berry_safe: 'les baies ambre',
  berry_toxic: 'les baies pourpres',
  prey: 'les proies',
  predator: 'les loups',
  human: 'les autres humains',
  fresh_water: 'les eaux douces', salt_water: 'les eaux salées',
} satisfies Record<LearningKind, string>

const knowledgeKinds = Object.keys(topics) as LearningKind[]
const techniques = [
  { field: 'craftKnowledge', topic: 'la vannerie' },
  { field: 'guardKnowledge', topic: 'la protection d’écorce' },
  { field: 'hideKnowledge', topic: 'la préparation des peaux' },
  { field: 'restKnowledge', topic: 'la récupération par le sommeil' },
] as const

const places: Record<SpatialMemory['kind'], string> = {
  food: 'un lieu de nourriture', danger: 'un lieu dangereux', water: 'un point d’eau',
  ingestionRisk: 'un lieu où une ingestion lui a fait du mal',
  coldRelief: 'un lieu où son froid s’est atténué', heatRelief: 'un lieu où sa chaleur s’est atténuée',
  coldStress: 'un lieu où son froid s’est accentué', heatStress: 'un lieu où sa chaleur s’est accentuée',
}

function stronger(a: SpatialMemory, b: SpatialMemory): boolean {
  return a.strength > b.strength || (a.strength === b.strength && a.timestamp > b.timestamp)
}

/** Prefer the same place. Otherwise offer an empty slot, then the weakest, oldest memory. */
function memorySlot(memories: SpatialMemory[], incoming: SpatialMemory): number {
  const nearby = memories.findIndex(memory => memory.kind === incoming.kind && memory.consumedKind === incoming.consumedKind &&
    Math.hypot(memory.x - incoming.x, memory.y - incoming.y) <= mergeRadius)
  if (nearby >= 0) {
    const stored = memories[nearby]
    if (stored.source === 'reported' && incoming.source !== 'reported') return nearby
    if (stored.source !== 'reported' && incoming.source === 'reported') return -1
    return stronger(incoming, stored) ? nearby : -1
  }
  // A persistent front can produce the same sensation at every step. Keep room for other kinds of evidence.
  if (incoming.kind !== 'food' && incoming.kind !== 'water' && incoming.kind !== 'danger') {
    const sameKind = memories.filter(memory => memory.kind === incoming.kind)
    if (sameKind.length >= 2) {
      const weaker = stronger(sameKind[0], sameKind[1]) ? sameKind[1] : sameKind[0]
      return stronger(incoming, weaker) ? memories.indexOf(weaker) : -1
    }
  }
  if (memories.length < memoryLimit) return memories.length
  let weakest = 0
  for (let i = 1; i < memories.length; i++) {
    if (stronger(memories[weakest], memories[i])) weakest = i
  }
  return stronger(incoming, memories[weakest]) ? weakest : -1
}

export function remember(human: Human, memory: SpatialMemory): boolean {
  if (!Number.isFinite(memory.x) || !Number.isFinite(memory.y) || !Number.isFinite(memory.timestamp) ||
      !Number.isFinite(memory.strength) || memory.strength < forgettingThreshold) return false
  const incoming = { ...memory, strength: Math.min(1, memory.strength) }
  const index = memorySlot(human.spatialMemory, incoming)
  if (index < 0) return false
  human.spatialMemory[index] = incoming
  return true
}

export function decayMemories(human: Human, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0 || human.spatialMemory.length === 0) return
  const halfLife = human.illuminatedAtAge === undefined ? memoryHalfLife : memoryHalfLife * 2
  const retention = Math.pow(0.5, dt / halfLife)
  let kept = 0
  for (const memory of human.spatialMemory) {
    memory.strength *= retention
    if (memory.strength >= forgettingThreshold) human.spatialMemory[kept++] = memory
  }
  human.spatialMemory.length = kept
}

type Share =
  | { type: 'knowledge'; subject: LearningKind; confidence: number; gain: number }
  | { type: 'material'; practice: MaterialPractice; confidence: number; gain: number }
  | { type: 'belief'; confidence: number; gain: number }
  | { type: 'craft'; technique: typeof techniques[number]; value: number; confidence: number; gain: number }
  | { type: 'location'; memory: SpatialMemory; gain: number }

function bestShare(donor: Human, recipient: Human): Share | undefined {
  let best: Share | undefined
  for (const subject of knowledgeKinds) {
    const confidence = readKnowledge(donor, subject).confidence * testimonyRetention
    const gain = confidence - readKnowledge(recipient, subject).confidence
    if (gain > (best?.gain ?? 0)) best = { type: 'knowledge', subject, confidence, gain }
  }
  for (const technique of techniques) {
    const insight = donor[technique.field]
    if (!insight) continue
    const confidence = insight.confidence * testimonyRetention
    const gain = confidence - (recipient[technique.field]?.confidence ?? 0)
    if (gain > (best?.gain ?? 0)) best = { type: 'craft', technique, value: insight.value, confidence, gain }
  }
  for (const practice of donor.materialKnowledge ?? []) {
    const confidence = practice.confidence * testimonyRetention
    if (confidence <= (best?.gain ?? 0)) continue
    const own = recipient.materialKnowledge?.find(entry => samePractice(entry, practice))
    const gain = confidence - (own?.confidence ?? 0)
    if (gain > (best?.gain ?? 0)) best = { type: 'material', practice, confidence, gain }
  }
  for (const source of donor.spatialMemory) {
    const strength = source.strength * testimonyRetention
    if (strength < forgettingThreshold) continue
    const memory: SpatialMemory = { ...source, strength, source: 'reported' }
    const index = memorySlot(recipient.spatialMemory, memory)
    if (index < 0) continue
    const gain = strength - (recipient.spatialMemory[index]?.strength ?? 0)
    if (gain > (best?.gain ?? 0)) best = { type: 'location', memory, gain }
  }
  if (donor.belief && recipient.belief?.source !== 'revelation') {
    const confidence = donor.belief.confidence * beliefRetention
    const gain = confidence - (recipient.belief?.confidence ?? 0)
    if (gain > (best?.gain ?? 0)) best = { type: 'belief', confidence, gain }
  }
  return best
}

function passOn(world: World, donor: Human, recipient: Human, share: Share): boolean {
  const source = /^[aeiouyàâäéèêëîïôöùûüœ]/iu.test(donor.name) ? `d’${donor.name}` : `de ${donor.name}`
  if (share.type === 'material') {
    if (!storePractice(recipient, { ...share.practice, confidence: share.confidence, source: 'testimony' })) return false
    const gesture = describeGesture(share.practice)
    logHuman(recipient, `A reçu ${source} un témoignage sur le geste « ${gesture} ».`, world)
    logHuman(donor, `A parlé du geste « ${gesture} » à ${recipient.name}.`)
    return true
  }
  if (share.type === 'belief') {
    recipient.belief = { confidence: share.confidence, source: 'testimony', fromId: donor.id, fromName: donor.name }
    logHuman(recipient, `A entendu ${donor.name} témoigner d’une présence divine.`, world)
    logHuman(donor, `A parlé de la présence divine à ${recipient.name}.`)
    return true
  }
  if (share.type === 'location') {
    // Keep the observation time of the original witness through every retelling.
    if (!remember(recipient, share.memory)) return false
    const place = places[share.memory.kind]
    logHuman(recipient, `A appris ${source} où se trouve ${place}.`, world)
    logHuman(donor, `A indiqué ${place} à ${recipient.name}.`)
    return true
  }
  if (share.type === 'craft') {
    const { field, topic } = share.technique
    recipient[field] = { ...donor[field], value: share.value, confidence: share.confidence }
    logHuman(recipient, `A reçu ${source} un savoir sur ${topic}.`, world)
    logHuman(donor, `A partagé avec ${recipient.name} son expérience de ${topic}.`)
    return true
  }
  const entry = readKnowledge(donor, share.subject)
  const value = entry.value
  writeKnowledge(recipient, share.subject, { ...entry, confidence: share.confidence })
  const meaning = value < 0 ? 'présentent un danger' :
    value > 0 ? 'peuvent être bénéfiques' : 'semblent sans effet'
  const topic = topics[share.subject]
  logHuman(recipient, `A appris ${source} que ${topic} ${meaning}.`, world)
  logHuman(donor, `A partagé avec ${recipient.name} un savoir sur ${topic}.`)
  return true
}

/** Each encounter can communicate one item. Both participants then wait in simulation time. */
export function transmitCulture(world: World, random: () => number, emit?: WorldEventSink): void {
  const now = world.elapsedSeconds
  const ready = (human: Human) => human.health > 0 && human.activity !== 'sleeping' &&
    (human.nextSocialAt ?? 0) <= now + 1e-9
  const humans = world.humans
  for (let i = 0; i < humans.length; i++) {
    const first = humans[i]
    if (!ready(first)) continue
    const retryAt = Math.floor(now + 1e-9) + 1
    first.nextSocialAt = retryAt
    for (let j = i + 1; j < humans.length; j++) {
      const second = humans[j]
      if (!ready(second) || Math.hypot(first.x - second.x, first.y - second.y) > socialRadius) continue
      if (traversableFraction(world, first, second) !== 1) continue
      exchangeWords(world, first, second)
      const forward = bestShare(first, second)
      const reverse = bestShare(second, first)
      const fromSecond = reverse !== undefined && (!forward || reverse.gain > forward.gain)
      const share = fromSecond ? reverse : forward
      if (!share) continue

      const donor = fromSecond ? second : first
      const recipient = fromSecond ? first : second
      first.nextSocialAt = second.nextSocialAt = now + socialCooldown
      if (random() < donor.dna.sociability && passOn(world, donor, recipient, share)) {
        emit?.({
          kind: 'transmission', humanId: recipient.id,
          from: { x: donor.x, y: donor.y }, to: { x: recipient.x, y: recipient.y },
        })
      }
      break
    }
  }
}
