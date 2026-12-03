import type { Human, Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import type { ShelterProject } from './projects'
import type { SurvivalIntent } from './survival'

export interface Landmark extends Position {
  kind: 'food' | 'water'
  at: number
}

export interface IlluminationMind {
  survival?: SurvivalIntent
  project?: ShelterProject
  landmarks?: Landmark[]
  thought?: string
  history?: string[]
}

export interface Intention {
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
    if (seen.filter(s => s.kind === kind).length >= 3 || seen.some(s => s.kind === kind && Math.hypot(s.x-entity.x,s.y-entity.y) < 3)) continue
    seen.push({ kind, at: view.time, x: entity.x, y: entity.y })
  }
  const older = (view.illuminationMind?.landmarks ?? []).filter(site => Math.hypot(site.x-view.x, site.y-view.y) > 1.5 &&
    !seen.some(s => s.kind === site.kind && Math.hypot(site.x-s.x,site.y-s.y) < 3))
  // Keep the most recent observations of each resource, including when a shore contains many drinking sites.
  const entries = [...seen, ...older]
  return [...entries.filter(s => s.kind === 'water').slice(0,6), ...entries.filter(s => s.kind === 'food').slice(0,6)]
}

export function recordIntention(human: Human, view: AgentPerception, decision: AgentDecision, intention: Intention | undefined, explanation: string): void {
  if (!view.illuminated) return
  const mind = human.illuminationMind ??= {}
  let thought = intention?.thought ?? explanation
  const acted = decision.type === 'idle' || human.activity === 'acting' || human.activity === 'sleeping'
  if (!acted && intention) thought = 'Je dois réévaluer mon action. ' + thought
  if (intention?.survival) mind.survival = intention.survival
  else if (!intention?.interrupted) delete mind.survival
  if (intention?.project && acted) mind.project = intention.project
  mind.landmarks = updateLandmarks(view)
  mind.thought = thought.slice(0, 240)
  const history = mind.history ??= []
  if (history[history.length - 1] !== mind.thought) {
    history.push(mind.thought)
    if (history.length > 6) history.shift()
  }
}
