import type { Human, Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import type { ShelterProject } from './projects'
import type { SurvivalIntent } from './survival'
import { rememberToolStone, settleWoodTrip, type WoodTrip } from './woodSearch'
import { rememberTerrain, type ExplorationMemory } from './explorationMemory'
import { describeActionOutcome, withActionFeedback } from '../brain/describeThought'
import { actionProgressed } from '../actionOutcome'
import type { HutTrip } from './huts'
import { HUT_COVER_KG, HUT_FRAME_KG } from '../hutStructure'
import { observesCell } from './routes'

export interface Landmark extends Position {
  kind: 'food' | 'water'
  at: number
}

/** Last actual recovery leg. Its preference expires on the very next
 * assessment unless the remaining accessible path has shortened. */
export interface RefugeTrip extends Position {
  against: 'cold' | 'heat'
  distance: number
}

export const pursuits = ['workshop', 'hut', 'canoe', 'conversation', 'courtship', 'exploration', 'survey', 'shelter', 'experiment'] as const
export type Pursuit = typeof pursuits[number]

const workNames = { hut: 'la cabane', canoe: 'la pirogue', workshop: 'la fabrication d’un outil',
  hearth: 'le foyer', shelter: 'la mise à couvert', experiment: 'mon essai' } as const
type WorkName = keyof typeof workNames
export function isWorkName(value: unknown): value is WorkName {
  return typeof value === 'string' && Object.hasOwn(workNames, value)
}

export interface IlluminationMind {
  terrain?: ExplorationMemory
  checkedSites?: SurvivalIntent['rejected']
  toolStones?: Position[]
  woodTrip?: WoodTrip
  hutTrip?: HutTrip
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
  refugeTrip?: RefugeTrip
  work?: { name: WorkName; paused?: true; cell?: number }
}

export interface Intention {
  /** Valid choices for a live pilot, including during an ongoing occupation. */
  opportunities?: import('./projectObservation').ProjectPair
  /** A validated strategic choice. The worker never supplies an action or a world coordinate. */
  strategic?: { local: Pursuit; requestedAt: number }
  /** Ephemeral offers. Only the two project labels may remain in the personal decision trail. */
  comparison?: import('./projectObservation').ProjectPair
  woodTrip?: WoodTrip
  hutTrip?: HutTrip
  camp?: import('./campCooking').CampPlan
  pursuit?: Pursuit
  survey?: Position
  thought: string
  ordinarySurvey?: import('../ordinaryExploration').SurveyIntent
  survival?: SurvivalIntent
  project?: ShelterProject
  interrupted?: boolean
  refugeTrip?: RefugeTrip
}

export type ReportIntention = (intention: Intention) => void

/** Describe a change only when the old task was actually being performed.
 * The interruption reason comes from the chosen action's own explanation. */
function changeOfWork(mind: IlluminationMind, view: AgentPerception, intention: Intention | undefined, decision: AgentDecision) {
  const prior = mind.work
  const name = intention?.camp ? 'hearth' : intention?.survival ? undefined : intention?.pursuit
  if (name === 'hearth' && decision.type === 'eatMeat') {
    delete mind.work
    return
  }
  if (isWorkName(name)) {
    const cell = intention?.camp?.cell
    mind.work = { name, ...(cell !== undefined && { cell }) }
    if (prior?.paused && prior.name === name && prior.cell === cell) return 'Je reprends ' + workNames[name] + '. '
    return
  }
  if (prior?.name === 'hearth' && view.restHere?.protected &&
      view.campCooking?.sites.some(s => s.cell === prior.cell && s.adjacent && s.fire?.hearth)) {
    delete mind.work
    return
  }
  if (prior && !prior.paused && (intention?.interrupted || intention?.survival || decision.type === 'sleep')) {
    prior.paused = true
    return 'Je laisse de côté ' + workNames[prior.name] + '. '
  }
  if (intention?.pursuit && !intention.survival && !intention.interrupted) delete mind.work
}

export function recordIntention(human: Human, view: AgentPerception, decision: AgentDecision, intention: Intention | undefined, explanation: string): void {
  if (!view.illuminated) return
  const mind = human.illuminationMind ??= {}
  let thought = decision.type === 'move' && decision.recalledPassage ? explanation : intention?.thought ?? explanation
  const outcome = human.lastAction
  const possible = decision.type === 'idle' || human.activity === 'acting' || human.activity === 'sleeping' ||
    (decision.type === 'court' && human.courtship?.targetId === decision.targetId && human.courtship.at === view.time)
  // Keep the destination of an accepted journey. Distance is settled by movement, not by choosing it.
  const travelling = outcome?.kind === 'move' && outcome.state === 'walking' ||
    outcome?.kind === 'work' && outcome.state === 'pending'
  const committed = outcome ? actionProgressed(outcome) || travelling : possible
  const change = committed && changeOfWork(mind, view, intention, decision)
  if (change) thought = change + thought
  else if (committed && mind.suspended && !intention?.interrupted) {
    if (intention?.survival && intention.survival.need === mind.survival?.need) thought = 'Je reprends ma recherche. ' + thought
    else if (intention?.project && mind.project) thought = 'Je reprends mon projet. ' + thought
  }
  if (intention?.interrupted && (mind.survival || mind.project)) mind.suspended = true
  else if (committed && !intention?.interrupted) delete mind.suspended
  if (intention?.refugeTrip && committed && decision.type === 'move') mind.refugeTrip = { ...intention.refugeTrip }
  else delete mind.refugeTrip
  const feedback = describeActionOutcome(outcome)
  if (!committed && intention && !feedback) thought = 'Je dois réévaluer mon action. ' + thought
  if (intention?.survival) {
    // Seeing a possible new target while taking shelter is not the same as
    // pursuing it. Preserve the interrupted goal, but still log negative evidence.
    if (committed && !intention.interrupted) mind.survival = intention.survival
    if (intention.survival.rejected?.length) mind.checkedSites = intention.survival.rejected
    else delete mind.checkedSites
  }
  else if (!intention?.interrupted) delete mind.survival
  if (intention?.project && committed) mind.project = intention.project
  if (intention?.camp && committed) mind.camp = intention.camp
  if (intention?.hutTrip && committed) mind.hutTrip = intention.hutTrip
  const hutTrip = mind.hutTrip
  if (hutTrip && observesCell(view, hutTrip.site)) {
    const hut = view.huts?.sites.find(site => site.x === hutTrip.site.x && site.y === hutTrip.site.y)
    if (!hut || (hutTrip.need === 'frame' ? HUT_FRAME_KG - hut.frameKg : HUT_COVER_KG - hut.coverKg) <= 1e-8) delete mind.hutTrip
  }
  const trip = settleWoodTrip(view, mind.woodTrip, intention?.woodTrip, committed)
  if (trip) mind.woodTrip = trip
  else delete mind.woodTrip
  if (view.workshop) {
    const places = rememberToolStone(view)
    if (places.length) mind.toolStones = places
    else delete mind.toolStones
  }
  if (view.campCooking && (view.campCooking.flints.length || mind.flints)) mind.flints = view.campCooking.flints
  if (intention?.pursuit && committed) {
    const focus = intention.pursuit
    const old = mind.occupation
    mind.occupation = { focus, since: old?.focus === focus ? old.since : view.time,
      attempted: { ...old?.attempted, [focus]: view.time } }
  }
  // Looking for safety can use a frontier without opening a voluntary project.
  if (intention?.survey && committed) mind.survey = { ...intention.survey }
  const visited = mind.visited ??= []
  if (!visited.some(place => Math.hypot(view.x - place.x, view.y - place.y) < 5)) {
    visited.push({ x: view.x, y: view.y })
    if (visited.length > 16) visited.shift()
  }
  const terrain = rememberTerrain(view, mind.terrain)
  if (terrain) mind.terrain = terrain
  mind.thought = withActionFeedback(thought, feedback)
  const history = mind.history ??= []
  if (history[history.length - 1] !== mind.thought) {
    history.push(mind.thought)
    if (history.length > 6) history.shift()
  }
}
