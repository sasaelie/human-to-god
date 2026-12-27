import type { Human } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from './AgentBrain'
import { bearing, canAdjustRoute } from './routeLearning'
import { gaugeReward } from './survivalReward'
import { confirmedDelivery, sameDelivery, validDelivery, type DeliveryEstimate, type DeliveryTarget } from './deliveries'
import { PHYSIOLOGY, DECISION_SECONDS } from '../constants'

export const transitionLimit = 64
const movementCount = 8
const deliveryAction = 10
const clamp = (x: number) => Math.max(-1, Math.min(1, x))

/** One table per owner. 0–7 are bearings. A local meal, drink or verified delivery ends a trip. */
export interface Transition {
  from: number
  delivery?: DeliveryTarget
  action: number
  to: number | null
  seconds: number
  reward: number
  at: number
  value: number
  trials: number
}
interface Departure {
  at: number
  from: number
  delivery?: DeliveryTarget
  action: number
  energy: number
}
export interface PlanningMemory {
  rows: Transition[]
  cursor: number
  rehearsals: number
  /** Last leg processed on a continuous, verified chain, if two backups were not enough. */
  resumeIndex?: number
  pending?: Departure
}

/** Two-cell sectors distinguish the two sides of a junction. The width is
 * geometry only. Neither unexplored terrain nor distant resources are read. */
export function situation(view: Pick<AgentPerception, 'x' | 'y' | 'hunger' | 'thirst' | 'carrying'>, width: number): number {
  const tile = Math.floor(view.x / 2) + Math.floor(view.y / 2) * Math.ceil(width / 2)
  const thirst = view.thirst ?? 0
  const need = Math.max(view.hunger, thirst) < 30 ? 0 : view.hunger > thirst ? 1 : 2
  return tile * 6 + need * 2 + Number(!!view.carrying)
}

function nextValue(memory: PlanningMemory, row: Transition): number {
  if (row.to === null) return 0
  let best = -Infinity
  for (const next of memory.rows) {
    // Don't reinforce staying in the same sector by bootstrapping from the same heading.
    if (next !== row && next.from === row.to && next.value > best && sameDelivery(next.delivery, row.delivery)) best = next.value
  }
  return best === -Infinity ? 0 : best
}

function backup(memory: PlanningMemory, row: Transition, now: number, planning: boolean, observedNext?: number): void {
  // Dyna-Q+ optimism is capped, and only applies to a once productive route.
  // Never apply it to a substance, a blocked action, or a remembered injury.
  const bonus = planning && row.to !== null && row.to !== row.from && row.value > 0 && row.trials > 1
    ? Math.min(0.06, 0.003 * Math.sqrt(Math.max(0, now - row.at))) : 0
  const estimate = row.reward + bonus + 0.87 ** Math.max(row.seconds, 0.5) * (observedNext ?? nextValue(memory, row))
  const rate = observedNext !== undefined ? 0.8 : planning ? 0.36 : 0.65
  row.value = clamp(row.value + rate * (estimate - row.value))
}

/** Only uninterrupted steps of the same journey justify replaying a measured return. */
function continuous(leg: Transition, next: Transition): boolean {
  return leg.to === next.from && leg.seconds > 0 && Math.abs(leg.at + leg.seconds - next.at) < 1e-8 &&
    sameDelivery(leg.delivery, next.delivery)
}

/** Prefer a real predecessor after a fresh consequence. Otherwise rotate through
 * the learned model without consuming the random stream of the physical world. */
export function rehearse(memory: PlanningMemory, now: number, credit?: Transition): void {
  const rows = memory.rows
  if (!rows.length) return
  const terminal = credit && credit === rows.at(-1) && credit.action >= movementCount
  let index = terminal ? memory.resumeIndex ?? rows.length - 1 : -1
  let prior = index < 0 ? credit : rows[index]
  const count = Math.min(2, rows.length)
  for (let j = 0; j < count; j++) {
    if (index > 0 && continuous(rows[index - 1], rows[index])) {
      // Back up the observed successor, not the best hypothetical alternative.
      // Its value already includes the uncertainty of the terminal observation.
      const leg = rows[index - 1]
      backup(memory, leg, now, true, rows[index].value)
      memory.rehearsals = Math.min(Number.MAX_SAFE_INTEGER, memory.rehearsals + 1)
      prior = leg
      index--
      continue
    }
    index = -1
    let candidate: Transition | undefined
    if (prior) {
      for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i]
        if (row.to === prior.from && row.at < prior.at && row.from !== row.to && sameDelivery(row.delivery, prior.delivery)) {
          candidate = row
          break
        }
      }
    }
    if (!candidate) {
      candidate = rows[memory.cursor % rows.length]
      memory.cursor = (memory.cursor + 1) % rows.length
    }
    backup(memory, candidate, now, true)
    memory.rehearsals = Math.min(Number.MAX_SAFE_INTEGER, memory.rehearsals + 1)
    prior = candidate
  }
  if (terminal) {
    if (index > 0 && continuous(rows[index - 1], rows[index])) memory.resumeIndex = index
    else delete memory.resumeIndex
  }
}

function experience(memory: PlanningMemory, observation: Omit<Transition, 'value' | 'trials'>): void {
  const { rows } = memory
  delete memory.resumeIndex
  const index = rows.findIndex(row => row.from === observation.from && row.action === observation.action &&
    sameDelivery(row.delivery, observation.delivery))
  const previous = index < 0 ? undefined : rows.splice(index, 1)[0]
  const row: Transition = { ...observation, trials: Math.min(255, 1 + (previous?.trials ?? 0)),
    value: previous?.to === observation.to ? previous.value : 0 }
  rows.push(row)
  if (rows.length > transitionLimit) rows.shift()
  backup(memory, row, row.at, false)
}

function model(owner: Human): PlanningMemory {
  return owner.planning ??= { rows: [], cursor: 0, rehearsals: 0 }
}

export function recordJourney(owner: Human, view: AgentPerception, decision: AgentDecision, width: number): void {
  const result = owner.lastAction
  if (result?.at === view.time && result.kind === 'move' && decision.type === 'move' && result.state === 'walking') {
    model(owner).pending = { at: result.at, action: bearing(result.direction.x, result.direction.y),
      from: situation(view, width), energy: view.energy,
      ...(view.carrying && decision.delivery && { delivery: { ...decision.delivery } }) }
  } else if (result?.at === view.time && result.kind === 'contact' && result.state === 'performed' && result.consumption) {
    const effect = result.consumption
    // A meal from a basket says nothing about the usefulness of the place where it was eaten.
    if (result.action === 'eatStored' || result.action === 'eatMeat' && view.meals?.portions.some(piece =>
      piece.id === result.targetId && piece.held)) return
    const action = effect.source === 'fresh_water' || effect.source === 'salt_water' ? 9 : 8
    experience(model(owner), { at: result.at, from: situation(view, width), action, to: null,
      seconds: 0, reward: gaugeReward(effect) })
  } else if (result?.kind === 'work' && view.carrying) {
    const delivery = confirmedDelivery(owner, decision, view.time, width)
    const previous = owner.planning?.rows.at(-1)
    // Only the trip that just reached this worksite can benefit. Repeated work in place
    // and deliveries after an unrelated interruption are physical facts, not new routes.
    if (delivery && previous && previous.seconds > 0 && previous.to === situation(view, width) &&
        Math.abs(previous.at + previous.seconds - view.time) < 1e-8 && sameDelivery(delivery, previous.delivery)) {
      experience(model(owner), { at: view.time, from: previous.to, action: deliveryAction, delivery,
        to: null, seconds: 0, reward: 1 })
    }
  }
  // A leg and its outcome can settle together. Share one planning budget.
  const memory = owner.planning
  const newest = memory?.rows.at(-1)
  if (memory && newest && decision.type !== 'sleep' && view.time - newest.at <= DECISION_SECONDS + 1e-8) {
    rehearse(memory, view.time, newest)
  }
}

/** Resolve the previous leg exactly once before pricing this decision.
 * The only output to the brain is a detached, local vector of estimates. */
export function finishJourney(owner: Human, view: AgentPerception, width: number): number[] | undefined {
  const memory = owner.planning
  if (!memory) return
  const pending = memory.pending
  const current = situation(view, width)
  if (pending) {
    delete memory.pending
    const leg = owner.lastAction
    if (leg?.at === pending.at && leg.kind === 'move' && view.time > pending.at) {
      const elapsed = view.time - pending.at
      const spent = Math.max(0, Math.min(1.5 * PHYSIOLOGY.actionEnergyPerSecond * elapsed, pending.energy - view.energy))
      // No credit for a displacement that never happened or for another actor's injury.
      const blocked = leg.state === 'blocked' || leg.state === 'refused' || leg.distance <= 0
      experience(memory, { at: pending.at, from: pending.from, action: pending.action,
        ...(pending.delivery && { delivery: pending.delivery }),
        to: blocked ? null : current, seconds: elapsed, reward: clamp(-spent / 25 - (blocked ? 0.18 : 0)) })
    }
  }
  if (!canAdjustRoute(view)) return
  let estimates: number[] | undefined
  for (const row of memory.rows) {
    if (row.from !== current || row.delivery || row.action >= movementCount) continue
    estimates ??= new Array<number>(movementCount).fill(0)
    estimates[row.action] = row.value
  }
  return estimates
}

/** Keep project routes private and detached from general survival and exploration values. */
export function deliveryEstimates(owner: Human, view: AgentPerception, width: number): DeliveryEstimate[] | undefined {
  if (!view.carrying || !owner.planning || !canAdjustRoute(view)) return
  const here = situation(view, width)
  let offers: DeliveryEstimate[] | undefined
  for (const row of owner.planning.rows) {
    if (!row.delivery || row.from !== here || row.action >= movementCount) continue
    offers ??= []
    offers.push({ ...row.delivery, direction: row.action, value: row.value })
  }
  return offers
}

type Fields = Record<string, unknown>
const object = (data: unknown): data is Fields => data !== null && typeof data === 'object' && !Array.isArray(data)
const range = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
const integer = (n: unknown, max: number): n is number => range(n, 0, max) && Number.isSafeInteger(n)

export function validPlanning(data: unknown, width: number, height: number, now: number): boolean {
  const maxState = Math.ceil(width / 2) * Math.ceil(height / 2) * 6 - 1
  if (!object(data) || !Array.isArray(data.rows) || data.rows.length > transitionLimit ||
      !integer(data.cursor, Math.max(0, data.rows.length - 1)) || !integer(data.rehearsals, Number.MAX_SAFE_INTEGER)) return false
  let last = -1
  const seen = new Set<string>()
  for (const row of data.rows as unknown[]) {
    if (!object(row) || !integer(row.from, maxState) || !integer(row.action, deliveryAction) ||
        !range(row.at, 0, now) || row.at <= last || !range(row.seconds, 0, now - row.at + 1e-8) ||
        !range(row.reward, -1, 1) || !range(row.value, -1, 1) || !integer(row.trials, 255) || row.trials < 1 ||
        (row.to !== null && !integer(row.to, maxState)) ||
        (row.action >= movementCount ? row.to !== null || row.seconds !== 0 : row.seconds <= 0 || row.reward > 0)) return false
    const delivery = row.delivery
    if (delivery !== undefined && (!validDelivery(delivery, width, height) || row.from % 2 !== 1)) return false
    if (row.action >= movementCount && (delivery !== undefined) !== (row.action === deliveryAction)) return false
    if (row.action === deliveryAction && row.reward !== 1) return false
    const key = row.from + '/' + row.action + (delivery ? '/' + delivery.project + '/' + delivery.x + '/' + delivery.y : '')
    if (seen.has(key)) return false
    seen.add(key)
    last = row.at
  }
  if (data.resumeIndex !== undefined) {
    const rows = data.rows as Transition[]
    if (!integer(data.resumeIndex, rows.length - 2) || data.resumeIndex < 1 ||
        rows[rows.length - 1].action < movementCount) return false
    for (let i = data.resumeIndex; i < rows.length; i++) if (!continuous(rows[i - 1], rows[i])) return false
  }
  const p = data.pending
  return p === undefined || object(p) && integer(p.from, maxState) && integer(p.action, 7) &&
    (p.delivery === undefined || validDelivery(p.delivery, width, height) && p.from % 2 === 1) &&
    range(p.energy, 0, 100) && range(p.at, 0, now) && p.at > last
}
