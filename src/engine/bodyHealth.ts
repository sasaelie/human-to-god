import type { Animal, Human } from '../types/simulation'

/** Apply one physical dose and report the loss experienced by the body. */
export function applyInjury(body: Human | Animal, dose: number): number {
  if (!Number.isFinite(dose) || dose <= 0) return 0
  const before = body.health ?? 100
  const loss = Math.min(before, dose)
  body.health = before - loss
  return before - body.health
}

/** Monotone cumulative damage due by a time measured from the beginning of the step. */
export interface ContinuousInjury {
  cause: string
  doseAt(after: number): number
}

export interface LifeInjuries {
  age: number
  oldAt: number
  doses: ContinuousInjury[]
  recovery?: number
}

export interface TimedInjury extends ContinuousInjury { start: number; end: number }

export function injuryDuring(cause: string, rate: number, start: number, end: number): TimedInjury {
  return { cause, start, end, doseAt: after => rate * Math.max(0, Math.min(after, end) - start) }
}

export function injuryBetween(injuries: readonly ContinuousInjury[], health: number, from: number, to: number) {
  const damage = (at: number) => injuries.reduce((sum, injury) => sum + injury.doseAt(at) - injury.doseAt(from), 0)
  const dose = damage(to)
  if (dose < health || !(dose > 0)) return { dose, at: to }

  let low = from, high = to
  for (let i = 0; i < 36; i++) {
    const middle = (low + high) / 2
    if (damage(middle) >= health) high = middle
    else low = middle
  }
  // The strongest active source is the recorded cause. Equal rates keep their insertion order.
  const before = Math.max(from, high - 1e-5)
  let cause: string | undefined, strongest = 0
  for (const injury of injuries) {
    const rate = injury.doseAt(high) - injury.doseAt(before)
    if (rate > strongest) { cause = injury.cause; strongest = rate }
  }
  return { dose: health, at: high, cause }
}
