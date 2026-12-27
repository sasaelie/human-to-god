import type { AgentPerception } from './AgentBrain'
import type { BodySignals } from './bodySignals'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY } from '../constants'
import { restHorizon, thermalInterval } from '../exposure'
import { awakeEnergyRate, humanMetabolicRates } from '../humanMetabolism'

interface Stop {
  /** Time already needed to walk, gather or assemble a remedy. */
  after: number
  seconds: number
  equilibrium: number
  sleepRate?: number
  smokeRate?: number
}

interface Relief {
  after: number
  nutrition?: number
  hydration?: number
  energy?: number
}

/** One shared clock. A stop displaces walking time, a serving takes effect only at
 * acquisition. Missing or uncertain benefits are never credited as physical reserves. */
export function outlook(view: AgentPerception, body: BodySignals, plan: { stop?: Stop; relief?: Relief } = {},
  horizon = restHorizon) {
  let load = view.thermalLoad ?? 0
  let { energy, hydration, nutrition } = body.signs
  let loss = 0, elapsed = 0
  const stop = plan.stop
  const travel = view.restHere?.travelEquilibrium ?? load
  function until(time: number, resting?: Stop) {
    const duration = Math.min(horizon, time) - elapsed
    if (duration <= 0) return
    const thermal = thermalInterval(load, resting?.equilibrium ?? travel, duration)
    const sleep = resting?.sleepRate !== undefined
    const activity = sleep ? 'sleeping' : resting ? 'idle' : 'acting'
    const { hungerRate, thirstRate } = humanMetabolicRates(activity, thermal.heat, thermal.cold)
    loss += thermal.healthLoss + duration * (resting?.smokeRate ?? 0) +
      Math.max(0, duration - hydration / thirstRate) * HYDRATION.dehydrationDamagePerSecond +
      Math.max(0, duration - nutrition / hungerRate) * PHYSIOLOGY.starvationDamagePerSecond
    nutrition = Math.max(0, nutrition - hungerRate * duration)
    hydration = Math.max(0, hydration - thirstRate * duration)
    const energyRate = energyChange(resting, thermal.heat + thermal.cold)
    energy = Math.min(100, Math.max(0, energy + energyRate * duration))
    load = thermal.end
    elapsed += duration
  }
  if (stop) {
    until(stop.after)
    until(stop.after + stop.seconds, stop)
  }
  const serving = plan.relief
  if (serving && serving.after <= horizon && serving.after >= elapsed) {
    until(serving.after)
    if (loss < body.signs.health) {
      hydration = Math.min(100, hydration + (serving.hydration ?? 0))
      nutrition = Math.min(100, nutrition + (serving.nutrition ?? 0))
      energy = Math.min(100, energy + (serving.energy ?? 0))
    }
  }
  until(horizon)
  return { loss, load, hydration, nutrition, energy }
}

function energyChange(stop: Stop | undefined, strain: number): number {
  return stop?.sleepRate ?? -awakeEnergyRate(stop ? 'idle' : 'acting', strain)
}

/** A trip to shelter can add the same distance again on the way out. Leave time
 * to reach the next drink even when the path on the far side is still unknown. */
export function availablePause(body: BodySignals, approach: number, onward: number, need: 'water' | 'food') {
  const deadline = need === 'water' ? body.waterTime : body.foodTime
  return Math.max(0, Math.min(restHorizon - approach, deadline - 2 * approach - onward - DECISION_SECONDS))
}
