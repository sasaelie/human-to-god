import { sleepThresholds } from '../constants'
import type { Human } from '../../types/simulation'
import type { SleepMemory } from '../../types/neural'
import type { AgentBrain } from './AgentBrain'
import { logHuman } from '../islandJournal'
import { rehearse } from './dynaPlanning'
import { reviewProject } from './projectMemory'
import { sameRefuge } from './refugeMemory'
import { cloneNeuralMemory, eligibleEpisode, isNeuralKind, longTermEstimate, validWeightsOf } from './neuralMemory'

export { sleepThresholds }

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
  const previous = person.consolidation
  const session = previous?.session
  if (person.health <= 0 || person.activity !== 'sleeping' || person.restStartEnergy === undefined) {
    if (previous?.nap?.active) {
      const nap = previous.nap
      nap.active = false
      if (person.health < nap.health) nap.interrupted = 'injury'
      if (nap.gained > 0 && !nap.episodes && !nap.routes && !nap.projects && nap.interrupted === 'injury') {
        logHuman(person, 'A repris de l’énergie en dormant. Les blessures ont interrompu la révision des souvenirs.')
      }
    }
    if (previous) delete previous.session
    return
  }
  const state = person.consolidation ??= { episodes: 0, routes: 0 }
  const nap = state.nap?.active ? state.nap : (state.nap = {
    since: session?.since ?? from, until: from, active: true, energyAtStart: person.restStartEnergy,
    gained: 0, longest: 0, episodes: 0, routes: 0, projects: 0,
    health: session?.health ?? person.restStartHealth ?? person.health,
  })
  const interrupted = person.health < nap.health ? 'injury' : (session?.checkedAt ?? nap.until) !== from ? 'gap' : undefined
  nap.until = now
  nap.gained = Math.max(0, person.energy - nap.energyAtStart)
  nap.health = person.health
  if (interrupted) {
    nap.interrupted = interrupted
    delete state.session
    return
  }
  const current = state.session ??= { since: from, checkedAt: from, health: person.health, rounds: 0 }
  current.health = person.health
  current.checkedAt = now
  nap.longest = Math.max(nap.longest, now - current.since)
  if (current.rounds >= sleepThresholds.length || now - current.since + 1e-8 < sleepThresholds[current.rounds]) return
  current.rounds++
  if (current.rounds === 1) {
    if (reviewProject(person, current.since, now)) nap.projects++
    if (nap.gained > 0 && person.refuges) {
      const place = person.refuges.find(p => !p.issue && sameRefuge(p, person) && p.at >= nap.since)
      if (place) place.restedAt = now
    }
  }
  const updated = review(person, state, current.since, now, brain)
  if (updated) nap.episodes++
  const model = plan ? person.planning : undefined
  const last = model?.rows.at(-1)
  // Repeated naps cannot keep amplifying the same trip without another physical attempt.
  const trip = model && last && last.at < current.since && last.at > (state.lastRouteAt ?? -1) &&
    model.rows.some(row => row.seconds > 0 && row.at > (state.lastRouteAt ?? -1))
  if (trip) {
    const count = model.rehearsals
    rehearse(model, now, last)
    nap.routes += model.rehearsals - count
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
  const nap = data.nap
  if (nap !== undefined && (!object(nap) || !range(nap.since, 0, now) || !range(nap.until, nap.since, now) ||
      typeof nap.active !== 'boolean' || !range(nap.energyAtStart, 0, 100) || !range(nap.health, 0, 100) ||
      !range(nap.gained, 0, 100 - nap.energyAtStart + 1e-8) || !range(nap.longest, 0, nap.until - nap.since + 1e-8) ||
      !count(nap.episodes) || nap.episodes > data.episodes || !count(nap.routes) || nap.routes > data.routes ||
      !count(nap.projects) || (nap.interrupted !== undefined && nap.interrupted !== 'injury' && nap.interrupted !== 'gap'))) return false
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
