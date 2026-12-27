import type { Human } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from './AgentBrain'
import type { ProjectMemoryHint, ProjectPair } from '../illumination/projectObservation'
import { pursuits, type Intention, type Pursuit } from '../illumination/mind'
import { recalledTerrain, terrainCell } from '../illumination/explorationMemory'
import { DECISION_SECONDS } from '../constants'
import { workTargetId, type WorkOutcome } from '../workResult'
import { describeActionOutcome } from './describeThought'
import { memoryWindows } from './neuralMemory'

type Verdict = ProjectMemoryHint['last']
interface Episode {
  at: number
  pursuit: Pursuit
  source: 'local' | 'smol'
  local?: Pursuit
  requestedAt?: number
  first?: Verdict
  result?: Verdict
  feedback?: string
  endedAt?: number
  reviewedAt?: number
  pending?: { at: number; kind: 'move' | 'paddle' }
  advanced?: true
}

export interface ProjectMemory {
  episodes: Episode[]
  lessons: ProjectMemoryHint[]
}

/** Fixed-size history plus one running estimate per kind of project. */
export const projectMemoryLimits = { episodes: 8, lessons: pursuits.length, feedback: 240 } as const
const horizon = 8 * DECISION_SECONDS
// These scores estimate progress on a voluntary goal, never a physical benefit or an untried alternative.
const target: Record<Verdict, number | undefined> = {
  completed: 1, progress: 0.35, setback: -0.75, interrupted: undefined, unconfirmed: undefined,
}

function close(memory: ProjectMemory, entry: Episode, now: number, result: Verdict): void {
  if (entry.result) return
  delete entry.pending
  delete entry.advanced
  entry.first ??= 'unconfirmed'
  entry.result = result
  entry.endedAt = now
  let lesson = memory.lessons.find(item => item.pursuit === entry.pursuit)
  if (!lesson) {
    lesson = { pursuit: entry.pursuit, attempts: 0, last: result, value: 0, reviewed: false }
    memory.lessons.push(lesson)
  }
  lesson.attempts = Math.min(Number.MAX_SAFE_INTEGER, lesson.attempts + 1)
  lesson.last = result
  lesson.reviewed = false
  const score = target[result]
  if (score !== undefined) lesson.value += 0.4 * (score - lesson.value)
}

function measure(memory: ProjectMemory, entry: Episode, now: number, outcome: Verdict, feedback?: string): void {
  entry.first ??= outcome
  if (feedback) entry.feedback = feedback.slice(0, projectMemoryLimits.feedback)
  if (outcome === 'progress') entry.advanced = true
  else close(memory, entry, now, outcome)
}

function work(memory: ProjectMemory, entry: Episode, outcome: WorkOutcome, now: number): void {
  const feedback = describeActionOutcome(outcome)
  if (outcome.state === 'pending') {
    if (outcome.effect === 'paddling') entry.pending = { at: now, kind: 'paddle' }
    else close(memory, entry, now, 'unconfirmed')
    return
  }
  if (outcome.state === 'refused') return measure(memory, entry, now, 'setback', feedback)
  const { effect } = outcome
  if ((outcome.action === 'buildHut' || effect === 'hullWood' || effect === 'hullFiber') &&
      !(outcome.massKg && outcome.massKg > 0)) return close(memory, entry, now, 'unconfirmed')
  if (effect === 'paddleInterrupted' || effect === 'waiting') return measure(memory, entry, now, 'interrupted', feedback)
  if (effect === 'unsuccessful') return measure(memory, entry, now, 'setback', feedback)
  const completed = entry.pursuit === 'hut' && effect === 'hutReady' ||
    entry.pursuit === 'workshop' && effect === 'equipped' ||
    entry.pursuit === 'canoe' && (effect === 'hullReady' || effect === 'landed')
  measure(memory, entry, now, completed ? 'completed' : 'progress', feedback)
}

/** A survey can earn credit for seeing terrain beyond the previous chart, not merely for walking. */
function discovery(view: AgentPerception): boolean {
  const terrain = view.illuminationMind?.terrain, nav = view.navigation
  if (!terrain || !nav) return false
  const prior = recalledTerrain(terrain), tiles = nav.ground ?? nav.cells
  return tiles.some((cell, i) => cell !== terrainCell.unseen && cell !== terrainCell.outside &&
    prior(nav.left + i % nav.size, nav.top + Math.floor(i / nav.size)) === terrainCell.unseen)
}

/** Resolve the same person's previous step before lastAction can be replaced. Health loss from
 * a bite, a passing storm, or work by someone else never serves as evidence about this choice. */
export function settleProject(human: Human, now: number, view?: AgentPerception): void {
  const memory = human.projectMemory, entry = memory?.episodes.at(-1)
  if (!memory || !entry || entry.result || now <= entry.at) return
  const pending = entry.pending, outcome = human.lastAction
  if (pending) {
    if (now <= pending.at) return
    delete entry.pending
    if (!outcome || outcome.at !== pending.at || now - pending.at > DECISION_SECONDS + 1e-8) {
      return close(memory, entry, now, 'unconfirmed')
    }
    if (pending.kind === 'move' && outcome.kind === 'move') {
      if (outcome.state === 'refused' || outcome.state === 'blocked') {
        return measure(memory, entry, now, 'setback', describeActionOutcome(outcome))
      }
      if (outcome.distance <= 0) return close(memory, entry, now, 'unconfirmed')
      entry.first ??= 'progress'
      if ((entry.pursuit === 'survey' || entry.pursuit === 'exploration') &&
          view?.id === human.id && view.time === now && discovery(view)) {
        measure(memory, entry, now, 'progress', 'Du terrain absent de ma carte est entré dans mon champ de vision.')
      } else if (!entry.advanced) entry.feedback = 'Le déplacement a progressé. L’objectif reste à vérifier.'
    } else if (pending.kind === 'paddle' && outcome.kind === 'work' && outcome.action === 'canoe' && outcome.state !== 'pending') {
      work(memory, entry, outcome, now)
    } else return close(memory, entry, now, 'unconfirmed')
  }
  if (now - entry.at >= horizon) close(memory, entry, now, entry.advanced ? 'progress' : 'unconfirmed')
}

/** Called after the engine has resolved the gesture. Only a genuine strategic choice
 * opens an episode. A series of steps under the same goal is still one attempt. */
export function recordProject(human: Human, view: AgentPerception, decision: AgentDecision, intention?: Intention): void {
  if (human.illuminatedAtAge === undefined || !view.illuminated || view.id !== human.id) return
  const now = view.time
  const goal = !intention?.survival && !intention?.interrupted ? intention?.pursuit : undefined
  const strategy = intention?.strategic
  let memory = human.projectMemory, entry = memory?.episodes.at(-1)
  if (memory && entry && !entry.result && (goal !== entry.pursuit || strategy && strategy.requestedAt !== entry.requestedAt)) {
    close(memory, entry, now, entry.advanced ? 'progress' : 'interrupted')
  }
  if (!goal || !intention) return
  if (!memory || !entry || entry.result) {
    if (!strategy && !intention.comparison?.some(choice => choice.pursuit === goal && choice.action === decision.type)) return
    if (entry && entry.at >= now) return
    memory = human.projectMemory ??= { episodes: [], lessons: [] }
    // A future strategy may carry diagnostics. Never persist the request or a nested history.
    entry = strategy ? { at: now, pursuit: goal, source: 'smol', local: strategy.local, requestedAt: strategy.requestedAt }
      : { at: now, pursuit: goal, source: 'local' }
    memory.episodes.push(entry)
    if (memory.episodes.length > projectMemoryLimits.episodes) memory.episodes.shift()
  }
  const receipt = human.lastAction
  if (receipt?.at === now) {
    if (decision.type === 'move' && receipt.kind === 'move') {
      entry.pending = { at: now, kind: 'move' }
      return
    }
    if (receipt.kind === 'work' && decision.type === receipt.action && workTargetId(decision) === receipt.targetId) {
      return work(memory, entry, receipt, now)
    }
    if (decision.type === 'manipulate' && receipt.kind === 'manipulate' &&
        receipt.action.targetId === decision.action.targetId && receipt.action.gesture === decision.action.gesture &&
        (!('otherId' in decision.action) || 'otherId' in receipt.action && decision.action.otherId === receipt.action.otherId)) {
      if (!receipt.effect?.success) return measure(memory, entry, now, 'setback', describeActionOutcome(receipt))
      const tested = goal === 'experiment' && (receipt.action.gesture === 'rub' || receipt.action.gesture === 'join')
      return measure(memory, entry, now, tested ? 'completed' : 'progress', 'Le geste a modifié la matière ou sa position.')
    }
  }
  if (decision.type === 'speak' && goal === 'conversation' && human.activity === 'acting' &&
      (human.language?.nextSpeechAt ?? 0) > now) {
    return measure(memory, entry, now, 'progress', 'J’ai pris la parole. La compréhension reste à vérifier.')
  }
  if (decision.type === 'court' && goal === 'courtship' && human.courtship?.at === now && human.courtship.targetId === decision.targetId) {
    return measure(memory, entry, now, 'progress', 'J’ai proposé un rapprochement.')
  }
  if (decision.type === 'idle' && goal === 'shelter' && intention.project?.phase === 'ready') {
    if (intention.project.kind === 'cave' && view.illuminationProject?.currentCave) {
      return measure(memory, entry, now, 'completed', 'Je suis entré dans une grotte.')
    }
    if (intention.project.kind === 'roof' && view.illuminationProject?.measuredCover !== undefined) {
      return measure(memory, entry, now, view.illuminationProject.measuredCover > 0 ? 'progress' : 'setback',
        'J’ai pu mesurer la protection de la couverture.')
    }
  }
  close(memory, entry, now, 'unconfirmed')
}

/** Review one still-relevant result. A repeated nap cannot amplify the same event,
 * and a newer attempt supersedes an older observation of the same pursuit. */
export function reviewProject(human: Human, since: number, now: number): boolean {
  const memory = human.projectMemory
  if (!memory) return false
  const seen = new Set<Pursuit>()
  for (let i = memory.episodes.length - 1; i >= 0; i--) {
    const entry = memory.episodes[i]
    if (seen.has(entry.pursuit)) continue
    seen.add(entry.pursuit)
    if (!entry.result || entry.endedAt === undefined || entry.endedAt > since ||
        now - entry.endedAt > memoryWindows(true).medium || entry.reviewedAt !== undefined) continue
    const score = target[entry.result]
    const lesson = memory.lessons.find(item => item.pursuit === entry.pursuit)
    if (score === undefined || !lesson || lesson.reviewed) continue
    lesson.value += 0.2 * (score - lesson.value)
    lesson.reviewed = true
    entry.reviewedAt = now
    return true
  }
  return false
}

/** Only detached summaries of the offered goals leave this person. */
export function projectHints(human: Human, options: ProjectPair): ProjectMemoryHint[] {
  return options.flatMap(({ pursuit }) => {
    const hint = human.projectMemory?.lessons.find(item => item.pursuit === pursuit)
    if (!hint) return []
    const { attempts, value, last, reviewed } = hint
    return [{ pursuit, attempts, value, last, reviewed }]
  })
}

const fields = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)
const numberIn = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
const pursuit = (key: unknown): key is Pursuit => pursuits.some(name => name === key)
const verdict = (name: unknown): name is Verdict => typeof name === 'string' && Object.hasOwn(target, name)

export function validProjectMemory(value: unknown, now: number): boolean {
  if (!fields(value) || !Array.isArray(value.episodes) || !value.episodes.length || value.episodes.length > projectMemoryLimits.episodes ||
      !Array.isArray(value.lessons) || value.lessons.length > projectMemoryLimits.lessons) return false
  const lessons = new Map<Pursuit, Record<string, unknown>>()
  for (const lesson of value.lessons as unknown[]) {
    if (!fields(lesson) || !pursuit(lesson.pursuit) || lessons.has(lesson.pursuit) ||
        !verdict(lesson.last) || !numberIn(lesson.value, -1, 1) || !numberIn(lesson.attempts, 1, Number.MAX_SAFE_INTEGER) ||
        !Number.isInteger(lesson.attempts) || typeof lesson.reviewed !== 'boolean' ||
        (lesson.reviewed && target[lesson.last] === undefined)) return false
    lessons.set(lesson.pursuit, lesson)
  }
  let previous = -1, end = -1
  const latest = new Map<Pursuit, Record<string, unknown>>()
  for (const [i, entry] of (value.episodes as unknown[]).entries()) {
    if (!fields(entry) || !pursuit(entry.pursuit) || !numberIn(entry.at, end, now) || entry.at <= previous || entry.at < 0 ||
        (entry.source === 'smol' ? !pursuit(entry.local) || !numberIn(entry.requestedAt, 0, entry.at)
          : entry.source !== 'local' || entry.local !== undefined || entry.requestedAt !== undefined) ||
        (entry.feedback !== undefined && (typeof entry.feedback !== 'string' || entry.feedback.length > projectMemoryLimits.feedback)) ||
        (entry.first !== undefined && !verdict(entry.first))) return false
    previous = entry.at
    if (entry.result === undefined) {
      const pending = entry.pending
      if (i !== value.episodes.length - 1 || entry.endedAt !== undefined || entry.reviewedAt !== undefined ||
          (entry.first !== undefined && entry.first !== 'progress') || (entry.advanced !== undefined && entry.advanced !== true) ||
          (pending === undefined ? !entry.advanced : !fields(pending) || !numberIn(pending.at, entry.at, now) ||
            (pending.kind !== 'move' && pending.kind !== 'paddle'))) return false
      continue
    }
    if (!verdict(entry.result) || entry.first === undefined || !numberIn(entry.endedAt, entry.at, now) ||
        entry.pending !== undefined || entry.advanced !== undefined || (entry.reviewedAt !== undefined &&
        (target[entry.result] === undefined || !numberIn(entry.reviewedAt, entry.endedAt + 3 - 1e-8, now)))) return false
    end = entry.endedAt
    latest.set(entry.pursuit, entry)
  }
  for (const [goal, entry] of latest) {
    const lesson = lessons.get(goal)
    if (!lesson || lesson.last !== entry.result || lesson.reviewed !== (entry.reviewedAt !== undefined)) return false
  }
  return true
}
