import type { Human, World } from '../../types/simulation'
import { climateOf, type Climate } from '../climate'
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

/** During the brief observation, isolate the garment's physical contribution using the same heat
 * balance as the body. The agent observes its own relief and never sees this attribution control. */
export function trackWornExposure(world: World, human: Human, exposure: BodyExposure, weather: Climate['weather'], seconds: number): void {
  const trial = human.wornTrial
  if (!trial) return
  const { ambientExchange, retention } = exposure
  trial.ambientExchange ??= ambientExchange
  if (human.hide !== trial.hide || world.elapsedSeconds + seconds - trial.at > 6 ||
      Math.hypot(human.x - trial.x, human.y - trial.y) > 0.25 || weather !== trial.weather ||
      Math.abs(ambientExchange - trial.ambientExchange) > 3) {
    delete human.wornTrial
    return
  }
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
