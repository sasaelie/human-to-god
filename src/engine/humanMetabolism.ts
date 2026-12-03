import type { Human } from '../types/simulation'
import { HYDRATION, PHYSIOLOGY } from './constants'

/** Points per simulation second. Travellers estimate these same costs with their currently felt loads. */
export function humanMetabolicRates(activity: Human['activity'], heat: number, cold: number) {
  const sleeping = activity === 'sleeping', active = activity === 'acting'
  const waterUse = sleeping ? 0.8 : active ? 1.2 : 1
  const foodUse = sleeping ? 5 / 6 : active ? 4 / 3 : 1
  return {
    thirstRate: HYDRATION.thirstPerSecond * waterUse * (1 + 2 * heat),
    hungerRate: PHYSIOLOGY.hungerPerSecond * foodUse * (1 + 1.4 * cold),
  }
}
