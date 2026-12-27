import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import type { Pursuit } from './mind'
import type { ActionOutcome } from '../actionOutcome'
import { actionProgressed } from '../actionOutcome'
import { describeActionOutcome } from '../brain/describeThought'

export interface ProjectOffer {
  pursuit: Pursuit
  action: AgentDecision['type']
  seconds?: number
  riskSeconds?: number
  novelty?: number
}

export type ProjectPair = readonly [ProjectOffer, ProjectOffer]
type Evidence = 'seen' | 'remembered' | 'unknown'

/** Only this anonymised question can leave the local comparison module for the worker. */
export interface ProjectMemoryHint {
  pursuit: Pursuit
  attempts: number
  value: number
  last: 'progress' | 'setback' | 'interrupted' | 'completed' | 'unconfirmed'
  reviewed: boolean
}

export interface ProjectQuestion {
  memories?: readonly ProjectMemoryHint[]
  health: number
  hunger: number
  thirst: number
  energy: number
  thermal: number
  food: Evidence
  water: Evidence
  options: ProjectPair
}

export interface ProjectCase {
  id: string
  at: number
  selected: Pursuit
  question: ProjectQuestion
}

export interface MeasuredChoice extends ProjectCase {
  firstStep: 'progress' | 'setback' | 'unconfirmed'
  feedback?: string
}

// Keep a fixed set of scalar fields even if a future planner attaches its whole route to an offer.
function compactOffer({ pursuit, action, seconds, riskSeconds, novelty }: ProjectOffer): ProjectOffer {
  return { pursuit, action, ...(seconds !== undefined && { seconds }), ...(riskSeconds !== undefined && { riskSeconds }),
    ...(novelty !== undefined && { novelty }) }
}

export function projectCase(view: AgentPerception, pair: ProjectPair): ProjectCase {
  const hint = (kind: 'food' | 'water'): Evidence => {
    const subject = kind === 'food' ? 'berry_safe' : 'fresh_water'
    if (view.nearby.some(entity => entity.kind === subject)) return 'seen'
    if (view.illuminationMind?.landmarks?.some(site => site.kind === kind)) return 'remembered'
    return 'unknown'
  }
  // Alternate which slot holds the local winner. No draw from the simulation's random stream.
  const [best, alternative] = pair
  const swap = Math.floor(view.time) % 2 === 0
  return { id: view.id, at: view.time, selected: best.pursuit, question: {
    health: Math.round(view.health), hunger: Math.round(view.hunger), thirst: Math.round(view.thirst ?? 0),
    energy: Math.round(view.energy), thermal: Math.round(view.thermalLoad ?? 0), food: hint('food'), water: hint('water'),
    options: swap ? [compactOffer(alternative), compactOffer(best)] : [compactOffer(best), compactOffer(alternative)],
  } }
}

export function closeProjectCase(value: ProjectCase, last?: ActionOutcome): MeasuredChoice {
  if (!last || last.at !== value.at || last.kind === 'work' && last.state === 'pending') {
    return { ...value, firstStep: 'unconfirmed' }
  }
  return { ...value, firstStep: actionProgressed(last) ? 'progress' : 'setback', feedback: describeActionOutcome(last) }
}
