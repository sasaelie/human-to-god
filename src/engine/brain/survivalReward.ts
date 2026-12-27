import type { Human, Knowledge } from '../../types/simulation'
import { HYDRATION, RESOURCES, WILDLIFE } from '../constants'
import type { Experience } from './AgentBrain'

const clamp = (value: number) => Math.max(-1, Math.min(1, value))
const gaugeUnits = { health: 30, hunger: 60, thirst: 35, energy: 25 } as const

/** Measured changes from a single physical contact, shared by both learners. */
export function gaugeReward(effect: { deltaHealth: number; deltaHunger: number; deltaEnergy?: number; deltaThirst?: number }): number {
  return clamp(effect.deltaHealth / gaugeUnits.health - effect.deltaHunger / gaugeUnits.hunger -
    (effect.deltaThirst ?? 0) / gaugeUnits.thirst + (effect.deltaEnergy ?? 0) / gaugeUnits.energy)
}

/** Weights put a measured change in each gauge on a comparable game scale. */
export function survivalReward(experience: Experience): number {
  if (experience.action === 'wornExposure') return clamp(experience.coldRelief / 4)
  if (experience.action === 'exposure') return clamp(-experience.deltaDiscomfort / 8)
  // These are actual visible consequences of a dangerous encounter, recorded separately from an injury.
  if (experience.action === 'witnessBite') return clamp(-experience.observedDamage / 30)
  if (experience.action === 'jointDisplay') return clamp(experience.distanceGained / 2.5 + experience.deltaEnergy / 12)
  if (experience.action === 'intercept') return experience.intercepted
  return gaugeReward(experience)
}

/** A person's observed associations are revisable. A full gauge supplies no relief to remember. */
export function updateRelief(knowledge: Knowledge, experience: Experience, rate: number): void {
  const relief = (before: number | undefined, change: number) => {
    const prior = before ?? 0
    return prior + rate * (Math.max(0, clamp(change)) - prior)
  }
  const energy = 'deltaEnergy' in experience ? experience.deltaEnergy ?? 0 : 0
  const thirst = 'deltaThirst' in experience ? -experience.deltaThirst : 0
  if (knowledge.hungerRelief !== undefined || experience.deltaHunger < 0) {
    knowledge.hungerRelief = relief(knowledge.hungerRelief, -experience.deltaHunger / gaugeUnits.hunger)
  }
  if (knowledge.thirstRelief !== undefined || thirst > 0) knowledge.thirstRelief = relief(knowledge.thirstRelief, thirst / gaugeUnits.thirst)
  if (knowledge.energyRelief !== undefined || energy > 0) knowledge.energyRelief = relief(knowledge.energyRelief, energy / gaugeUnits.energy)
  if (knowledge.healthRelief !== undefined || experience.deltaHealth > 0) {
    knowledge.healthRelief = relief(knowledge.healthRelief, experience.deltaHealth / gaugeUnits.health)
  }
}

/** Project the effect on this body. The decision gets a copy, so capped gains in past
 * trials remain part of the person's own history, including in an older saved world. */
export function perceivedNourishment(human: Human, kind: 'berry_safe' | 'prey' | 'fresh_water', learned: Readonly<Knowledge>): Knowledge {
  if (human.illuminatedAtAge === undefined) return { ...learned }
  if (kind === 'prey') {
    // The benefit of a meal is known even though catching the animal can fail.
    return { ...learned, hungerRelief: clamp(Math.min(human.hunger, WILDLIFE.huntFood) / gaugeUnits.hunger) }
  }
  if (kind === 'fresh_water') {
    const relief = Math.min(human.thirst ?? HYDRATION.initialThirst, HYDRATION.freshRelief)
    return { value: 1, confidence: 1, thirstRelief: clamp(relief / gaugeUnits.thirst) }
  }
  return {
    value: 1, confidence: 1,
    hungerRelief: clamp(Math.min(human.hunger, RESOURCES.safeHungerRelief) / gaugeUnits.hunger),
    energyRelief: clamp(Math.min(100 - human.energy, RESOURCES.safeEnergyGain) / gaugeUnits.energy),
  }
}

export function relevance(known: Readonly<Knowledge>, hunger: number, thirst: number, fatigue: number, injury: number,
  fallback: number): number {
  const food = known.hungerRelief ?? 0, drink = known.thirstRelief ?? 0
  const energy = known.energyRelief ?? 0, health = known.healthRelief ?? 0
  const total = food + drink + energy + health
  return total > 0 ? (food * hunger + drink * thirst + energy * fatigue + health * injury) / total : fallback
}
