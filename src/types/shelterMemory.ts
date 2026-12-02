import { materialKinds, type MaterialKind } from './materials'
import type { Position } from './simulation'

/** One personally assembled object remains eligible for delayed sensory feedback. */
export interface ShelterTrial {
  objectId: string
  materials: MaterialKind[]
  joinedAt: number
  placed?: Position & { at: number; coverBefore: number; weather: 'rain' | 'snow' }
}

export interface ShelterLesson {
  materials: MaterialKind[]
  relief: number
  confidence: number
  at: number
}

export function validShelterMemory(person: Record<string, unknown>, at: number, inside: (value: Record<string, unknown>) => boolean, maxParts: number): boolean {
  const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
  const bounded = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
  const materials = (value: unknown) => Array.isArray(value) && value.length >= 2 && value.length <= maxParts &&
    [...value].every(kind => materialKinds.some(allowed => allowed === kind))
  const lesson = person.shelterLesson
  if (lesson !== undefined && (!record(lesson) || !materials(lesson.materials) || !bounded(lesson.confidence, 0, 1) ||
      !bounded(lesson.relief, 0, 1) || !bounded(lesson.at, 0, at))) return false
  const trial = person.shelterTrial
  if (trial === undefined) return true
  if (!record(trial) || !materials(trial.materials) || typeof trial.objectId !== 'string' || !trial.objectId ||
      !bounded(trial.joinedAt, 0, at)) return false
  const placed = trial.placed
  return placed === undefined || (record(placed) && inside(placed) && bounded(placed.at, trial.joinedAt, at) &&
    bounded(placed.coverBefore, 0, 1) && (placed.weather === 'rain' || placed.weather === 'snow'))
}
