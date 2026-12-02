import type { World } from '../types/simulation'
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
