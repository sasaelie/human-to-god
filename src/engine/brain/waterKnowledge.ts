import type { Human, Knowledge, KnowledgeKind, WaterKind } from '../../types/simulation'

export const waterKinds = ['fresh_water', 'salt_water'] as const
export type LearningKind = KnowledgeKind | WaterKind

export function isWaterKind(kind: LearningKind): kind is WaterKind {
  return kind === 'fresh_water' || kind === 'salt_water'
}

export function emptyWaterKnowledge(): Record<WaterKind, Knowledge> {
  return { fresh_water: { value: 0, confidence: 0 }, salt_water: { value: 0, confidence: 0 } }
}

const neutral = Object.freeze({ value: 0, confidence: 0 })
export const unknownWaterKnowledge = Object.freeze({ fresh_water: neutral, salt_water: neutral })

export function getWaterKnowledge(human: Human): Readonly<Record<WaterKind, Readonly<Knowledge>>> {
  return human.waterKnowledge ?? unknownWaterKnowledge
}

export function ensureWaterKnowledge(human: Human): Record<WaterKind, Knowledge> {
  return human.waterKnowledge ??= emptyWaterKnowledge()
}

export function readKnowledge(human: Human, kind: LearningKind): Readonly<Knowledge> {
  return isWaterKind(kind) ? getWaterKnowledge(human)[kind] : human.knowledge[kind]
}

export function writeKnowledge(human: Human, kind: LearningKind, entry: Knowledge): void {
  if (isWaterKind(kind)) ensureWaterKnowledge(human)[kind] = entry
  else human.knowledge[kind] = entry
}
