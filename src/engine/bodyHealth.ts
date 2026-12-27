import type { Animal, Human } from '../types/simulation'
import type { HealthHistory, InjuryKind } from '../types/damage'

function inflict(body: Human | Animal, dose: number): number {
  if (!Number.isFinite(dose) || dose <= 0) return 0
  const before = body.health ?? 100
  if (before <= 0) return 0
  const loss = Math.min(before, dose)
  body.health = before - loss
  return before - body.health
}

function ledger(human: Human, previousHealth: number): HealthHistory {
  return human.healthHistory ??= { initial: previousHealth, losses: {}, healed: 0 }
}

function count(history: HealthHistory, kind: InjuryKind, loss: number): void {
  history.losses[kind] = (history.losses[kind] ?? 0) + loss
}

export function restoreHealth(human: Human, amount: number): number {
  if (human.health <= 0 || !Number.isFinite(amount) || amount <= 0) return 0
  const before = human.health
  human.health = Math.min(100, human.health + amount)
  const gained = human.health - before
  if (gained > 0) ledger(human, before).healed += gained
  return gained
}

/** Counts only the points actually lost, including the last fraction of a life. */
export function applyInjury(body: Human | Animal, dose: number, kind: InjuryKind = 'other'): number {
  const previous = body.health ?? 100
  const loss = inflict(body, dose)
  if (body.kind === 'human' && loss > 0) {
    const history = ledger(body, previous)
    count(history, kind, loss)
    if (body.health === 0) history.finalLoss = loss
  }
  return loss
}

/** Monotone cumulative damage due by a time measured from the beginning of the step. */
export interface ContinuousInjury {
  cause: string
  kind?: InjuryKind
  doseAt(after: number): number
}

export interface LifeInjuries {
  age: number
  oldAt: number
  doses: ContinuousInjury[]
  recovery?: number
}

export interface TimedInjury extends ContinuousInjury { start: number; end: number }

export function injuryDuring(cause: string, rate: number, start: number, end: number, kind?: InjuryKind): TimedInjury {
  return { cause, kind, start, end, doseAt: after => rate * Math.max(0, Math.min(after, end) - start) }
}

/** Settle simultaneous losses once. A bite or death can split a tick. The last
 * interval stops at the actual impact, not at the end of the simulation tick. */
export function applyIntervalInjury(body: Human | Animal, injuries: readonly ContinuousInjury[],
  impact: { dose: number; at: number }, from: number): number {
  const previous = body.health ?? 100
  const loss = inflict(body, impact.dose)
  if (!loss || body.kind !== 'human') return loss
  const history = ledger(body, previous)
  if (body.health === 0) history.finalLoss = loss
  let total = 0
  for (const injury of injuries) total += Math.max(0, injury.doseAt(impact.at) - injury.doseAt(from))
  if (total <= 0) count(history, 'other', loss)
  else for (const injury of injuries) {
    const part = injury.doseAt(impact.at) - injury.doseAt(from)
    if (part > 0) count(history, injury.kind ?? 'other', loss * (part / total))
  }
  return loss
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
