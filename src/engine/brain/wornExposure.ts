import type { Human, World } from '../../types/simulation'
import { climateOf } from '../climate'
import { thermalTarget, type BodyExposure } from '../exposure'

const perceptibleRelief = 0.65

/** Only a successful action starts an observation. A saved or inherited garment alone is no experience. */
export function beginWornExposure(world: World, human: Human): void {
  delete human.wornTrial
  const load = human.thermalLoad ?? 0
  if (!human.hide || load >= -perceptibleRelief) return
  human.wornTrial = { x: human.x, y: human.y, at: world.elapsedSeconds, hide: human.hide,
    initialLoad: load, uncoveredLoad: load, weather: climateOf(world).weather }
}

/** Follow the same places and weather without the garment to attribute any actual relief.
 * The agent observes its own relief and never sees this attribution control. */
export function trackWornExposure(world: World, human: Human, exposure: BodyExposure, seconds: number): void {
  const trial = human.wornTrial
  if (!trial) return
  const { ambientExchange, retention } = exposure
  if (human.hide !== trial.hide || world.elapsedSeconds + seconds - trial.at > 6) {
    delete human.wornTrial
    return
  }
  trial.ambientExchange = ambientExchange
  const target = thermalTarget(ambientExchange)
  trial.uncoveredLoad = target + (trial.uncoveredLoad - target) * retention
}

export function measuredWornRelief(human: Human): number {
  const trial = human.wornTrial
  if (!trial || trial.ambientExchange === undefined || human.hide !== trial.hide) return 0
  const load = Math.min(0, human.thermalLoad ?? 0)
  const relief = Math.min(load - trial.initialLoad, load - Math.min(0, trial.uncoveredLoad))
  return relief >= perceptibleRelief ? relief : 0
}
