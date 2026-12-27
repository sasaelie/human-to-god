import type { Position } from '../../types/simulation'
import type { AgentPerception } from './AgentBrain'
import { SECONDS_PER_DAY } from '../worldUnits'

export const maxRefuges = 6
/** Radius within which a short-term observation can justify waiting on site. */
export const thermalStopRadius = 1.25
export const refugeKinds = ['cave', 'hut', 'hearth', 'cover'] as const
export const refugeIssues = ['flood', 'smoke', 'fire', 'occupied', 'gone', 'worse'] as const
export interface RefugeMemory extends Position {
  kind: typeof refugeKinds[number]
  against: 'cold' | 'heat'
  at: number
  air: number
  /** Last measured change and a smoothed estimate, never an unvisited site's actual climate. */
  relief: number
  equilibrium: number
  confidence: number
  issue?: typeof refugeIssues[number]
  restedAt?: number
}

export function sameRefuge(a: Position, b: Position): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= 1.6
}

export function recallStrength(view: AgentPerception, place: RefugeMemory): number {
  const load = view.thermalLoad ?? 0
  if (place.issue || place.against !== (load < 0 ? 'cold' : 'heat')) return 0
  const difference = (view.neuralContext?.temperature ?? place.air) - place.air
  const duration = SECONDS_PER_DAY * (place.kind === 'hearth' ? 0.6 : 3)
  const age = Math.max(0, view.time - (place.restedAt ?? place.at))
  const rest = place.restedAt === undefined ? 0 : 0.15
  return Math.min(1, place.confidence + rest) / ((1 + age / duration) * (1 + (difference / 12) ** 2))
}
