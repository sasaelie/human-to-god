import type { AgentPerception } from './AgentBrain'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY, sleepThresholds } from '../constants'
import { humanMetabolicRates, awakeEnergyRate } from '../humanMetabolism'
import { criticalReserve, reducedEffort, sleepThreshold, thermalInjuryRate, vitalSigns, THERMAL_STRAIN_DAMAGE } from '../vitals'

type Body = Pick<AgentPerception, 'health' | 'energy' | 'hunger' | 'thirst' | 'thermalLoad' | 'isSleeping' | 'sleepDebt' | 'smokeLoad'>

/** A forecast from felt conditions, not a query about the destination or the world.
 * Routes are re-evaluated at the next perception. Times are in simulation seconds. */
export function bodySignals(view: Body) {
  const signs = vitalSigns(view)
  const load = (view.thermalLoad ?? 0) / 100
  const { hungerRate, thirstRate } = humanMetabolicRates('acting', Math.max(0, load), Math.max(0, -load))
  const energyRate = awakeEnergyRate('acting', Math.abs(load))
  const thermalLoss = thermalInjuryRate(view.thermalLoad ?? 0)
  const foodTime = signs.nutrition / hungerRate
  const waterTime = signs.hydration / thirstRate
  const energyTime = signs.energy / energyRate
  const exhausted = signs.energy <= criticalReserve
  const sleepPressure = (view.sleepDebt ?? 0) >= (view.isSleeping ? sleepThreshold.resume : sleepThreshold.start)
  const injured = signs.health < reducedEffort.health
  const deprived = Math.min(signs.hydration, signs.nutrition) <= criticalReserve
  const alarm = injured || thermalLoss > 0 || exhausted || sleepPressure || deprived || (view.smokeLoad ?? 0) >= 0.16
  return { signs, hungerRate, thirstRate, energyRate, thermalLoss, foodTime, waterTime, energyTime,
    exhausted, sleepPressure, injured, deprived, alarm }
}

export type BodySignals = ReturnType<typeof bodySignals>

/** Time for a detour that can actually remedy the exposure. Reserve a way back
 * to food and water, and re-evaluate from the next observation after every step. */
export function workWindow(state: BodySignals, returnFood: number, returnWater: number): number {
  const untilInjury = state.thermalLoss > 0 ? state.signs.health / state.thermalLoss : Infinity
  return Math.max(0, Math.min(state.foodTime - returnFood, state.waterTime - returnWater,
    state.energyTime, untilInjury) - DECISION_SECONDS)
}

/** Independent damage sources add up, including when a reserve runs out during a journey. */
export function injuryForecast(state: BodySignals, duration: number) {
  const starvation = Math.max(0, duration - state.foodTime) * PHYSIOLOGY.starvationDamagePerSecond
  const dehydration = Math.max(0, duration - state.waterTime) * HYDRATION.dehydrationDamagePerSecond
  const exposure = duration * state.thermalLoss
  return { starvation, dehydration, exposure, total: starvation + dehydration + exposure }
}

/** Walking speed decreases below the fatigue threshold. Convert the path's ETA at present
 * speed into elapsed time using the same linear decline and minimum effort as the body. */
export function walkingDuration(state: BodySignals, seconds: number): number {
  const energy = state.signs.energy
  const threshold = PHYSIOLOGY.fatigueThreshold
  const rested = Math.max(0, (energy - threshold) / state.energyRate)
  if (seconds <= rested || energy <= 0) return seconds
  const slope = (1 - PHYSIOLOGY.minimumExertion) * state.energyRate / threshold
  const slowing = Math.min(energy, threshold) / state.energyRate
  const start = PHYSIOLOGY.minimumExertion + slope * slowing
  const remaining = (seconds - rested) * start
  const distanceUntilEmpty = slowing * (start + PHYSIOLOGY.minimumExertion) / 2
  if (remaining > distanceUntilEmpty) return rested + slowing + (remaining - distanceUntilEmpty) / PHYSIOLOGY.minimumExertion
  return rested + 2 * remaining / (start + Math.sqrt(Math.max(0, start * start - 2 * slope * remaining)))
}

/** Gain from addressing this shortage within a short horizon. A critical deficiency
 * can outweigh a slightly stronger learned preference, never turn known harm into food. */
export function needPressure(state: BodySignals, water: boolean): number {
  const duration = 8 * DECISION_SECONDS
  const remaining = water ? state.waterTime : state.foodTime
  const rate = water ? HYDRATION.dehydrationDamagePerSecond : PHYSIOLOGY.starvationDamagePerSecond
  const danger = Math.max(0, duration - remaining) * rate
  return 1 + danger / Math.max(1, state.signs.health * 0.05)
}

/** A physiological limit on optional projects, curiosity and external advice.
 * Does not prescribe a remedy, identify an object or suppress an escape. */
export function needsProtection(view: AgentPerception): boolean {
  return view.onBurningGround === true || (view.senses?.air?.pressure ?? 0) >= 0.16 ||
    (view.smokeLoad ?? 0) >= 0.16 || Math.abs(view.thermalLoad ?? 0) >= THERMAL_STRAIN_DAMAGE
}

/** Sleep need persists until recovery. Hunger, danger and a genuine remedy within reach
 * still get a decision on every step, including while asleep. */
export function restBeforeWork(view: AgentPerception, state: BodySignals): boolean {
  const recovering = view.isSleeping && view.energy < PHYSIOLOGY.fatigueThreshold
  const pressure = state.exhausted || state.sleepPressure || recovering || finishShortRest(view, state)
  return !!pressure && !needsProtection(view) && Math.min(state.foodTime, state.waterTime) > DECISION_SECONDS * 2
}

/** Once a useful nap has begun, allow the first uninterrupted interval to
 * finish. No improvement is presumed during injury or an urgent shortage. */
export function finishShortRest(view: AgentPerception, state: BodySignals): boolean {
  const elapsed = view.uninterruptedSleep
  if (!view.isSleeping || elapsed === undefined || elapsed <= 0 || elapsed >= sleepThresholds[0] - 1e-8 ||
      needsProtection(view) || state.deprived || state.signs.energy >= 95) return false
  const evidence = view.restKnowledge.value * view.restKnowledge.confidence
  return (view.illuminated || evidence > 0) && Math.min(state.foodTime, state.waterTime) >
    sleepThresholds[0] - elapsed + 2 * DECISION_SECONDS
}

/** When the weather is already injuring the body, do not budget a long sleep for
 * a hypothetical task. A nearby, usable resource can justify a short recovery. */
export function canRestForEffort(view: AgentPerception, state: BodySignals, effort?: number): boolean {
  if (view.onBurningGround || (view.senses?.air?.pressure ?? 0) >= 0.16) return false
  if (!view.restHere || view.restHere.relievesStrain) return true
  if (effort === undefined || effort > 100) return false
  const seconds = Math.max(DECISION_SECONDS, (effort - view.energy) / Math.max(0.001, view.restHere.sleepRate))
  const load = (view.thermalLoad ?? 0) / 100
  const rates = humanMetabolicRates('sleeping', Math.max(0, load), Math.max(0, -load))
  const resting = { ...state, thermalLoss: view.restHere.damageRate,
    foodTime: state.signs.nutrition / rates.hungerRate, waterTime: state.signs.hydration / rates.thirstRate }
  return injuryForecast(resting, seconds + DECISION_SECONDS).total < view.health
}
