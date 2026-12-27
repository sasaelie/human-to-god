import type { World } from '../types/simulation'
import { TICK_SECONDS } from './constants'
import { DAYS_PER_YEAR, LEGACY_SECONDS_PER_YEAR, SECONDS_PER_DAY, SECONDS_PER_YEAR } from './worldUnits'

export const YEARS_BEFORE_PRESENT_AT_START = 2_500_000
export const SIMULATED_SECONDS_PER_YEAR = SECONDS_PER_YEAR

const years = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** Read the fixed-step clock without changing a saved timestamp or a genuine fractional instant. */
export function calendarSeconds(elapsedSeconds: number): number {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return 0
  const tickTime = Math.round(elapsedSeconds / TICK_SECONDS) * TICK_SECONDS
  // Round-off from successive additions grows with the age of a world. Never advance a full tick.
  const tolerance = Math.min(TICK_SECONDS / 100, Math.max(1e-8, 2 * Number.EPSILON * elapsedSeconds * elapsedSeconds))
  return Math.abs(elapsedSeconds - tickTime) <= tolerance ? tickTime : elapsedSeconds
}

/** Calendar time in modern simulation seconds. A v1 save keeps its historical dates. */
function calendarTime(at: number, calendar?: World['calendar']): number {
  const elapsed = calendarSeconds(at)
  const legacy = Math.min(elapsed, calendarSeconds(calendar?.legacyUntil ?? 0))
  return legacy * (SECONDS_PER_YEAR / LEGACY_SECONDS_PER_YEAR) + (elapsed - legacy)
}

export function worldYearsAt(world: Pick<World, 'elapsedSeconds' | 'calendar'>, at = world.elapsedSeconds): number {
  return calendarTime(at, world.calendar) / SECONDS_PER_YEAR
}

export function newCalendar(startDay = 1): NonNullable<World['calendar']> {
  if (!Number.isInteger(startDay) || startDay < 1 || startDay > DAYS_PER_YEAR) throw new RangeError('Jour de départ invalide')
  return { version: 2, legacyUntil: 0, ...(startDay !== 1 && { startDay }) }
}

export function seasonOffset(calendar?: World['calendar']): number {
  return ((calendar?.startDay ?? 1) - 1) * SECONDS_PER_DAY
}

/** Shift recurring events, never birthdays, gestation, age, or elapsed play time. */
export function seasonalYearsAt(world: Pick<World, 'elapsedSeconds' | 'calendar'>, at = world.elapsedSeconds): number {
  return (calendarTime(at, world.calendar) + seasonOffset(world.calendar)) / SECONDS_PER_YEAR
}

export function elapsedAtSeasonalYear(world: Pick<World, 'calendar'>, year: number): number {
  return elapsedAtWorldYear(world, year - seasonOffset(world.calendar) / SECONDS_PER_YEAR)
}

/** Translate a calendar event (such as the start of spring) back to the engine clock. */
export function elapsedAtWorldYear(world: Pick<World, 'calendar'>, year: number): number {
  const legacy = calendarSeconds(world.calendar?.legacyUntil ?? 0)
  const yearsBeforeChange = legacy / LEGACY_SECONDS_PER_YEAR
  if (year <= yearsBeforeChange) return Math.max(0, year) * LEGACY_SECONDS_PER_YEAR
  return legacy + (year - yearsBeforeChange) * SECONDS_PER_YEAR
}

export function worldAgeYears(elapsedSeconds: number, calendar?: World['calendar']): number {
  return Math.floor(calendarTime(elapsedSeconds, calendar) / SECONDS_PER_YEAR)
}

export function worldDayOfYear(elapsedSeconds: number, calendar?: World['calendar']): number {
  return 1 + Math.floor((calendarTime(elapsedSeconds, calendar) + seasonOffset(calendar)) / SECONDS_PER_DAY) % DAYS_PER_YEAR
}

export function dayProgress(elapsedSeconds: number, calendar?: World['calendar']): number {
  return (calendarTime(elapsedSeconds, calendar) % SECONDS_PER_DAY) / SECONDS_PER_DAY
}

// Add durations in fixed ticks so fractional years do not drift over a lifetime.
// Preserve genuinely partial instants (old saves and injuries) between tick boundaries.
function addTicks(value: number, seconds: number, ticksPerUnit: number): number {
  const count = value * ticksPerUnit
  const whole = Math.round(count)
  const nearTick = Math.abs(count - whole) <= 4 * Number.EPSILON * Math.max(1, Math.abs(count))
  return ((nearTick ? whole : count) + seconds / TICK_SECONDS) / ticksPerUnit
}

export function nextWorldTick(at: number): number {
  return addTicks(at, TICK_SECONDS, 1 / TICK_SECONDS)
}

export function ageAfter(age: number, seconds: number): number {
  return addTicks(age, seconds, SECONDS_PER_YEAR / TICK_SECONDS)
}

// Ignore only sub-tick rounding when reporting an age near its birthday.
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
