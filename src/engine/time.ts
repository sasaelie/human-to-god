import { PHYSIOLOGY } from './constants'

export const YEARS_BEFORE_PRESENT_AT_START = 2_500_000
export const SIMULATED_SECONDS_PER_YEAR = 1 / PHYSIOLOGY.yearsPerSecond

const years = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** Elapsed whole years. The tolerance only compensates for accumulated 50 ms ticks. */
export function worldAgeYears(elapsedSeconds: number): number {
  return Math.floor((elapsedSeconds + 1e-8) / SIMULATED_SECONDS_PER_YEAR)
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
