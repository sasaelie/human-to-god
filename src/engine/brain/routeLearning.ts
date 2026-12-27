import { needsProtection } from './bodySignals'
import { reducedEffort, sleepThreshold } from '../vitals'
import { PHYSIOLOGY } from '../constants'
import type { Human, Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from './AgentBrain'

export const sectorSize = 4
export const maxPassages = 32
export const sector = (coordinate: number) => Math.floor(coordinate / sectorSize)
export const bearing = (dx: number, dy: number) => (Math.round(Math.atan2(dy, dx) * 4 / Math.PI) + 8) % 8

/** The action is a survey, never a delivery, escape or trip to an identified resource. */
export interface Passage extends Position {
  direction: number
  trials: number
  at: number
}

function continuing(pass: Passage, movement: AgentPerception['lastAction']): boolean {
  return movement?.kind === 'move' && movement.at === pass.at && movement.state === 'walking' && movement.distance > 0
}

/** Resolve the count after the engine has accepted an actual attempt. */
export function recordPassage(human: Human, view: AgentPerception, decision: AgentDecision): void {
  if (decision.type !== 'move' || decision.reason !== 'explore') return
  const movement = human.lastAction
  if (movement?.kind !== 'move' || movement.at !== view.time || movement.state === 'refused') return
  const x = sector(view.x), y = sector(view.y)
  const direction = bearing(movement.direction.x, movement.direction.y)
  const memory = human.passages ??= []
  const index = memory.findIndex(p => p.x === x && p.y === y && p.direction === direction)
  const prior = index < 0 ? undefined : memory.splice(index, 1)[0]
  // A slow walker may spend several decision intervals leaving the same sector.
  const increment = prior && continuing(prior, view.lastAction) ? 0 : 1
  memory.push({ x, y, direction, trials: Math.min(255, (prior?.trials ?? 0) + increment), at: view.time })
  if (memory.length > maxPassages) memory.shift()
}

/** At most eight counters leave the individual. A brain cannot change the remembered route. */
export function localPassages(human: Human): number[] | undefined {
  if (!human.passages?.length) return
  const x = sector(human.x), y = sector(human.y)
  let counts: number[] | undefined
  for (const p of human.passages) {
    if (p.x !== x || p.y !== y) continue
    // Do not count the unfinished crossing against itself when the visible frontier moves.
    const completed = p.trials - Number(continuing(p, human.lastAction))
    if (completed < 1) continue
    counts ??= new Array<number>(8).fill(0)
    counts[p.direction] = completed
  }
  return counts
}

/** Recording a journey is always useful. An optional bias may not divert a body in distress. */
export function canAdjustRoute(view: AgentPerception): boolean {
  return Math.max(view.hunger, view.thirst ?? 0) < PHYSIOLOGY.criticalNeed && view.health >= reducedEffort.health &&
    view.energy >= PHYSIOLOGY.fatigueThreshold && (view.sleepDebt ?? 0) < sleepThreshold.start && !needsProtection(view)
}

/** Use only to break ties among reachable routes. No proposal can create a route. */
export function travelValue(view: AgentPerception, direction: Position): number {
  const estimates = view.routeEstimates
  if (!estimates || !canAdjustRoute(view)) return 0
  return estimates[bearing(direction.x, direction.y)] ?? 0
}

/** MiniGrid's next-action 1/sqrt(N) reduces a single novelty credit. Recency and
 * repetition overlap, so only the larger discount applies. No bodily reward. */
export function surveyCost(view: AgentPerception, step: Position, recent: number, novelty: number): number {
  if ((view.passageCounts || view.routeEstimates) && !canAdjustRoute(view)) return recent - novelty
  const count = view.passageCounts?.[bearing(step.x - view.x, step.y - view.y)] ?? 0
  const discount = count ? Math.min(1.5, novelty * (1 - 1 / Math.sqrt(1 + count))) : 0
  const estimate = view.routeEstimates ? travelValue(view, { x: step.x - view.x, y: step.y - view.y }) : 0
  return Math.max(recent, discount) - novelty - 0.6 * estimate
}

export function validPassages(data: unknown, width: number, height: number, now: number): boolean {
  if (!Array.isArray(data) || data.length > maxPassages) return false
  let at = -1
  const keys = new Set<string>()
  for (const value of data as unknown[]) {
    if (!value || typeof value !== 'object') return false
    const p = value as Partial<Passage>
    if (p.x === undefined || !Number.isInteger(p.x) || p.x < 0 || p.x * sectorSize >= width ||
        p.y === undefined || !Number.isInteger(p.y) || p.y < 0 || p.y * sectorSize >= height ||
        p.direction === undefined || !Number.isInteger(p.direction) || p.direction < 0 || p.direction > 7 ||
        p.trials === undefined || !Number.isInteger(p.trials) || p.trials < 1 || p.trials > 255 ||
        p.at === undefined || !Number.isFinite(p.at) || p.at < 0 || p.at <= at || p.at > now) return false
    const key = p.x + '/' + p.y + '/' + p.direction
    if (keys.has(key)) return false
    keys.add(key)
    at = p.at
  }
  return true
}
