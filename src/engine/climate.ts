import type { World } from '../types/simulation'
import { calendarSeconds, SIMULATED_SECONDS_PER_YEAR } from './time'

export interface Climate {
  season: 'spring' | 'summer' | 'autumn' | 'winter'
  weather: 'clear' | 'rain' | 'snow'
  /** Ambient air temperature in degrees Celsius. */
  temperature: number
  /** Wind speed over open ground, in kilometres per hour. */
  windKph: number
}

/** Callers supplying their own weather can omit wind for still air. */
export type WeatherConditions = Omit<Climate, 'windKph'> & { windKph?: number }

// An island year is one year of human ageing: currently 50 simulated seconds.
export const SEASON_SECONDS = SIMULATED_SECONDS_PER_YEAR / 4
const seasons = ['spring', 'summer', 'autumn', 'winter'] as const
const frontSeconds = SEASON_SECONDS / 2

// Sample a weather front by date without consuming or saving any simulation randomness.
function frontSample(seed: number, front: number): number {
  let bits = seed ^ Math.imul(front, 0x9e3779b1)
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296
}

export function seasonAt(elapsedSeconds: number): Climate['season'] {
  return seasons[Math.floor(calendarSeconds(elapsedSeconds) / SEASON_SECONDS) % seasons.length]
}

export function climateAt(seed: number, elapsedSeconds: number): Climate {
  // Fronts use continuous physical time; only the named season is a calendar boundary.
  const time = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0
  const phase = (time % SIMULATED_SECONDS_PER_YEAR) / SIMULATED_SECONDS_PER_YEAR
  const season = seasonAt(time)
  const frontTime = time / frontSeconds
  const front = Math.floor(frontTime)
  const fraction = frontTime - front
  const blend = fraction * fraction * (3 - 2 * fraction)
  const humidity = frontSample(seed, front) * (1 - blend) + frontSample(seed, front + 1) * blend
  const windSeed = seed ^ 0x7d39a01f
  const windFraction = frontSample(windSeed, front) * (1 - blend) + frontSample(windSeed, front + 1) * blend
  const windKph = Math.round(36 * windFraction)

  // Warmest in midsummer, with cooler air under wet fronts and a drier summer.
  const warmth = Math.cos(2 * Math.PI * (phase - 0.375))
  const temperature = Math.round((11 + 15 * warmth + 5 * (0.5 - humidity)) * 10) / 10
  const wet = humidity > 0.57 + 0.09 * warmth
  const weather = wet ? (temperature <= 1 ? 'snow' : 'rain') : 'clear'
  return { season, weather, temperature, windKph }
}

/** Divine control changes precipitation. The seasonal temperature still governs its phase. */
export function climateOf(world: Pick<World, 'seed' | 'elapsedSeconds' | 'weatherControl'>, at = world.elapsedSeconds): Climate {
  const climate = climateAt(world.seed, at)
  if (world.weatherControl === 'dry') climate.weather = 'clear'
  if (world.weatherControl === 'wet') climate.weather = climate.temperature <= 1 ? 'snow' : 'rain'
  return climate
}

/** Island-scale wetness responds over simulated time, independent of a command changing the sky. */
export function updateSurfaceMoisture(world: World, climate: WeatherConditions, seconds: number): void {
  const current = world.surfaceMoisture ?? 0
  const change = climate.weather === 'rain' ? 0.065 : climate.weather === 'snow' ? 0.018
    : -(0.018 + Math.max(0, climate.temperature) * 0.0014)
  const next = Math.max(0, Math.min(1, current + change * seconds))
  if (next !== current) world.surfaceMoisture = next
}
