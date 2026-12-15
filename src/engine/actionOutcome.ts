import type { WorkOutcome } from './workResult'
import type { MaterialAction, MaterialKind, MaterialOutcome } from '../types/materials'
import type { BerryKind, Human, Position, WaterKind } from '../types/simulation'
import type { AgentPerception } from './brain/AgentBrain'
import { describeActionOutcome, withActionFeedback } from './brain/describeThought'
import { DECISION_SECONDS } from './constants'
import { logHuman } from './islandJournal'

export type Ingested = BerryKind | WaterKind | 'rawMeat' | 'cookedMeat' | 'prey'

type Walk = {
  kind: 'move'
  state: 'refused' | 'walking' | 'arrived' | 'blocked'
  direction: Position
  position: Position
  distance: number
  materialSite?: { id: string; kind: MaterialKind }
}

type Manipulation = {
  kind: 'manipulate'
  action: MaterialAction
  effect?: Omit<MaterialOutcome, 'message'>
}

type Contact = {
  kind: 'contact'
  action: 'interact' | 'eatMeat' | 'eatStored'
  targetId?: string
  state: 'refused' | 'performed'
  consumption?: {
    source: Ingested
    deltaHunger: number
    deltaThirst: number
    deltaEnergy: number
    deltaHealth: number
  }
}

/** One local result, independent of rumours and neural training. Older saves have none. */
export type ActionOutcome = ((Walk | Manipulation | Contact) & { at: number }) | WorkOutcome

/** Detach the small result for the next brain, including values that movement can still update. */
export function copyOutcome(result: ActionOutcome): ActionOutcome {
  switch (result.kind) {
    case 'work': return { ...result }
    case 'contact': return { ...result, ...(result.consumption && { consumption: { ...result.consumption } }) }
    case 'manipulate': return { ...result, action: { ...result.action }, ...(result.effect && { effect: { ...result.effect } }) }
    case 'move': return { ...result, position: { ...result.position }, direction: { ...result.direction },
      ...(result.materialSite && { materialSite: { ...result.materialSite } }) }
  }
}

/** A gesture can cost effort without advancing a project. Waiting and an untravelled leg also earn no progress. */
export function actionProgressed(outcome: Readonly<ActionOutcome>): boolean {
  switch (outcome.kind) {
    case 'work': return outcome.state === 'performed' && outcome.effect !== 'unsuccessful' && outcome.effect !== 'waiting'
    case 'manipulate': return outcome.effect?.success === true
    case 'move': return outcome.state === 'arrived' || outcome.distance > 0
    case 'contact': return outcome.state === 'performed'
  }
}

/** Replace the provisional report when a physical movement settles between decisions. */
export function refreshWorkFeedback(human: Human, previous: Readonly<WorkOutcome>): void {
  if (human.thought?.at !== previous.at || human.lastAction?.at !== previous.at) return
  const old = describeActionOutcome(previous)
  const feedback = describeActionOutcome(human.lastAction)
  const update = (text: string) => {
    const base = old && text.endsWith(old) ? text.slice(0, -old.length).trimEnd() : text
    return withActionFeedback(base, feedback)
  }
  human.thought.text = update(human.thought.text)
  const mind = human.illuminationMind
  if (mind?.thought) {
    const before = mind.thought
    mind.thought = update(before)
    if (mind.history?.at(-1) === before) mind.history[mind.history.length - 1] = mind.thought
  }
}

export function beginManipulation(human: Human, action: Readonly<MaterialAction>, at: number): Extract<ActionOutcome, Manipulation> {
  const { targetId } = action
  let command: MaterialAction
  if (action.gesture === 'rub' || action.gesture === 'join') command = { gesture: action.gesture, targetId, otherId: action.otherId }
  else if (action.gesture === 'detach' && action.material) command = { gesture: 'detach', targetId, material: action.material }
  else command = { gesture: action.gesture, targetId }
  const outcome: Extract<ActionOutcome, Manipulation> = { kind: 'manipulate', at, action: command }
  human.lastAction = outcome
  return outcome
}

export function recordWalk(human: Human, state: Walk['state'], distance = 0): void {
  const action = human.lastAction
  if (action?.kind !== 'move' || action.state === 'refused' ||
      (action.state === state && distance === 0)) return
  const stopped = state === 'blocked' && action.state !== 'blocked'
  action.position.x = human.x
  action.position.y = human.y
  action.state = state
  action.distance += distance
  if (!stopped) return
  logHuman(human, action.distance > 0 ? 'A avancé, puis son passage s’est bloqué.' : 'Son déplacement a été bloqué au départ.')
  if (human.thought?.at === action.at) {
    const feedback = describeActionOutcome(action)
    human.thought.text = withActionFeedback(human.thought.text, feedback)
    const mind = human.illuminationMind
    if (mind?.thought) {
      const before = mind.thought
      mind.thought = withActionFeedback(before, feedback)
      const history = mind.history
      if (history?.at(-1) === before) history[history.length - 1] = mind.thought
    }
  }
}

/** Reassess the failed direction nearby, while the observation is still recent. */
export function recentBlockedDirection(view: AgentPerception): Readonly<Position> | undefined {
  const outcome = view.lastAction
  if (outcome?.kind !== 'move' || outcome.state !== 'blocked' ||
      view.time - outcome.at > 2 * DECISION_SECONDS ||
      Math.hypot(view.x - outcome.position.x, view.y - outcome.position.y) > 0.25) return
  return outcome.direction
}

export function headsIntoBlock(blocked: Readonly<Position> | undefined, dx: number, dy: number): boolean {
  return blocked !== undefined && dx * blocked.x + dy * blocked.y > 0.999 * Math.hypot(dx, dy)
}
