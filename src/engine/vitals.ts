import type { Human } from '../types/simulation'
import { HYDRATION, PHYSIOLOGY } from './constants'
import { SECONDS_PER_DAY } from './worldUnits'

export const THERMAL_STRAIN_DAMAGE = 55
export const MAX_THERMAL_DAMAGE_PER_SECOND = 120 / SECONDS_PER_DAY
export const sleepThreshold = { start: 75, resume: 40 } as const
export const criticalReserve = 100 - PHYSIOLOGY.criticalNeed
export const reducedEffort = { health: 55, nutrition: 25, hydration: 30 } as const
type Reserves = Pick<Human, 'health' | 'hunger' | 'thirst' | 'energy'>
type Strain = Pick<Human, 'thermalLoad' | 'smokeLoad'> & { sleepDebt?: number }
export type VitalKey = 'health' | 'nutrition' | 'hydration' | 'energy'
export type ReserveLevel = 'stable' | 'watch' | 'low' | 'critical' | 'empty'

/** One projection for the brain, the inspector and the map. Saves store the original deficits. */
export function vitalSigns(body: Reserves) {
  return { health: body.health, nutrition: 100 - body.hunger,
    hydration: 100 - (body.thirst ?? HYDRATION.initialThirst), energy: body.energy }
}

export function reserveDisplay(value: number): number {
  return value > 0 ? Math.max(1, Math.round(value)) : 0
}

export function reserveLevel(key: VitalKey, value: number): ReserveLevel {
  if (value <= 0) return 'empty'
  if (value <= (key === 'health' ? 25 : criticalReserve)) return 'critical'
  if (value <= (key === 'health' ? reducedEffort.health : key === 'energy' ? PHYSIOLOGY.fatigueThreshold : 40)) return 'low'
  return value <= (key === 'health' ? 75 : 60) ? 'watch' : 'stable'
}

const deficit = (value: number, threshold: number) => Math.min(1, Math.max(0, 1 - value / threshold))

/** Reversible effort and sleep penalties. Fatigue itself is priced separately in humanLife.
 * These game coefficients are bounded to preserve escape and recovery even with no reserves. */
export function capacityFactors(body: Pick<Reserves, 'health' | 'hunger' | 'thirst'>) {
  const injury = deficit(body.health, reducedEffort.health)
  const hunger = deficit(100 - body.hunger, reducedEffort.nutrition)
  const thirst = deficit(100 - (body.thirst ?? HYDRATION.initialThirst), reducedEffort.hydration)
  return {
    effort: (1 - 0.22 * injury) * (1 - 0.12 * hunger) * (1 - 0.18 * thirst),
    recovery: (1 - 0.15 * deficit(body.health, 50)) * (1 - 0.26 * hunger) * (1 - 0.32 * thirst),
  }
}

/** Current rate at constant load. The physical system integrates the changing load over time. */
export function thermalInjuryRate(load: number): number {
  return Math.max(0, Math.abs(load) - THERMAL_STRAIN_DAMAGE) * MAX_THERMAL_DAMAGE_PER_SECOND / (100 - THERMAL_STRAIN_DAMAGE)
}

export function vitalAlerts(body: Reserves & Strain): string[] {
  const signs = vitalSigns(body), load = body.thermalLoad ?? 0
  const alerts: string[] = []
  if (signs.health <= 25) alerts.push('Santé critique')
  if (thermalInjuryRate(load) > 0) alerts.push(load < 0 ? 'Froid dangereux' : 'Chaleur dangereuse')
  if ((body.smokeLoad ?? 0) >= 0.16) alerts.push('Irritation par la fumée')
  if (signs.hydration <= criticalReserve) alerts.push(signs.hydration <= 0 ? 'Déshydratation' : 'Soif critique')
  if (signs.nutrition <= criticalReserve) alerts.push(signs.nutrition <= 0 ? 'Inanition' : 'Faim critique')
  if (signs.energy <= criticalReserve) alerts.push(signs.energy <= 0 ? 'Épuisement' : 'Énergie critique')
  if ((body.sleepDebt ?? 0) >= sleepThreshold.start) alerts.push('Manque de sommeil')
  if (capacityFactors(body).effort < 1) alerts.push('Capacité physique réduite')
  if (load <= -18) alerts.push('Le froid augmente la faim')
  if (load >= 18) alerts.push('La chaleur augmente la soif')
  return alerts
}
