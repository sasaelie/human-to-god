import type { World } from '../types/simulation'
import { DAYS_PER_YEAR, SECONDS_PER_DAY } from '../engine/worldUnits'
import { dayProgress, formatWorldYear, worldAgeYears, worldDayOfYear } from '../engine/time'

export interface IslandClock {
  years: number
  day: number
  hour: number
}

export function readIslandClock(at: number, calendar?: World['calendar']): IslandClock {
  return {
    years: worldAgeYears(at, calendar),
    day: worldDayOfYear(at, calendar),
    hour: Math.min(23, Math.floor(dayProgress(at, calendar) * 24)),
  }
}

export function formatIslandDate(at: number, calendar?: World['calendar']): string {
  const { years, day, hour } = readIslandClock(at, calendar)
  return `${formatWorldYear(years)} · Jour ${day} · ${hour} h`
}

const durationList = new Intl.ListFormat('fr-FR', { type: 'conjunction' })

/** A remaining interval always uses the current units, including on a migrated island. */
export function formatIslandDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return 'Durée inconnue'
  if (seconds <= 0) return '0 h'
  const wholeHours = Math.floor(seconds * 24 / SECONDS_PER_DAY)
  if (wholeHours === 0) return 'moins d’une heure'
  const wholeDays = Math.floor(wholeHours / 24)
  const years = Math.floor(wholeDays / DAYS_PER_YEAR)
  const days = wholeDays % DAYS_PER_YEAR
  const hours = wholeHours % 24
  const parts: string[] = []
  if (years) parts.push(`${years} ${years === 1 ? 'an' : 'ans'}`)
  if (days) parts.push(`${days} ${days === 1 ? 'jour' : 'jours'}`)
  if (hours) parts.push(`${hours} h`)
  return durationList.format(parts)
}
