import type { Human } from '../types/simulation'
import { HYDRATION, PHYSIOLOGY } from './constants'
import { capacityFactors } from './vitals'

/** Positive cost per second awake. Thermal strain is a fraction, independent of its sign. */
export function awakeEnergyRate(activity: 'acting' | 'idle' | undefined, thermalStrain: number): number {
  const effort = activity === 'acting' ? PHYSIOLOGY.actionEnergyPerSecond : PHYSIOLOGY.awakeEnergyPerSecond
  return effort * (1 + 0.5 * thermalStrain)
}

/** Energy restoration is distinct from healing. Even a depleted body can rest,
 * but an irritated airway, injury or severe shortage can reduce the benefit. */
export function sleepEnergyRate(body: Pick<Human, 'health' | 'hunger' | 'thirst' | 'smokeLoad'>, restEfficiency: number): number {
  return PHYSIOLOGY.sleepEnergyPerSecond * restEfficiency * (1 - 0.6 * (body.smokeLoad ?? 0)) * capacityFactors(body).recovery
}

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
