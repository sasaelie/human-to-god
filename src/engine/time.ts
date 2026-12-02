import { PHYSIOLOGY, TICK_SECONDS } from './constants'

export const YEARS_BEFORE_PRESENT_AT_START = 2_500_000
export const SIMULATED_SECONDS_PER_YEAR = 1 / PHYSIOLOGY.yearsPerSecond

const years = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** Read the fixed-step clock without changing a saved timestamp or a genuine fractional instant. */
export function calendarSeconds(elapsedSeconds: number): number {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return 0
  const tickTime = Math.round(elapsedSeconds / TICK_SECONDS) * TICK_SECONDS
  // Round-off from successive additions grows with the age of a world. Never advance a full tick.
  const tolerance = Math.min(TICK_SECONDS / 100, Math.max(1e-8, 2 * Number.EPSILON * elapsedSeconds * elapsedSeconds))
  return Math.abs(elapsedSeconds - tickTime) <= tolerance ? tickTime : elapsedSeconds
}

export function worldAgeYears(elapsedSeconds: number): number {
  return Math.floor(calendarSeconds(elapsedSeconds) / SIMULATED_SECONDS_PER_YEAR)
}

// The fixed-step clock accumulates less than a billionth of a year over even an illuminated lifespan.
const ageTolerance = 1e-9
export function hasReachedAge(age: number, threshold: number): boolean {
  return age >= threshold - ageTolerance
}

export function completedAgeYears(age: number): number {
  return Math.floor(Math.max(0, age) + ageTolerance)
}

export function completedAgeMonths(age: number): number {
  return Math.floor((Math.max(0, age) + ageTolerance) * 12)
}

export function formatAgeYears(ageYears: number): string {
  return `${years.format(ageYears)} ${ageYears < 2 ? 'an' : 'ans'}`
}

export function formatWorldYear(ageYears: number, compact = false): string {
  const year = ageYears - YEARS_BEFORE_PRESENT_AT_START
  if (year === 0) return 'Présent'
  if (compact) return `${year < 0 ? '−' : '+'}${formatAgeYears(Math.abs(year))}`
  return `${formatAgeYears(Math.abs(year))} ${year < 0 ? 'avant' : 'après'} le présent`
}

/** Repeated 50 ms steps may leave picoseconds at the nominal end of a cooldown. */
export function remainingSeconds(timer: number, elapsed: number): number {
  const remaining = timer - elapsed
  return remaining > 1e-9 ? remaining : 0
}
