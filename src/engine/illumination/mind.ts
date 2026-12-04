import type { Human, Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import type { ShelterProject } from './projects'
import { disprovedResource, type SurvivalIntent } from './survival'
import { rememberToolStone, settleWoodTrip, type WoodTrip } from './woodSearch'
import { rememberTerrain, type ExplorationMemory } from './explorationMemory'

export interface Landmark extends Position {
  kind: 'food' | 'water'
  at: number
}

export const pursuits = ['workshop', 'hut', 'canoe', 'conversation', 'courtship', 'exploration', 'survey', 'shelter'] as const
export type Pursuit = typeof pursuits[number]

export interface IlluminationMind {
  terrain?: ExplorationMemory
  checkedSites?: SurvivalIntent['rejected']
  toolStones?: Position[]
  woodTrip?: WoodTrip
  flints?: import('./campCooking').SparkSite[]
  camp?: import('./campCooking').CampPlan
  occupation?: { focus: Pursuit; since: number; attempted: Partial<Record<Pursuit, number>> }
  survey?: Position
  visited?: Position[]
  survival?: SurvivalIntent
  project?: ShelterProject
  landmarks?: Landmark[]
  thought?: string
  history?: string[]
  suspended?: true
}

export interface Intention {
  woodTrip?: WoodTrip
  camp?: import('./campCooking').CampPlan
  pursuit?: Pursuit
  survey?: Position
  thought: string
  survival?: SurvivalIntent
  project?: ShelterProject
  interrupted?: boolean
}

export type ReportIntention = (intention: Intention) => void

/** Recognising a resource adds a sighting. It never credits a drink, a meal or a neural trial. */
function updateLandmarks(view: AgentPerception): Landmark[] {
  const seen: Landmark[] = []
  for (const entity of view.nearby) {
    if (entity.kind !== 'fresh_water' && entity.kind !== 'berry_safe') continue
    const kind = entity.kind === 'fresh_water' ? 'water' : 'food'
    const sameKind = seen.filter(s => s.kind === kind)
    if (sameKind.length >= 3 || sameKind.some(s => Math.hypot(s.x - entity.x, s.y - entity.y) < 3)) continue
    seen.push({ kind, at: view.time, x: entity.x, y: entity.y })
  }
  const older = (view.illuminationMind?.landmarks ?? []).filter(site =>
    !disprovedResource(view, site.kind, site) &&
    !seen.some(s => s.kind === site.kind && Math.hypot(site.x - s.x, site.y - s.y) < 3))
  // Keep the most recent observations of each resource, including when a shore contains many drinking sites.
  const entries = [...seen, ...older]
  return [...entries.filter(s => s.kind === 'water').slice(0, 6), ...entries.filter(s => s.kind === 'food').slice(0, 6)]
}

export function recordIntention(human: Human, view: AgentPerception, decision: AgentDecision, intention: Intention | undefined, explanation: string): void {
  if (!view.illuminated) return
  const mind = human.illuminationMind ??= {}
  let thought = intention?.thought ?? explanation
  const acted = decision.type === 'idle' || human.activity === 'acting' || human.activity === 'sleeping' ||
    (decision.type === 'court' && human.courtship?.targetId === decision.targetId && human.courtship.at === view.time) ||
    (decision.type === 'canoe' && decision.verb === 'wait' && view.canoe?.aboard === true && view.canoe.boat?.id === decision.boatId)
  if (acted && mind.suspended && !intention?.interrupted) {
    if (intention?.survival && intention.survival.need === mind.survival?.need) thought = 'Je reprends ma recherche. ' + thought
    else if (intention?.project && mind.project) thought = 'Je reprends mon projet. ' + thought
  }
  if (intention?.interrupted && (intention.survival || mind.survival || mind.project)) mind.suspended = true
  else if (!intention?.interrupted) delete mind.suspended
  if (!acted && intention) thought = 'Je dois réévaluer mon action. ' + thought
  if (decision.type === 'interact' && view.thirst !== undefined && human.thirst !== undefined && human.thirst < view.thirst) {
    thought = 'J’ai bu de l’eau douce. Ma soif a diminué.'
  } else if (intention?.survival?.need === 'food' && human.hunger < view.hunger) {
    thought = 'J’ai mangé. Ma faim a diminué.'
  }
  if (intention?.survival) {
    mind.survival = intention.survival
    if (intention.survival.rejected?.length) mind.checkedSites = intention.survival.rejected
    else delete mind.checkedSites
  }
  else if (!intention?.interrupted) delete mind.survival
  if (intention?.project && acted) mind.project = intention.project
  if (intention?.camp && acted) mind.camp = intention.camp
  const trip = settleWoodTrip(view, mind.woodTrip, intention?.woodTrip, acted)
  if (trip) mind.woodTrip = trip
  else delete mind.woodTrip
  if (view.workshop) {
    const places = rememberToolStone(view)
    if (places.length) mind.toolStones = places
    else delete mind.toolStones
  }
  if (view.campCooking && (view.campCooking.flints.length || mind.flints)) mind.flints = view.campCooking.flints
  if (intention?.pursuit) {
    const focus = intention.pursuit
    const old = mind.occupation
    mind.occupation = { focus, since: old?.focus === focus ? old.since : view.time,
      attempted: { ...old?.attempted, [focus]: view.time } }
    if (intention.survey && acted) mind.survey = { ...intention.survey }
  }
  const visited = mind.visited ??= []
  if (!visited.some(place => Math.hypot(view.x - place.x, view.y - place.y) < 5)) {
    visited.push({ x: view.x, y: view.y })
    if (visited.length > 16) visited.shift()
  }
  mind.landmarks = updateLandmarks(view)
  const terrain = rememberTerrain(view, mind.terrain)
  if (terrain) mind.terrain = terrain
  mind.thought = thought.slice(0, 240)
  const history = mind.history ??= []
  if (history[history.length - 1] !== mind.thought) {
    history.push(mind.thought)
    if (history.length > 6) history.shift()
  }
}
