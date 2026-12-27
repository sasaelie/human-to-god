import type { Human } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { projectHints } from '../brain/projectMemory'
import { canAdjustRoute } from '../brain/routeLearning'
import type { Intention, Pursuit } from './mind'
import { projectCase, type ProjectCase, type ProjectPair, type ProjectQuestion } from './projectObservation'

export type ProjectScores = readonly [number | null, number | null]
export type StrategyResult = {
  at: number
  status: 'applied' | 'declined' | 'expired' | 'abstain' | 'observed'
  proposed?: Pursuit
  local: Pursuit
}
export interface StrategyPort {
  mode: 'observe' | 'control'
  request(row: ProjectCase, answer: (scores: ProjectScores) => Pursuit | undefined): boolean
  resolve(result: StrategyResult): void
}
export interface ProjectPreference {
  goal: Pursuit
  alternative: Pursuit
  requestedAt: number
}

const lifetime = 8
const interval = 10

/** Scores describe each goal separately, not tokens for the first or second slot.
 * Both a missing judgement and a near tie defer to the local decision. */
export function preferredProject(question: ProjectQuestion, scores: ProjectScores): Pursuit | undefined {
  if (!Array.isArray(scores) || scores.length !== 2 ||
      scores.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) return
  const utility = (index: 0 | 1) => {
    const lesson = question.memories?.find(entry => entry.pursuit === question.options[index].pursuit)
    // An unknown goal gets a neutral prior, not an imaginary failed attempt.
    const influence = lesson?.value ?? 0
    return 0.75 * scores[index]! + 0.25 * (1 + influence) / 2
  }
  const difference = utility(0) - utility(1)
  if (Math.abs(difference) < 0.02) return
  return question.options[difference > 0 ? 0 : 1].pursuit
}

interface Pending {
  row: ProjectCase
  proposed?: Pursuit
}

/** Session-scoped mailbox. No promises, timers, model weights or model authority in a save. */
export class ProjectControl {
  private pending?: Pending
  private nextAt = 0
  private stopped = false

  constructor(readonly id: string, private readonly port: StrategyPort) {}

  stop() {
    this.stopped = true
    this.pending = undefined
  }

  private finish(status: StrategyResult['status'], local?: Pursuit) {
    const pending = this.pending
    this.pending = undefined
    if (!pending) return
    const { row, proposed } = pending
    try { this.port.resolve({ at: row.at, status, proposed, local: local ?? row.selected }) }
    catch { this.stop() }
  }

  invalidate() { this.finish('expired') }

  private canAct(view: AgentPerception) {
    return view.id === this.id && view.illuminated && !this.stopped && view.health >= 55 &&
      !view.isSleeping && canAdjustRoute(view) && view.hunger < 70 && (view.thirst ?? 0) < 70
  }

  preference(view: AgentPerception): ProjectPreference | undefined {
    const current = this.pending
    if (!current) return
    const { row, proposed } = current
    if (view.time - row.at > lifetime) { this.invalidate(); return }
    if (!this.canAct(view) || Math.round(view.health) < row.question.health) { this.finish('declined'); return }
    if (!proposed || this.port.mode !== 'control') return
    const [a, b] = row.question.options
    return { goal: proposed, alternative: a.pursuit === proposed ? b.pursuit : a.pursuit, requestedAt: row.at }
  }

  /** A snapshot can open a question. Only an actual decision carrying the chosen goal can settle it. */
  offer(person: Human, view: AgentPerception, decision: AgentDecision, plan?: Intention) {
    const pair = plan?.opportunities
    if (!this.canAct(view) || !pair || !plan.pursuit || plan.survival || plan.interrupted ||
        !pair.some(item => item.pursuit === plan.pursuit && item.action === decision.type)) {
      this.finish('declined')
      return
    }
    const current = this.pending
    if (current) {
      if (current.proposed) {
        const applied = plan.strategic?.requestedAt === current.row.at && plan.pursuit === current.proposed
        this.finish(applied ? 'applied' : 'declined', plan.strategic?.local ?? plan.pursuit)
      } else if (!sameGoals(pair, current.row.question.options)) this.finish('declined')
      return
    }
    if (view.time < this.nextAt) return
    const row = projectCase(view, pair)
    const lessons = projectHints(person, pair)
    if (lessons.length) row.question.memories = lessons.map(item => ({ ...item }))
    const ticket: Pending = { row }
    this.pending = ticket
    this.nextAt = view.time + interval
    try {
      // The recipient cannot change eligibility, a memory or an option in the private ticket.
      const copy: ProjectCase = { ...row, question: { ...row.question,
        options: [{ ...row.question.options[0] }, { ...row.question.options[1] }],
        ...(lessons.length && { memories: lessons.map(item => ({ ...item })) }) } }
      const accepted = this.port.request(copy, scores => {
        if (this.stopped || ticket !== this.pending || ticket.proposed) return
        ticket.proposed = preferredProject(row.question, scores)
        if (!ticket.proposed) this.finish('abstain')
        else if (this.port.mode === 'observe') this.finish('observed')
        return ticket.proposed
      })
      if (!accepted && this.pending === ticket) {
        this.pending = undefined
        this.nextAt = view.time + 1
      }
    } catch { this.stop() }
  }
}

function sameGoals(pair: ProjectPair, other: ProjectPair): boolean {
  return other.every(offer => pair.some(entry => offer.pursuit === entry.pursuit))
}
