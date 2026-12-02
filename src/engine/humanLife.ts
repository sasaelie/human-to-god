import type { Human } from '../types/simulation'
import { PHYSIOLOGY } from './constants'

export const ILLUMINATION_YEARS = 200

type HumanAge = Pick<Human, 'age' | 'illuminatedAtAge'>

/** Calendar years keep accumulating during the divine respite. The body resumes where it stopped. */
export function biologicalAge(human: HumanAge): number {
  const grantedAt = human.illuminatedAtAge
  if (grantedAt === undefined) return human.age
  return Math.min(human.age, Math.max(grantedAt, human.age - ILLUMINATION_YEARS))
}

/** A simplified growth, adult plateau and decline curve shared by physical actions. */
function physicalCapacity(human: HumanAge): number {
  const age = biologicalAge(human)
  if (age < PHYSIOLOGY.adultAge) return 0.1 + 0.9 * age / PHYSIOLOGY.adultAge
  const decline = Math.max(0, Math.min(1, (age - 50) / (PHYSIOLOGY.maxAge - 50)))
  return 1 - 0.55 * decline
}

/** Fatigue reduces the force and speed available now, without changing inherited traits. */
function exertion(human: Human): number {
  const reserve = Math.max(0, Math.min(1, human.energy / PHYSIOLOGY.fatigueThreshold))
  return PHYSIOLOGY.minimumExertion + (1 - PHYSIOLOGY.minimumExertion) * reserve
}

export function effectiveStrength(human: Human): number {
  const divineStrength = human.illuminatedAtAge === undefined ? 0 : 1
  return physicalCapacity(human) * (human.dna.strength + divineStrength) * exertion(human)
}

export function effectiveSpeed(human: Human): number {
  return physicalCapacity(human) * human.dna.speed * exertion(human)
}

export function liftingCapacity(human: Human): number {
  return 2 * physicalCapacity(human) + 4 * effectiveStrength(human)
}
