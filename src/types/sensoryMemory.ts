import type { Position } from './simulation'

export const printShapes = ['hoof', 'pads', 'longFeet', 'webbed'] as const
export type PrintShape = typeof printShapes[number]
export type PrintCondition = 'sharp' | 'worn'
export interface TrailMark extends Position {
  at: number
  heading: number
  shape: PrintShape
  condition: PrintCondition
}
export interface TrackTrial {
  mark: TrailMark
  from: Position
  at: number
  finished?: true
}
interface DatedSpot extends Position { at: number }
export interface SensoryMemory {
  /** One felt impact against equipment. No position or knowledge of a species. */
  impact?: { actorId: string; at: number }
  trial?: TrackTrial
  tracks?: Partial<Record<PrintShape, Partial<Record<PrintCondition, number>>>>
  refuge?: DatedSpot & { trust: number }
  breath?: { load: number; choking?: DatedSpot; clearer?: DatedSpot; fedAt?: DatedSpot }
}

export function validSensoryMemory(value: unknown, now: number, inside: (point: Position) => boolean): boolean {
  if (value === undefined) return true
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  const bounded = (v: unknown, min: number, max: number): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
  const spot = (v: unknown) => obj(v) && typeof v.x === 'number' && typeof v.y === 'number' && inside({ x: v.x, y: v.y })
  const dated = (v: unknown) => obj(v) && spot(v) && bounded(v.at, 0, now)
  if (!obj(value)) return false
  const { impact, trial, tracks, refuge, breath } = value
  if (impact !== undefined && (!obj(impact) || typeof impact.actorId !== 'string' || !impact.actorId ||
      !bounded(impact.at, 0, now + 1e-9))) return false
  if (trial !== undefined) {
    if (!obj(trial) || !bounded(trial.at, 0, now) || !spot(trial.from) ||
      (trial.finished !== undefined && trial.finished !== true) || !obj(trial.mark) || !dated(trial.mark) ||
      !bounded(trial.mark.at, 0, trial.at) || !bounded(trial.mark.heading, -Math.PI * 2, Math.PI * 2) ||
      !(printShapes as readonly unknown[]).includes(trial.mark.shape) || (trial.mark.condition !== 'sharp' && trial.mark.condition !== 'worn')) return false
  }
  if (tracks !== undefined && (!obj(tracks) || !Object.entries(tracks).every(([shape, conditions]) =>
    printShapes.some(item => item === shape) && obj(conditions) && Object.entries(conditions).every(([condition, score]) =>
      (condition === 'worn' || condition === 'sharp') && bounded(score, -1, 1))))) return false
  if (refuge !== undefined && (!obj(refuge) || !dated(refuge) || !bounded(refuge.trust, -1, 1))) return false
  return breath === undefined || (obj(breath) && bounded(breath.load, 0, 1) &&
    [breath.choking, breath.clearer, breath.fedAt].every(place => place === undefined || dated(place)))
}
