import type { Human, Position } from '../types/simulation'
import type { AgentDecision, AgentPerception } from './brain/AgentBrain'
import { canAdjustRoute, sectorSize, surveyCost } from './brain/routeLearning'
import { DECISION_SECONDS, PHYSIOLOGY, RESOURCES } from './constants'
import { recalledTerrain, rememberTerrain, terrainCell, terrainKey, type ExplorationMemory } from './illumination/explorationMemory'
import { chooseKnownFrontier, ordinaryRouteTo, type KnownRoute } from './illumination/routes'

export const ordinaryTerrainPatches = 20
export const surveySectorSize = sectorSize
export const maxSurveySectors = 20
export const maxFailedSurveys = 6
const retryAfter = 12 * DECISION_SECONDS
const progressWindow = 6 * DECISION_SECONDS
const epsilon = 0.15

type Visit = Position & { at: number }
type Destination = Position & { progressAt: number; remaining: number }

export interface OrdinaryExploration {
  terrain: ExplorationMemory
  visits: Visit[]
  destination?: Destination
  failed?: Visit[]
}

export interface SurveyIntent {
  target: Position
  distance: number
}
type SurveyRoute = KnownRoute & { revisit?: true }

const distance = (a: Readonly<Position>, b: Readonly<Position>) => Math.hypot(a.x - b.x, a.y - b.y)
const sectorKey = ({ x, y }: Position) => terrainKey(Math.floor(x / surveySectorSize), Math.floor(y / surveySectorSize))

function copyTerrain(terrain: ExplorationMemory): ExplorationMemory {
  return terrain.map(patch => ({ x: patch.x, y: patch.y, seen: [...patch.seen], land: [...patch.land] }))
}

/** Snapshot perception and physical position at decision time. No resource is inferred from a tile. */
export function observeOrdinaryExploration(view: AgentPerception, prior?: OrdinaryExploration): OrdinaryExploration | undefined {
  const earlier = prior && copyTerrain(prior.terrain)
  const terrain = rememberTerrain(view, earlier, ordinaryTerrainPatches)
  if (!terrain) return
  const here = sectorKey(view)
  const visits = (prior?.visits ?? []).filter(visit => sectorKey(visit) !== here).map(visit => ({ ...visit }))
  visits.push({ x: view.x, y: view.y, at: view.time })
  const snapshot: OrdinaryExploration = { terrain, visits: visits.slice(-maxSurveySectors) }
  const failed = (prior?.failed ?? []).filter(visit => view.time - visit.at < retryAfter).map(visit => ({ ...visit }))
  const target = prior?.destination
  const last = view.lastAction
  if (target && distance(view, target) > epsilon) {
    const obstructed = last?.kind === 'move' && (last.state === 'blocked' || last.state === 'refused')
    const stalled = view.time - target.progressAt >= progressWindow
    if (obstructed || (stalled && last?.kind === 'move')) {
      failed.push({ x: target.x, y: target.y, at: view.time })
    } else if (!stalled) {
      snapshot.destination = { ...target }
    }
  }
  if (failed.length) snapshot.failed = failed.slice(-maxFailedSurveys)
  return snapshot
}

export function recordOrdinaryExploration(human: Human, view: AgentPerception, action: AgentDecision, survey?: SurveyIntent): void {
  if (view.illuminated || !view.exploration) return
  // A brain adapter may retain its perception after decide returns.
  const observed = view.exploration
  const exploration: OrdinaryExploration = {
    terrain: copyTerrain(observed.terrain), visits: observed.visits.map(visit => ({ ...visit })),
    ...(observed.failed && { failed: observed.failed.map(failure => ({ ...failure })) }),
    ...(observed.destination && { destination: { ...observed.destination } }),
  }
  human.exploration = exploration
  if (!survey || action.type !== 'move' || action.reason !== 'explore') {
    // A brief examination at hand can interrupt a survey without erasing where the person was headed.
    if (action.type === 'interact' || action.type === 'manipulate') return
    delete exploration.destination
    return
  }
  const { target, distance: remaining } = survey
  const previous = exploration.destination
  if (!previous || distance(previous, target) > epsilon || remaining + epsilon < previous.remaining) {
    exploration.destination = { ...target, remaining, progressAt: view.time }
  }
}

export function chooseOrdinarySurvey(view: AgentPerception, heading: Position): SurveyRoute | undefined {
  const memory = view.exploration ?? observeOrdinaryExploration(view)
  if (!memory) return
  const visitors = new Map(memory.visits.map(visit => [sectorKey(visit), visit.at]))
  const stale = (point: Position) => memory.failed?.some(attempt => distance(point, attempt) < 0.8) ?? false
  const timeBudget = Math.max(2, (view.energy - 4) / PHYSIOLOGY.actionEnergyPerSecond)
  // The budget limits a discretionary excursion. It cannot turn the next
  // walkable step into a wall when staying put will not restore a vital reserve.
  // Only the next decision interval is executed, at the body's actual speed.
  const critical = Math.max(view.hunger, view.thirst ?? 0) >= PHYSIOLOGY.criticalNeed
  const canStart = (path: KnownRoute) => Number.isFinite(path.seconds) &&
    (path.seconds <= timeBudget || (critical && !path.dangerSeconds))
  const discretionary = view.passageCounts && canAdjustRoute(view)
  const rank = (point: Position, novelty: number, cost: number, step: Position) => {
    // Occupying this sector says nothing about which of its exits was tried.
    const seenAt = discretionary && sectorKey(point) === sectorKey(view) ? undefined : visitors.get(sectorKey(point))
    const recent = seenAt === undefined ? 0 : Math.max(0, 1 - (view.time - seenAt) / retryAfter)
    const length = Math.max(1, distance(view, point))
    const alignment = (heading.x * (point.x - view.x) + heading.y * (point.y - view.y)) / length
    return cost + surveyCost(view, step, recent * 2, novelty * (0.25 + 0.95 * view.dna.curiosity)) - alignment * 0.25
  }
  const route = chooseKnownFrontier(view, memory.terrain, memory.destination, rank, stale)
  if (route && canStart(route)) return route

  // A quiet circuit is useful after a while. Actual ripeness and availability are still sampled locally.
  const terrain = recalledTerrain(memory.terrain)
  let best: SurveyRoute | undefined, cheapest = Infinity
  for (const visit of memory.visits) {
    if (view.time - visit.at < RESOURCES.regrowthSeconds || stale(visit) || distance(view, visit) < surveySectorSize ||
        terrain(Math.floor(visit.x), Math.floor(visit.y)) !== terrainCell.open) continue
    const recalled = ordinaryRouteTo(view, visit)
    if (!recalled?.complete || !canStart(recalled)) continue
    const cost = recalled.seconds + (recalled.dangerSeconds ?? 0)
    if (cost < cheapest) { best = { ...recalled, revisit: true }; cheapest = cost }
  }
  return best
}
