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
export type ActionOutcome = (Walk | Manipulation | Contact) & { at: number }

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
