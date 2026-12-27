import { DECISION_SECONDS, PHYSIOLOGY } from '../constants'
import { bodySignals, injuryForecast, walkingDuration } from './bodySignals'
import type { AgentPerception } from './AgentBrain'

/** Expected injury incurred while travelling for one need and leaving the other unresolved. */
export function provisionDelay(view: AgentPerception, need: 'water' | 'food', walking: number): number {
  if (walking <= 0) return 0
  const state = bodySignals(view)
  const thirst = view.thirst ?? 0
  const duration = walkingDuration(state, walking) + DECISION_SECONDS
  const injury = injuryForecast(state, duration)
  if (injury.total >= view.health) return Infinity
  const current = need === 'water' ? thirst : view.hunger
  const competingInjuryTime = duration - (need === 'water' ? state.foodTime : state.waterTime)
  // A noncritical excursion cannot extend a damaging deprivation past another decision.
  if (current < PHYSIOLOGY.criticalNeed && competingInjuryTime > DECISION_SECONDS) return Infinity
  return injury.exposure + (need === 'water' ? injury.starvation : injury.dehydration)
}
