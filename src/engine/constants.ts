import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from './worldUnits'

// Rates and cooldowns use simulation seconds. Positions and distances use tile units.
export const TICK_SECONDS = 1 / 20
export const BONES_DECAY_START = 0.74
export const DECISION_SECONDS = 1
export const HIDE_EXTRACTION_ENERGY = 4

export const PHYSIOLOGY = {
  // Daily needs for a temperate resting adult. Movement and sleep modulate them.
  hungerPerSecond: 72 / SECONDS_PER_DAY,
  awakeEnergyPerSecond: 60 / SECONDS_PER_DAY,
  actionEnergyPerSecond: 90 / SECONDS_PER_DAY,
  criticalNeed: 90,
  fatigueThreshold: 35,
  minimumExertion: 0.4,
  restingHealthPerSecond: 12 / SECONDS_PER_DAY,
  sleepEnergyPerSecond: 180 / SECONDS_PER_DAY,
  starvationDamagePerSecond: 4 / SECONDS_PER_DAY,
  walkSpeed: 2.4,
  toxicSpeedMultiplier: 0.5,
  yearsPerSecond: 1 / SECONDS_PER_YEAR,
  adultAge: 18,
  maxAge: 85,
  reproductionRadius: 2,
  reproductionCooldown: 1.8 * SECONDS_PER_YEAR,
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
  thirstPerSecond: 120 / SECONDS_PER_DAY,
  heatThreshold: 18,
  heatRatePerDegree: 0.035,
  dehydrationDamagePerSecond: 45 / SECONDS_PER_DAY,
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

// Movement still aims at the exact physical radius. When checking arrival,
// subtracting world positions can put two JS runtimes on opposite sides of
// the same edge. This tolerance in cells is far below the movement cutoff.
const contactRoundoff = 1e-11
export const CONTACT_LIMIT = {
  wildlife: WILDLIFE.contactRange + contactRoundoff,
  water: HYDRATION.drinkRadius + contactRoundoff,
  berry: RESOURCES.eatRadius + contactRoundoff,
} as const

/** Seconds of uninterrupted sleep before successive memory reviews. */
export const sleepThresholds = [3, 7, 11] as const
