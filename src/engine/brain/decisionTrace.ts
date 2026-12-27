import type { Human } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from './AgentBrain'
import type { Intention } from '../illumination/mind'
import { describeActionOutcome } from './describeThought'

export const traceLimit = 4
export const evidenceLabels = {
  seen: 'Perception directe', remembered: 'Souvenir', reported: 'Témoignage',
  revealed: 'Savoir révélé', trial: 'Essai', sensed: 'État du corps', intent: 'Intention',
} as const

/** at + owner is the identity of a trial. The text is never an input to a decision. */
export interface DecisionTrace {
  at: number
  source: keyof typeof evidenceLabels
  intent: string
  result?: string
  relief?: number
}

function evidence(view: AgentPerception, decision: AgentDecision, plan?: Intention): DecisionTrace['source'] {
  if (plan?.pursuit === 'experiment') return 'trial'
  if ('purpose' in decision) {
    if (decision.purpose === 'imitation') return 'reported'
    if (decision.purpose === 'warmthTrial') return 'trial'
    if (decision.purpose === 'warmth') return view.illuminated ? 'revealed' : 'remembered'
  }
  if (decision.type === 'sleep') return 'sensed'
  if (plan?.survival?.evidence && !plan.interrupted) return plan.survival.evidence
  if (decision.type === 'move') {
    if (decision.reason === 'recall' || decision.reason === 'thermalRecall' || decision.materialSite?.recalled) return 'remembered'
    if (decision.reason === 'explore') return 'trial'
  }
  if ('targetId' in decision && view.nearby.some(entity => entity.id === decision.targetId)) return 'seen'
  return 'intent'
}

function observed(human: Human, at: number, closing: boolean): string | undefined {
  const action = human.lastAction
  if (!action || action.at !== at) {
    if (human.activity === 'sleeping' && human.restStartEnergy !== undefined) {
      if (!closing) return
      const gain = Math.round((human.energy - human.restStartEnergy) * 10) / 10
      return gain > 0 ? `Repos · +${String(gain).replace('.', ',')} énergie.` : 'Repos sans gain d’énergie mesurable.'
    }
    return 'Aucun résultat physique confirmé.'
  }
  if (action.kind === 'work' && action.state === 'pending') return closing ? 'Travail encore inachevé.' : undefined
  if (action.kind === 'move' && action.state === 'walking') {
    if (!closing) return
    return action.distance > 0 ? 'J’ai progressé sans confirmer mon arrivée.' : 'Je n’ai pas avancé.'
  }
  return describeActionOutcome(action) ?? (action.kind === 'manipulate' && action.effect?.success
    ? 'Le geste a modifié la matière ou sa position.' : 'Contact sans effet mesuré sur mes besoins.')
}

/** Seal a delayed result before the next decision can replace lastAction or restStartEnergy. */
export function finishTrace(human: Human): void {
  const trace = human.decisionTrail?.at(-1)
  if (trace && !trace.result) trace.result = observed(human, trace.at, true)
}

export function recordTrace(human: Human, view: AgentPerception, decision: AgentDecision, intent: string, plan?: Intention): void {
  const trail = human.decisionTrail ??= []
  const result = observed(human, view.time, false)
  trail.push({ at: view.time, source: evidence(view, decision, plan), intent: intent.slice(0, 240), ...(result && { result }) })
  if (trail.length > traceLimit) trail.shift()
}

/** The live leg may have finished between the last decision and the inspector refresh. */
export function traceResult(human: Human, trace: DecisionTrace): string {
  return trace.result ?? observed(human, trace.at, false) ?? 'En cours…'
}

export function validDecisionTrail(data: unknown, now: number): data is DecisionTrace[] {
  if (!Array.isArray(data) || data.length > traceLimit) return false
  let last = -1
  for (const [i, record] of data.entries()) {
    if (!record || typeof record !== 'object' || !Number.isFinite(record.at) || record.at < 0 ||
        record.at <= last || record.at > now || typeof record.source !== 'string' || !Object.hasOwn(evidenceLabels, record.source) ||
        typeof record.intent !== 'string' || record.intent.length > 240 ||
        (record.result === undefined ? i !== data.length - 1 : typeof record.result !== 'string' || record.result.length > 320) ||
        (record.relief !== undefined && (!Number.isFinite(record.relief) || record.relief <= 0 || record.relief > 200))) return false
    last = record.at
  }
  return true
}
