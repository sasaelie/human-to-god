import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY } from '../constants'
import { humanMetabolicRates } from '../humanMetabolism'
import type { AgentPerception } from './AgentBrain'

/** Expected injury incurred while travelling for one need and leaving the other unresolved. */
export function provisionDelay(view: AgentPerception, need: 'water' | 'food', walking: number): number {
  if (walking <= 0) return 0
  const load = (view.thermalLoad ?? 0) / 100
  const { thirstRate, hungerRate } = humanMetabolicRates('acting', Math.max(0, load), Math.max(0, -load))
  const thirst = view.thirst ?? 0
  const duration = walking + DECISION_SECONDS
  const thirsty = Math.max(0, duration - (100 - thirst) / thirstRate)
  const hungry = Math.max(0, duration - (100 - view.hunger) / hungerRate)
  const dehydration = thirsty * HYDRATION.dehydrationDamagePerSecond
  const starvation = hungry * PHYSIOLOGY.starvationDamagePerSecond
  if (dehydration + starvation >= view.health) return Infinity
  const current = need === 'water' ? thirst : view.hunger
  const competingInjuryTime = need === 'water' ? hungry : thirsty
  // A noncritical excursion cannot extend a damaging deprivation past another decision.
  if (current < PHYSIOLOGY.criticalNeed && competingInjuryTime > DECISION_SECONDS) return Infinity
  return need === 'water' ? starvation : dehydration
}
