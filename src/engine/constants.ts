import { SECONDS_PER_YEAR } from './worldUnits'

// Rates and cooldowns use simulation seconds. Positions and distances use tile units.
export const TICK_SECONDS = 1 / 20
export const BONES_DECAY_START = 0.74
export const DECISION_SECONDS = 1

export const PHYSIOLOGY = {
  hungerPerSecond: 0.18,
  actionEnergyPerSecond: 0.8,
  fatigueThreshold: 35,
  minimumExertion: 0.4,
  restingHealthPerSecond: 0.1,
  sleepEnergyPerSecond: 1.6,
  starvationDamagePerSecond: 0.7,
  walkSpeed: 2.4,
  toxicSpeedMultiplier: 0.5,
  yearsPerSecond: 1 / SECONDS_PER_YEAR,
  adultAge: 18,
  maxAge: 85,
  reproductionRadius: 2,
  reproductionCooldown: 90,
  reproductionMinHealth: 65,
  reproductionMaxHunger: 40,
  reproductionMaxThirst: 40,
  reproductionMinEnergy: 50,
  mutationRange: 0.08,
  minTrait: 0.1,
  maxTrait: 1,
} as const

export const HYDRATION = {
  initialThirst: 20,
  thirstPerSecond: 0.22,
  heatThreshold: 18,
  heatRatePerDegree: 0.035,
  dehydrationDamagePerSecond: 0.9,
  drinkRadius: 2,
  freshRelief: 40,
  saltLoad: 20,
  saltOverflowDamagePerPoint: 0.3,
} as const

export const RESOURCES = {
  eatRadius: 2,
  regrowthSeconds: 100,
  safeHungerRelief: 35,
  safeEnergyGain: 10,
  toxicDamage: 30,
  toxicSlowSeconds: 12,
} as const

export const WILDLIFE = {
  preySight: 7,
  wolfSight: 11,
  grazeSpeed: 0.28,
  preyFleeSpeed: 2.8,
  patrolSpeed: 0.85,
  chaseSpeed: 3.1,
  contactRange: 1.15,
  biteCooldown: 3,
  biteDamage: 25,
  maxDodgeChance: 0.25,
  huntAttemptEnergy: 2,
  huntBaseChance: 0.15,
  huntStrengthWeight: 0.5,
  huntSpeedWeight: 0.3,
  huntFood: 60,
} as const
