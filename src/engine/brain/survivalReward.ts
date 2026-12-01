import type { Knowledge } from '../../types/simulation'
import type { Experience } from './AgentBrain'

const clamp = (value: number) => Math.max(-1, Math.min(1, value))

/** Weights put a measured change in each gauge on a comparable game scale. */
export function survivalReward(experience: Experience): number {
  if (experience.action === 'exposure') return clamp(-experience.deltaDiscomfort / 8)
  // These are actual visible consequences of a dangerous encounter, recorded separately from an injury.
  if (experience.action === 'witnessBite') return clamp(-experience.observedDamage / 30)
  if (experience.action === 'jointDisplay') return clamp(experience.distanceGained / 2.5 + experience.deltaEnergy / 12)
  if (experience.action === 'intercept') return experience.intercepted
  const energy = 'deltaEnergy' in experience ? experience.deltaEnergy ?? 0 : 0
  const hydration = 'deltaThirst' in experience ? -experience.deltaThirst / 35 : 0
  return clamp(experience.deltaHealth / 30 - experience.deltaHunger / 60 + hydration + energy / 25)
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
    knowledge.hungerRelief = relief(knowledge.hungerRelief, -experience.deltaHunger / 60)
  }
  if (knowledge.thirstRelief !== undefined || thirst > 0) knowledge.thirstRelief = relief(knowledge.thirstRelief, thirst / 35)
  if (knowledge.energyRelief !== undefined || energy > 0) knowledge.energyRelief = relief(knowledge.energyRelief, energy / 25)
  if (knowledge.healthRelief !== undefined || experience.deltaHealth > 0) {
    knowledge.healthRelief = relief(knowledge.healthRelief, experience.deltaHealth / 30)
  }
}

export function relevance(known: Readonly<Knowledge>, hunger: number, thirst: number, fatigue: number, injury: number,
  fallback: number): number {
  const food = known.hungerRelief ?? 0, drink = known.thirstRelief ?? 0
  const energy = known.energyRelief ?? 0, health = known.healthRelief ?? 0
  const total = food + drink + energy + health
  return total > 0 ? (food * hunger + drink * thirst + energy * fatigue + health * injury) / total : fallback
}
