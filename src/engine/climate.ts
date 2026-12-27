import type { WaveGroundCell, World } from '../types/simulation'
import { isBurned } from './burnScars'
import { isFlooded, terrainElevationAt } from './disasterTerrain'
import { calendarSeconds, seasonalYearsAt, seasonOffset, worldYearsAt } from './time'
import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from './worldUnits'

export interface Climate {
  season: 'spring' | 'summer' | 'autumn' | 'winter'
  weather: 'clear' | 'rain' | 'snow'
  /** Ambient air temperature in degrees Celsius. */
  temperature: number
  /** Wind speed over open ground, in kilometres per hour. */
  windKph: number
  /** Relative humidity in percent. Older callers may specify their own weather without it. */
  relativeHumidity?: number
}

/** Callers supplying their own weather can omit wind for still air. */
export type WeatherConditions = Omit<Climate, 'windKph'> & { windKph?: number }

type IslandClimate = Climate & { relativeHumidity: number }

export const HEAT_ALERT_C = 35
export const COLD_ALERT_C = -8
export const DRY_AIR_RH = 30
export const SNOW_THRESHOLD_C = 1
export const GROUND_CLIMATE_BANDS = 6
export const MAX_SNOW_CM = 120
export const WAVE_GROUND_INTERVAL = 0.5
const elevationCooling = [0, 2, 4.5] as const

export const SEASON_SECONDS = SECONDS_PER_YEAR / 4
const seasons = ['spring', 'summer', 'autumn', 'winter'] as const
const frontSeconds = 3 * SECONDS_PER_DAY

// Sample a weather front by date without consuming or saving any simulation randomness.
function frontSample(seed: number, front: number): number {
  let bits = seed ^ Math.imul(front, 0x9e3779b1)
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296
}

export function seasonAt(elapsedSeconds: number, calendar?: World['calendar']): Climate['season'] {
  const years = seasonalYearsAt({ elapsedSeconds, calendar })
  return seasons[Math.floor(years * seasons.length) % seasons.length]
}

/** Keep the weather at a legacy save's date. New fronts take several days to pass. */
export function weatherFrontAt(elapsedSeconds: number, calendar?: World['calendar']): number {
  const time = calendarSeconds(elapsedSeconds)
  const legacyEnd = Math.min(time, calendar?.legacyUntil ?? 0)
  const priorFronts = legacyEnd > 0 ? 8 * worldYearsAt({ elapsedSeconds: legacyEnd, calendar }) : 0
  return priorFronts + (time - legacyEnd + seasonOffset(calendar)) / frontSeconds
}

export function climateAt(seed: number, elapsedSeconds: number, calendar?: World['calendar']): IslandClimate {
  const years = seasonalYearsAt({ elapsedSeconds, calendar })
  const phase = years % 1
  const season = seasons[Math.floor(years * seasons.length) % seasons.length]
  const frontTime = weatherFrontAt(elapsedSeconds, calendar)
  const front = Math.floor(frontTime)
  const fraction = frontTime - front
  const blend = fraction * fraction * (3 - 2 * fraction)
  const humidity = frontSample(seed, front) * (1 - blend) + frontSample(seed, front + 1) * blend
  const windSeed = seed ^ 0x7d39a01f
  const windFraction = frontSample(windSeed, front) * (1 - blend) + frontSample(windSeed, front + 1) * blend
  const windKph = Math.round(36 * windFraction)

  // Warmest in midsummer, with cooler air under wet fronts and a drier summer.
  const warmth = Math.cos(2 * Math.PI * (phase - 0.375))
  // Dry air masses amplify summer heating and winter cooling over several consecutive ticks.
  const dryFront = Math.max(0, 1 - 1.6 * humidity)
  const extreme = dryFront * (14 * Math.max(warmth, 0) ** 2 - 7 * Math.max(-warmth, 0) ** 2)
  const temperature = Math.round((11 + 17 * warmth + 5 * (0.5 - humidity) + extreme) * 10) / 10
  const wet = humidity > 0.57 + 0.09 * warmth
  const weather = wet ? (temperature <= SNOW_THRESHOLD_C ? 'snow' : 'rain') : 'clear'
  const relativeHumidity = Math.round(Math.max(12, Math.min(98,
    35 + 60 * humidity - 18 * Math.max(warmth, 0) + (wet ? 15 : 0))))
  return { season, weather, temperature, windKph, relativeHumidity }
}

/** Divine control changes precipitation. The seasonal temperature still governs its phase. */
export function climateOf(world: Pick<World, 'seed' | 'elapsedSeconds' | 'weatherControl' | 'calendar'>, at = world.elapsedSeconds): IslandClimate {
  const climate = climateAt(world.seed, at, world.calendar)
  if (world.weatherControl === 'dry') climate.weather = 'clear'
  if (world.weatherControl === 'wet') {
    climate.weather = climate.temperature <= SNOW_THRESHOLD_C ? 'snow' : 'rain'
    climate.relativeHumidity = Math.max(85, climate.relativeHumidity)
  }
  return climate
}

function elevationBand(world: World, cell: number): number {
  const height = terrainElevationAt(world, cell)
  return height < 0.18 ? 0 : height < 0.48 ? 1 : 2
}

export function localAirTemperature(world: World, cell: number, ambientCelsius: number): number {
  return ambientCelsius - elevationCooling[elevationBand(world, cell)]
}

/** Three elevations × open or forested land. Open water does not retain a ground snowpack. */
export function groundClimateBand(world: World, cell: number, includeWave = true): number {
  const tile = world.tiles[cell]
  if (!tile?.island || tile.freshwater || (includeWave && isFlooded(world, cell))) return -1
  const forest = tile.biome === 'forest' && !isBurned(world, cell)
  return elevationBand(world, cell) + (forest ? 3 : 0)
}

const waveIndexes = new WeakMap<WaveGroundCell[], Map<number, WaveGroundCell>>()
const waveRevisions = new WeakMap<World, number>()

function waveIndex(cells: WaveGroundCell[]): Map<number, WaveGroundCell> {
  let index = waveIndexes.get(cells)
  if (!index) {
    index = new Map(cells.map(patch => [patch.cell, patch]))
    waveIndexes.set(cells, index)
  }
  return index
}

export function waveGroundRevision(world: World): number { return waveRevisions.get(world) ?? 0 }

function wavePatchAt(world: World, cell: number): WaveGroundCell | undefined {
  return world.waveGround && waveIndex(world.waveGround.cells).get(cell)
}

/** Receding seawater has swept away the snow and saturated the surface of each land cell it touched. */
export function soakWaveGround(world: World, cells: Iterable<number>): void {
  let changed = false
  for (const cell of cells) {
    if (groundClimateBand(world, cell, false) < 0) continue
    const ground = world.waveGround ??= { cells: [], elapsed: 0 }
    const index = waveIndex(ground.cells)
    const previous = index.get(cell)
    if (previous?.soilMoisture === 1 && previous.snowCm === 0) continue
    if (previous) {
      previous.soilMoisture = 1
      previous.snowCm = 0
    } else {
      const patch = { cell, soilMoisture: 1, snowCm: 0 }
      index.set(cell, patch)
      ground.cells.push(patch)
    }
    changed = true
  }
  if (changed) waveRevisions.set(world, waveGroundRevision(world) + 1)
}

export function snowDepthAt(world: World, cell: number): number {
  const band = groundClimateBand(world, cell)
  return band < 0 ? 0 : (wavePatchAt(world, cell)?.snowCm ?? world.groundClimate?.snowCm[band] ?? 0)
}

export function soilMoistureAt(world: World, cell: number): number {
  const band = groundClimateBand(world, cell)
  return band < 0 ? 1 :
    (wavePatchAt(world, cell)?.soilMoisture ?? world.groundClimate?.soilMoisture[band] ?? world.surfaceMoisture ?? 0)
}

/** A snowy fuel bed can resist ignition even while the liquid water beneath it is frozen. */
export function fuelWetnessAt(world: World, cell: number): number {
  const band = groundClimateBand(world, cell)
  if (band < 0) return 1
  const patch = wavePatchAt(world, cell), ground = world.groundClimate
  const liquid = patch?.soilMoisture ?? ground?.soilMoisture[band] ?? world.surfaceMoisture ?? 0
  return Math.max(liquid, Math.min(1, (patch?.snowCm ?? ground?.snowCm[band] ?? 0) / 8))
}

export function supportsFiberGrowth(world: World, cell: number, climate: WeatherConditions): boolean {
  const band = groundClimateBand(world, cell)
  if (band < 0 || (climate.season !== 'spring' && climate.season !== 'summer') ||
      climate.temperature - elevationCooling[band % 3] <= 5) return false
  return snowDepthAt(world, cell) < 3 && (climate.weather === 'rain' || soilMoistureAt(world, cell) > 0.2)
}

interface GroundFlux { snow: number; melt: number; rain: number; evaporation: number }

function groundFlux(climate: WeatherConditions, band: number): GroundFlux {
  const forest = band >= 3, temperature = climate.temperature - elevationCooling[band % 3]
  const precipitating = climate.weather !== 'clear'
  const snowfall = precipitating && temperature <= SNOW_THRESHOLD_C
  const humidity = (climate.relativeHumidity ?? (precipitating ? 85 : 50)) / 100
  const throughfall = forest ? 0.77 : 1
  return {
    snow: snowfall ? 2 * throughfall : 0,
    melt: Math.max(0, temperature) * (forest ? 0.14 : 0.22),
    rain: precipitating && !snowfall ? 0.09 * throughfall : 0,
    evaporation: precipitating ? 0 : (0.012 + Math.max(0, temperature) * 0.0025 + (climate.windKph ?? 0) * 0.00055) *
      (1.45 - humidity) * (forest ? 0.73 : 1),
  }
}

function advanceGround(record: { snowCm: number; soilMoisture: number }, flux: GroundFlux, seconds: number): void {
  const snow = Math.min(MAX_SNOW_CM, record.snowCm + flux.snow * seconds)
  const melt = Math.min(snow, flux.melt * seconds)
  record.snowCm = snow - melt
  // Snow insulates the soil. Once it melts, warm dry air can remove the released water again.
  const coveredTime = snow <= 0 ? 0 : flux.melt > 0 ? Math.min(seconds, snow / flux.melt) : seconds
  const hydrated = Math.min(1, record.soilMoisture + melt / 20 + flux.rain * seconds)
  record.soilMoisture = Math.max(0, hydrated - flux.evaporation * (seconds - coveredTime))
}

/** Advance six persistent snow and topsoil reservoirs. A legacy save supplies the initial liquid stock.
 * Rates represent compressed island time. One centimetre of loose snow adds one millimetre of
 * liquid on melting; the modeled topsoil store holds twenty millimetres, with excess draining away. */
export function updateSurfaceMoisture(world: World, climate: WeatherConditions, seconds: number): void {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return
  const ground = world.groundClimate ??= {
    snowCm: Array<number>(GROUND_CLIMATE_BANDS).fill(0),
    soilMoisture: Array<number>(GROUND_CLIMATE_BANDS).fill(world.surfaceMoisture ?? 0),
  }
  const waves = world.waveGround
  if (waves) waves.elapsed += seconds
  // Only wave-affected land needs individual accounting. Sample the same flux at half-second intervals.
  const waveFluxes: GroundFlux[] | undefined = waves && waves.elapsed + 1e-8 >= WAVE_GROUND_INTERVAL ? [] : undefined
  const state = { snowCm: 0, soilMoisture: 0 }
  let sum = 0
  for (let band = 0; band < GROUND_CLIMATE_BANDS; band++) {
    state.snowCm = ground.snowCm[band]
    state.soilMoisture = ground.soilMoisture[band]
    const flux = groundFlux(climate, band)
    advanceGround(state, flux, seconds)
    waveFluxes?.push(flux)
    ground.snowCm[band] = state.snowCm
    ground.soilMoisture[band] = state.soilMoisture
    sum += state.soilMoisture
  }
  world.surfaceMoisture = sum / GROUND_CLIMATE_BANDS
  if (!waves || !waveFluxes) return
  const index = waveIndex(waves.cells)
  let count = 0
  for (const patch of waves.cells) {
    const band = groundClimateBand(world, patch.cell, false)
    if (band >= 0) {
      if (isFlooded(world, patch.cell)) {
        patch.soilMoisture = 1
        patch.snowCm = 0
        waves.cells[count++] = patch
        continue
      }
      advanceGround(patch, waveFluxes[band], waves.elapsed)
      if (Math.abs(patch.snowCm - ground.snowCm[band]) > 0.1 ||
          Math.abs(patch.soilMoisture - ground.soilMoisture[band]) > 0.005) {
        waves.cells[count++] = patch
        continue
      }
    }
    index.delete(patch.cell)
  }
  waves.cells.length = count
  waves.elapsed = 0
  if (count === 0) delete world.waveGround
  waveRevisions.set(world, waveGroundRevision(world) + 1)
}
