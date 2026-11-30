import { PHYSIOLOGY } from './constants'

export interface Climate {
  season: 'spring' | 'summer' | 'autumn' | 'winter'
  weather: 'clear' | 'rain' | 'snow'
  /** Ambient air temperature in degrees Celsius. */
  temperature: number
}

// An island year is one year of human ageing: currently 50 simulated seconds.
const yearSeconds = 1 / PHYSIOLOGY.yearsPerSecond
export const SEASON_SECONDS = yearSeconds / 4
const seasons = ['spring', 'summer', 'autumn', 'winter'] as const
const frontSeconds = SEASON_SECONDS / 2

// Sample a weather front by date without consuming or saving any simulation randomness.
function humidityAt(seed: number, front: number): number {
  let bits = seed ^ Math.imul(front, 0x9e3779b1)
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296
}

export function climateAt(seed: number, elapsedSeconds: number): Climate {
  const time = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0
  const phase = (time % yearSeconds) / yearSeconds
  const season = seasons[Math.floor(phase * 4)]
  const frontTime = time / frontSeconds
  const front = Math.floor(frontTime)
  const fraction = frontTime - front
  const blend = fraction * fraction * (3 - 2 * fraction)
  const humidity = humidityAt(seed, front) * (1 - blend) + humidityAt(seed, front + 1) * blend

  // Warmest in midsummer, with cooler air under wet fronts and a drier summer.
  const warmth = Math.cos(2 * Math.PI * (phase - 0.375))
  const temperature = Math.round((11 + 15 * warmth + 5 * (0.5 - humidity)) * 10) / 10
  const wet = humidity > 0.57 + 0.09 * warmth
  const weather = wet ? (temperature <= 1 ? 'snow' : 'rain') : 'clear'
  return { season, weather, temperature }
}
