import type { Animal, Human } from '../types/simulation'

/** Apply one physical dose and report the loss experienced by the body. */
export function applyInjury(body: Human | Animal, dose: number): number {
  if (!Number.isFinite(dose) || dose <= 0) return 0
  const before = body.health ?? 100
  const loss = Math.min(before, dose)
  body.health = before - loss
  return before - body.health
}
