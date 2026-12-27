import type { Human, Knowledge } from '../../types/simulation'
import { SIGHTING_SECONDS } from './collectiveChoice'

export const minimumDangerPressure = 0.06

/** Persistent knowledge applies to the category. A lost guard is evidence
 * about one visible individual only. The temporary signal never trains the category. */
export function dangerEvidence(knowledge: Readonly<Knowledge>, impact = 0): number {
  return Math.max(impact, -knowledge.value * knowledge.confidence)
}

/** Losing a whole protection is felt even if the body is unhurt. Only the
 * individual involved can be recognised, for the duration of a recent sighting. */
export function impactRecency(human: Human, now: number, actorId?: string): number {
  const impact = human.sensoryMemory?.impact
  if (!impact || (actorId !== undefined && actorId !== impact.actorId)) return 0
  const elapsed = now - impact.at
  return elapsed < -1e-9 ? 0 : Math.max(0, 1 - Math.max(0, elapsed) / SIGHTING_SECONDS)
}

/** Negative experiences gain urgency with proximity, vulnerability and individual caution. */
export function dangerPressure(evidence: number, caution: number, health: number, distance: number): number {
  if (evidence <= 0) return 0
  const risk = evidence * (0.55 + caution + 0.35 * (1 - health / 100))
  return risk * (1 - distance / (1.8 + 9 * risk))
}
