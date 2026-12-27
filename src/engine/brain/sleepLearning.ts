import type { Human } from '../../types/simulation'
import type { SleepMemory } from '../../types/neural'
import type { AgentBrain } from './AgentBrain'
import { logHuman } from '../islandJournal'
import { rehearse } from './dynaPlanning'
import { reviewProject } from './projectMemory'
import { cloneNeuralMemory, eligibleEpisode, isNeuralKind, longTermEstimate, validWeightsOf } from './neuralMemory'

export const sleepThresholds = [3, 7, 11] as const

function review(person: Human, state: SleepMemory, since: number, now: number, brain: AgentBrain): boolean {
  const memory = person.neuralMemory
  if (!memory || !brain.reactivate) return false
  const index = eligibleEpisode(memory, since, now)
  if (index < 0) return false
  const sample = memory.retained[index]
  const before = longTermEstimate(memory, sample)
  const copy = cloneNeuralMemory(memory)
  brain.reactivate(copy, index)
  if (!validWeightsOf(copy, memory)) return false
  const after = longTermEstimate(copy, sample)
  if (Math.abs(sample.reward - after) >= Math.abs(sample.reward - before)) return false
  memory.inputWeights = copy.inputWeights.slice()
  memory.outputWeights = copy.outputWeights.slice()
  sample.reviewedAt = now
  state.last = { at: now, experiencedAt: sample.context.time, kind: sample.kind, before, after }
  state.episodes = Math.min(Number.MAX_SAFE_INTEGER, state.episodes + 1)
  return true
}

/** One fully settled tick. No wall clock, anticipation of future rest, or saved time debt. */
export function settleSleep(person: Human, from: number, now: number, brain: AgentBrain, plan: boolean): void {
  if (now <= from) return
  const session = person.consolidation?.session
  if (person.health <= 0 || person.activity !== 'sleeping' || person.restStartEnergy === undefined ||
      session && (person.health < session.health || session.checkedAt !== from)) {
    if (session && person.consolidation) delete person.consolidation.session
    return
  }
  const state = person.consolidation ??= { episodes: 0, routes: 0 }
  const current = state.session ??= { since: from, checkedAt: from, health: person.health, rounds: 0 }
  current.health = person.health
  current.checkedAt = now
  if (current.rounds >= sleepThresholds.length || now - current.since + 1e-8 < sleepThresholds[current.rounds]) return
  current.rounds++
  if (current.rounds === 1) reviewProject(person, current.since, now)
  const updated = review(person, state, current.since, now, brain)
  const model = plan ? person.planning : undefined
  const last = model?.rows.at(-1)
  // Repeated naps cannot keep amplifying the same trip without another physical attempt.
  const trip = model && last && last.at < current.since && last.at > (state.lastRouteAt ?? -1) &&
    model.rows.some(row => row.seconds > 0 && row.at > (state.lastRouteAt ?? -1))
  if (trip) {
    const count = model.rehearsals
    rehearse(model, now, last)
    state.routes = Math.min(Number.MAX_SAFE_INTEGER, state.routes + (model.rehearsals - count))
    state.lastRouteAt = last.at
  }
  if (current.rounds === 1 && (updated || trip)) {
    logHuman(person, updated ? 'Pendant son sommeil, a réexaminé une expérience vécue plus tôt.' : 'A réévalué un trajet pendant son sommeil.')
  }
}

const object = (data: unknown): data is Record<string, unknown> => !!data && typeof data === 'object' && !Array.isArray(data)
const range = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
const count = (n: unknown): n is number => range(n, 0, Number.MAX_SAFE_INTEGER) && Number.isSafeInteger(n)

export function validSleepMemory(data: unknown, now: number): boolean {
  if (!object(data) || !count(data.routes) || !count(data.episodes)) return false
  const session = data.session, last = data.last
  if (session !== undefined) {
    if (!object(session) || !range(session.since, 0, now) || !range(session.checkedAt, session.since, now) ||
        !range(session.health, 0, 100) || !count(session.rounds)) return false
    const elapsed = session.checkedAt - session.since
    if (session.rounds !== sleepThresholds.filter(t => t <= elapsed + 1e-8).length) return false
  }
  if (data.routes === 0 ? data.lastRouteAt !== undefined : !range(data.lastRouteAt, 0, now)) return false
  if (!data.episodes) return last === undefined
  return object(last) && isNeuralKind(last.kind) && last.kind !== 'rest' && range(last.at, 0, now) &&
    range(last.experiencedAt, 0, last.at - sleepThresholds[0] + 1e-8) && range(last.before, -1, 1) &&
    range(last.after, -1, 1) && last.before !== last.after
}
