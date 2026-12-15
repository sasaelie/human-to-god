import type { AgentDecision } from './brain/AgentBrain'
import type { Human } from '../types/simulation'

/** What the person experienced. A deposited ingredient is distinct from a finished product. */
export const workEffects = {
  buildHut: ['frameAdded', 'coverAdded', 'hutReady'],
  workTree: ['treeCut', 'treeFelled', 'billetSplit'],
  craftImplement: ['equipped'],
  setHearthPiece: ['hearthWood', 'hearthStone'],
  placeVentilatedWood: ['woodVentilated'],
  cutMeat: ['portionCut'],
  placeByFire: ['placedByFire'],
  canoe: ['hullWood', 'hullFiber', 'hullShaped', 'hullReady', 'embarked', 'paddling', 'paddled', 'paddleInterrupted', 'landed', 'waiting'],
  weave: ['basketMade', 'unsuccessful'],
  makeGuard: ['guardMade', 'unsuccessful'],
  takeHide: ['hideWorn', 'unsuccessful'],
  storeBerry: ['stored'],
  discardStored: ['discarded'],
} as const satisfies Partial<Record<AgentDecision['type'], readonly string[]>>

export const workRefusals = ['unavailable', 'outOfReach', 'notHeld', 'incompatible', 'unsafe',
  'occupied', 'exhausted', 'complete', 'blocked', 'capacity'] as const
export type WorkAction = keyof typeof workEffects
export type WorkEffect = typeof workEffects[WorkAction][number]
export type WorkRefusal = typeof workRefusals[number]
export type WorkResult =
  | { state: 'refused'; reason: WorkRefusal }
  | { state: 'performed' | 'pending'; effect: WorkEffect; massKg?: number; energySpent?: number; progress?: number; distance?: number }

export type WorkOutcome = WorkResult & { kind: 'work'; at: number; action: WorkAction; targetId?: string }
type WorkDecision = Extract<AgentDecision, { type: WorkAction }>

export function isWorkDecision(decision: AgentDecision): decision is WorkDecision {
  return Object.hasOwn(workEffects, decision.type)
}

export function refused(reason: WorkRefusal): WorkResult {
  return { state: 'refused', reason }
}

export function workTargetId(decision: AgentDecision): string | undefined {
  if ('objectId' in decision) return decision.objectId
  if ('boatId' in decision) return decision.boatId
  if ('treeId' in decision) return decision.treeId
  if ('targetId' in decision) return decision.targetId
}

export function recordWork(human: Human, at: number, decision: WorkDecision, result: WorkResult): void {
  const targetId = workTargetId(decision)
  human.lastAction = { kind: 'work', at, action: decision.type,
    ...(typeof targetId === 'string' && targetId.length > 0 && targetId.length <= 160 && { targetId }), ...result }
}
