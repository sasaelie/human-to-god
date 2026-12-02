import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { climateAt, climateOf, COLD_ALERT_C, DRY_AIR_RH, groundClimateBand, HEAT_ALERT_C, localAirTemperature,
  snowDepthAt, soakWaveGround, soilMoistureAt, supportsFiberGrowth, updateSurfaceMoisture, type WeatherConditions } from '../src/engine/climate'
import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from '../src/engine/worldUnits'
import { igniteFromLightning } from '../src/engine/fireSystem'
import { isValidWorld } from '../src/storage/validateWorld'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'

test('arrêter la pluie change le ciel en pause, puis le terrain sèche avec le temps', () => {
  const world = generateWorld(42)
  world.elapsedSeconds = SECONDS_PER_YEAR * 0.375
  const engine = new SimulationEngine(world)
  const cell = world.tiles.findIndex(tile => tile.biome === 'forest' && !tile.freshwater)
  const point = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
  const strike = { power: 'smite', point, radius: 0, terrainOnly: true } as const
  engine.usePower({ power: 'weather', mode: 'wet' })
  assert.equal(climateOf(world).weather, 'rain')
  // Stop before winter snowfall, whose delayed melt has a separate test below.
  engine.advance(15)
  const wet = world.surfaceMoisture ?? 0
  assert.ok(wet >= 0.95)
  engine.setSpeed(0)
  engine.usePower({ power: 'weather', mode: 'dry' })
  assert.equal(climateOf(world).weather, 'clear')
  engine.advance(45)
  assert.equal(world.surfaceMoisture, wet)
  assert.ok(engine.usePower(strike).ok)
  assert.equal(world.fires?.length ?? 0, 0)
  engine.setSpeed(1)
  engine.advance(1)
  assert.ok((world.surfaceMoisture ?? 0) > 0 && (world.surfaceMoisture ?? 0) < wet)
  engine.advance(65)
  assert.equal(world.surfaceMoisture, 0)
  assert.ok(engine.usePower(strike).ok)
  assert.ok(world.fires?.some(fire => fire.cell === cell))
})

const cold: WeatherConditions = { season: 'winter', weather: 'snow', temperature: -5, windKph: 10, relativeHumidity: 90 }
const warm: WeatherConditions = { season: 'spring', weather: 'clear', temperature: 18, windKph: 10, relativeHumidity: 55 }

test('le manteau persiste après les flocons, fond plus tôt en plaine et restitue son eau au sol', () => {
  const world = generateWorld(42)
  const low = world.tiles.findIndex((_, cell) => groundClimateBand(world, cell) === 0)
  const high = world.tiles.findIndex((_, cell) => groundClimateBand(world, cell) === 2)
  const sea = world.tiles.findIndex(tile => tile.biome === 'deep_water')
  const lake = world.tiles.findIndex(tile => tile.freshwater === 'lake')
  assert.ok(Math.min(low, high, sea, lake) >= 0)
  updateSurfaceMoisture(world, cold, 4)
  const initialSnow = snowDepthAt(world, low)
  assert.ok(initialSnow >= 8)
  assert.equal(soilMoistureAt(world, low), 0)
  assert.equal(snowDepthAt(world, sea), 0)
  assert.equal(snowDepthAt(world, lake), 0)
  updateSurfaceMoisture(world, { ...cold, weather: 'clear' }, 6)
  assert.equal(snowDepthAt(world, low), initialSnow)
  updateSurfaceMoisture(world, warm, 1)
  assert.ok(snowDepthAt(world, high) > snowDepthAt(world, low))
  assert.ok(localAirTemperature(world, high, warm.temperature) < localAirTemperature(world, low, warm.temperature))
  assert.ok(Math.abs((initialSnow - snowDepthAt(world, low)) / 20 - soilMoistureAt(world, low)) < 1e-10)
  const split = structuredClone(world)
  updateSurfaceMoisture(world, warm, 8)
  for (let i = 0; i < 16; i++) updateSurfaceMoisture(split, warm, 0.5)
  assert.equal(snowDepthAt(world, low), 0)
  assert.ok(Math.abs(soilMoistureAt(split, high) - soilMoistureAt(world, high)) < 1e-10)
})

test('après la même pluie le sol sèche plus vite sous un air sec et chaud, la neige limite feu et croissance', () => {
  const base = generateWorld(42)
  const open = base.tiles.findIndex((tile, cell) => tile.biome === 'grass' && groundClimateBand(base, cell) === 0)
  const wooded = base.tiles.findIndex((_, cell) => groundClimateBand(base, cell) === 3)
  assert.ok(Math.min(open, wooded) >= 0)
  updateSurfaceMoisture(base, { ...warm, weather: 'rain' }, 20)
  const hot = structuredClone(base), humid = structuredClone(base)
  updateSurfaceMoisture(hot, { ...warm, temperature: 38, relativeHumidity: 15 }, 5)
  updateSurfaceMoisture(humid, { ...warm, temperature: 38, relativeHumidity: 95 }, 5)
  updateSurfaceMoisture(base, { ...warm, temperature: 12, relativeHumidity: 15 }, 5)
  assert.ok(soilMoistureAt(hot, open) < soilMoistureAt(humid, open))
  assert.ok(soilMoistureAt(hot, open) < soilMoistureAt(base, open))
  assert.ok(soilMoistureAt(hot, open) < soilMoistureAt(hot, wooded))
  assert.ok(supportsFiberGrowth(base, open, warm))
  updateSurfaceMoisture(base, cold, 5)
  assert.equal(supportsFiberGrowth(base, open, warm), false)
  const point = { x: open % base.width + 0.5, y: Math.floor(open / base.width) + 0.5 }
  assert.equal(igniteFromLightning(base, point), false)
})

test('une ancienne partie reprend son eau liquide et le nouveau bilan du sol se sauvegarde sans rejouer les saisons', () => {
  const world = generateWorld(42)
  world.surfaceMoisture = 0.38
  assert.ok(isValidWorld(world))
  updateSurfaceMoisture(world, cold, 3)
  assert.ok(world.groundClimate!.soilMoisture.every(wet => wet === 0.38))
  const restored = structuredClone(world)
  assert.ok(isValidWorld(restored))
  updateSurfaceMoisture(restored, warm, 0.5)
  updateSurfaceMoisture(world, warm, 0.5)
  assert.deepEqual(restored.groundClimate, world.groundClimate)
  restored.groundClimate!.snowCm[0] = -1
  assert.equal(isValidWorld(restored), false)
  restored.groundClimate!.snowCm.pop()
  assert.equal(isValidWorld(restored), false)
})

test('plusieurs années de fronts naturels comportent des épisodes durablement chauds, secs ou froids', () => {
  let hotDrySeconds = 0, coldSeconds = 0
  const sample = SECONDS_PER_DAY / 2
  for (let at = 0; at < 5 * SECONDS_PER_YEAR; at += sample) {
    const current = climateAt(42, at), next = climateAt(42, at + sample)
    assert.ok(current.relativeHumidity >= 0 && current.relativeHumidity <= 100)
    if (Math.min(current.temperature, next.temperature) >= HEAT_ALERT_C &&
        Math.max(current.relativeHumidity, next.relativeHumidity) < DRY_AIR_RH) hotDrySeconds += sample
    if (Math.max(current.temperature, next.temperature) <= COLD_ALERT_C) coldSeconds += sample
  }
  assert.ok(hotDrySeconds > SECONDS_PER_DAY)
  assert.ok(coldSeconds > SECONDS_PER_DAY)
})

test('les anomalies du retrait de vague sont uniques, bornées, et disparaissent quand le sol rejoint la parcelle témoin', () => {
  const world = generateWorld(42)
  const cell = world.tiles.findIndex((tile, cell) => tile.biome === 'grass' && groundClimateBand(world, cell) === 0)
  const sea = world.tiles.findIndex(tile => tile.biome === 'deep_water')
  soakWaveGround(world, [cell, sea, cell])
  assert.equal(world.waveGround!.cells.length, 1)
  assert.ok(isValidWorld(world))
  const invalid = structuredClone(world)
  invalid.waveGround!.cells.push({ ...invalid.waveGround!.cells[0] })
  assert.equal(isValidWorld(invalid), false)
  invalid.waveGround!.cells.pop()
  invalid.waveGround!.cells[0].snowCm = -1
  assert.equal(isValidWorld(invalid), false)
  updateSurfaceMoisture(world, { ...warm, weather: 'rain' }, 18)
  assert.equal(world.waveGround, undefined)
  assert.equal(soilMoistureAt(world, cell), 1)
})
