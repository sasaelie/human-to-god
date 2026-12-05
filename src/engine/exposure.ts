import { SECONDS_PER_DAY } from './worldUnits'
import { canEnterCave, caveAt, caveClimateTemperature, shelteredCave, worldCaves } from './caves'
import { nearHearth, torchHeatAt } from './hearth'
import { isFlooded } from './disasterTerrain'
import type { Human, Position, World } from '../types/simulation'
import { climateOf, localAirTemperature, snowDepthAt, SNOW_THRESHOLD_C, type WeatherConditions } from './climate'
import { forestTrees, hasMatureCrown, type ForestTree } from './forest'
import { materialShelterAt } from './materials'
import { canEnterHut, shelteredHut } from './hutStructure'
import { aboardCanoe } from './illumination/canoes'
import { DECISION_SECONDS, PHYSIOLOGY } from './constants'
import { canSeeAcrossRelief } from './sight'
import { caveSmokeAt } from './caveSmoke'

interface Crown {
  tree: ForestTree
  radiusSquared: number
}

// Each ground cell references only the crowns that can reach it. The forest replaces
// its tree list when new trees appear or mature; root flooding and fire are checked live.
const crownIndexes = new WeakMap<readonly ForestTree[], Map<number, Crown[]>>()

function crownCells(world: World): Map<number, Crown[]> {
  const trees = forestTrees(world)
  const known = crownIndexes.get(trees)
  if (known) return known
  const cells = new Map<number, Crown[]>()
  for (const tree of trees) {
    const radius = tree.width * (tree.species === 'oak' ? 0.48 : 0.35)
    const crown = { tree, radiusSquared: radius * radius }
    const left = Math.max(0, Math.floor(tree.x - radius))
    const right = Math.min(world.width - 1, Math.floor(tree.x + radius))
    const top = Math.max(0, Math.floor(tree.y - radius))
    const bottom = Math.min(world.height - 1, Math.floor(tree.y + radius))
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const cell = row * world.width + col
        const group = cells.get(cell)
        if (group) group.push(crown)
        else cells.set(cell, [crown])
      }
    }
  }
  crownIndexes.set(trees, cells)
  return cells
}

/** Fraction of precipitation intercepted above this ground position, strongest near the trunk. */
export function canopyCoverAt(world: World, x: number, y: number): number {
  if (!(x >= 0 && y >= 0 && x < world.width && y < world.height)) return 0
  const crowns = crownCells(world).get(Math.floor(y) * world.width + Math.floor(x))
  if (!crowns) return 0
  let cover = 0
  for (const { tree, radiusSquared } of crowns) {
    const distanceSquared = (x - tree.x) ** 2 + (y - tree.y) ** 2
    if (distanceSquared < radiusSquared && hasMatureCrown(world, tree)) {
      cover = Math.max(cover, 0.82 * (1 - distanceSquared / radiusSquared))
    }
  }
  return cover
}

/** Roof protection at a point; living bodies need a place inside a cave. */
export function coverAt(world: World, x: number, y: number, occupant?: { id: string }): number {
  const cave = occupant ? shelteredCave(world, { x, y, id: occupant.id }) : caveAt(world, x, y)
  if (cave || shelteredHut(world, { x, y }, occupant?.id)) return 1
  return outdoorCover(world, x, y)
}

function outdoorCover(world: World, x: number, y: number): number {
  const canopy = canopyCoverAt(world, x, y)
  const shelter = materialShelterAt(world, x, y)
  return 1 - (1 - canopy) * (1 - shelter)
}

export const THERMAL_STRAIN_DAMAGE = 55
const exchangeRate = 18 / SECONDS_PER_DAY
const maximumDailyThermalDamage = 120
export const MAX_THERMAL_DAMAGE_PER_SECOND = maximumDailyThermalDamage / SECONDS_PER_DAY

/** Integrate only the part of an exponential body-load curve above the given threshold. */
function loadAbove(start: number, end: number, target: number, seconds: number, threshold: number): number {
  if (start <= threshold && end <= threshold) return 0
  let duration = seconds, first = start, last = end
  if (start < threshold || end < threshold) {
    const crossing = -Math.log((threshold - target) / (start - target)) / exchangeRate
    if (start < threshold) {
      duration -= crossing
      first = threshold
    } else {
      duration = crossing
      last = threshold
    }
  }
  return Math.max(0, (target - threshold) * duration + (first - last) / exchangeRate)
}

export interface BodyExposure {
  ambientExchange: number
  retention: number
  restEfficiency: number
  heat: number
  cold: number
  healthLoss: number
}

export interface RestSite extends Position {
  energyGain: number
  healthSaved: number
  sleepRate: number
}

/** Compare sleeping in place with a nearby visible resting spot under current weather. */
export function observeRestSites(world: World, human: Human, directions: readonly Position[]): RestSite[] | undefined {
  if (human.energy >= PHYSIOLOGY.fatigueThreshold || Math.abs(human.thermalLoad ?? 0) < THERMAL_STRAIN_DAMAGE) return
  const climate = climateOf(world)
  const interval = 15 * DECISION_SECONDS
  const rest = (point: Position) => updateBodyExposure(world, { ...human, x: point.x, y: point.y,
    activity: 'sleeping', moveDirection: undefined }, climate, interval)
  const current = rest(human)
  const sites: RestSite[] = []
  function consider(point: Position) {
    const distance = Math.hypot(point.x - human.x, point.y - human.y)
    if (distance < 0.1 || distance > 8 || !canSeeAcrossRelief(world, human, point) ||
        !canEnterCave(world, human, point) || !canEnterHut(world, human, point)) return
    const cell = Math.floor(point.y) * world.width + Math.floor(point.x)
    if (world.fires?.some(fire => fire.cell === cell && fire.fuel > 0 && fire.intensity > 0) ||
        caveSmokeAt(world, point.x, point.y, human) > 0.14) return
    const alternative = rest(point)
    const energyGain = interval * PHYSIOLOGY.sleepEnergyPerSecond * (alternative.restEfficiency - current.restEfficiency)
    const healthSaved = current.healthLoss - alternative.healthLoss
    // A longer walk will be priced using the route the traveller can actually follow.
    if (energyGain <= 0 || healthSaved < 0) return
    sites.push({ x: point.x, y: point.y, energyGain, healthSaved, sleepRate: PHYSIOLOGY.sleepEnergyPerSecond * alternative.restEfficiency })
  }
  for (const step of directions) consider({ x: human.x + step.x, y: human.y + step.y })
  for (const cave of worldCaves(world)) consider(cave)
  for (const hut of world.huts ?? []) consider(hut)
  return sites.length ? sites : undefined
}

/** Project the effect of current, visible conditions on a copy of the person's body. */
export function anticipateExposure(world: World, human: Human, directions: readonly Position[]) {
  const cellAt = (x: number, y: number) => Math.floor(y) * world.width + Math.floor(x)
  const activeFire = (cell: number) => world.fires?.some(fire => fire.cell === cell) ?? false
  if (human.illuminatedAtAge === undefined ||
      (Math.abs(human.thermalLoad ?? 0) < 18 && !activeFire(cellAt(human.x, human.y)))) return
  const climate = climateOf(world)
  const strainAt = (x: number, y: number) => {
    if (activeFire(cellAt(x, y))) return 200
    // Compare places under the same conditions, including stopping to recover after arrival.
    const body: Human = { ...human, x, y, activity: 'idle', moveDirection: undefined }
    updateBodyExposure(world, body, climate, 5)
    return Math.abs(body.thermalLoad ?? 0)
  }
  const current = strainAt(human.x, human.y)
  let best = current, worst = current
  let direction: Position | undefined
  for (const step of directions) {
    const strain = strainAt(human.x + step.x, human.y + step.y)
    if (strain > worst && strain <= 100) worst = strain
    if (strain < best) { best = strain; direction = step }
  }
  if (direction && current - best > 1) {
    // The benefit was measured at this point. Faster bodies must stop there to reassess it.
    return { anticipatedRelief: { direction, waypoint: { x: human.x + direction.x, y: human.y + direction.y }, score: (current - best) / 20 } }
  }
  if (Math.abs(human.thermalLoad ?? 0) - current > 1 && worst - current > 1) return { recoveringInPlace: true as const }
}

// Active fires are sparse. Compute their radiant field once per ground cell per tick.
const radiantFields = new WeakMap<World, { at: number; fires: World['fires']; heat: Map<number, number> }>()

function radiantHeat(world: World, cell: number): number {
  const fires = world.fires
  if (!fires?.length) return 0
  let field = radiantFields.get(world)
  if (!field || field.at !== world.elapsedSeconds || field.fires !== fires) {
    field = { at: world.elapsedSeconds, fires, heat: new Map() }
    for (const flame of fires) {
      if (flame.fuel <= 0 || flame.intensity <= 0) continue
      const fx = flame.cell % world.width, fy = Math.floor(flame.cell / world.width)
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = fx + dx, y = fy + dy
          if (x < 0 || y < 0 || x >= world.width || y >= world.height) continue
          const index = y * world.width + x
          const radiant = 27 * flame.intensity / (1 + dx * dx + dy * dy)
          field.heat.set(index, Math.max(radiant, field.heat.get(index) ?? 0))
        }
      }
    }
    radiantFields.set(world, field)
  }
  return field.heat.get(cell) ?? 0
}

/** Radiant warmth shared by all bodies; flame contact is resolved separately. */
export function flameWarmthAt(world: World, spot: Position & { id?: string }): number {
  const cell = Math.floor(spot.y) * world.width + Math.floor(spot.x)
  return radiantHeat(world, cell) + 12 * torchHeatAt(world, spot)
}

export function isWadingAt(world: World, cell: number): boolean {
  const tile = world.tiles[cell]
  return isFlooded(world, cell) || tile?.biome === 'shallow_water' || tile?.biome === 'deep_water' ||
    tile?.freshwater === 'river' || tile?.freshwater === 'lake'
}

export function thermalTarget(exchange: number): number {
  return Math.max(-100, Math.min(100, 4.5 * Math.max(0, exchange - 28) - 3.1 * Math.max(0, 12 - exchange)))
}

/** The load is a compressed game index. It lags behind local conditions even after moving indoors. */
export function updateBodyExposure(world: World, human: Human, climate: WeatherConditions, seconds: number,
  walking = human.activity === 'acting' && !!human.moveDirection): BodyExposure {
  const cave = shelteredCave(world, human)
  const hut = !cave && shelteredHut(world, human, human.id)
  const underRoof = !!cave || !!hut
  const cover = underRoof ? 1 : outdoorCover(world, human.x, human.y)
  const wind = (climate.windKph ?? 0) * (1 - cover)
  const cell = Math.floor(human.y) * world.width + Math.floor(human.x)
  const outdoors = localAirTemperature(world, cell, climate.temperature)
  const air = cave ? caveClimateTemperature(outdoors) : outdoors
  const humidity = (climate.relativeHumidity ?? (climate.weather === 'clear' ? 50 : 85)) / 100
  const boat = aboardCanoe(world, human.id)
  const aboard = boat && cell === Math.floor(boat.y) * world.width + Math.floor(boat.x)
  const wading = !aboard && isWadingAt(world, cell)
  const snow = underRoof ? 0 : snowDepthAt(world, cell)
  let change: number // Percentage points of body wetness per simulated second.
  if (wading) change = 18
  else if (!underRoof && climate.weather !== 'clear') change = (air <= SNOW_THRESHOLD_C ? 1.4 : 5) * (1 - cover)
  else change = -(0.8 + 0.12 * Math.max(0, air) + 0.055 * wind) * (1.45 - humidity)

  const before = human.wetness ?? 0
  const after = Math.max(0, Math.min(100, before + change * seconds))
  human.wetness = after
  const transition = change ? Math.min(seconds, Math.abs((after - before) / change)) : 0
  const meanWetness = after + (before - after) * 0.5 * (transition / seconds)
  const coldAir = Math.max(0, Math.min(1, (16 - air) / 22))
  const hotAir = Math.max(0, Math.min(1, (air - 18) / 15))
  const sunlight = climate.weather === 'clear' ? (1 - cover) * (1 + 6 * hotAir) : 0
  // Wind and a wet body amplify cold loss. Humid heat limits evaporative cooling.
  const windLoss = Math.min(1, wind / 36) * (5 * coldAir + 2 * hotAir)
  const wetLoss = meanWetness / 100 * (6 * coldAir + 4 * (1 - humidity))
  const clothing = human.hide ? 3.5 : 0
  const work = walking ? 2 : 0
  const warmth = flameWarmthAt(world, human)
  const exchange = air + sunlight + work + warmth + 5 * humidity * hotAir
    - windLoss - wetLoss - Math.min(4, snow / 5) - (wading ? 3 : 0)
  // Within reach of a fueled hearth the cold load stops accumulating, even in a winter storm.
  const ambientExchange = exchange < 12 && nearHearth(world, human) ? 12 : exchange
  const target = thermalTarget(ambientExchange + clothing)
  const previous = human.thermalLoad ?? 0
  const decay = Math.exp(-exchangeRate * seconds)
  human.thermalLoad = target + (previous - target) * decay
  const mean = target + (previous - target) * (1 - decay) / (exchangeRate * seconds)
  // A traveller warming up still spent part of this interval cold. Both needs can rise.
  const positiveMean = previous * human.thermalLoad < 0
    ? loadAbove(previous, human.thermalLoad, target, seconds, 0) / seconds : Math.max(0, mean)
  const heat = positiveMean / 100, cold = Math.max(0, positiveMean - mean) / 100
  const dose = loadAbove(previous, human.thermalLoad, target, seconds, THERMAL_STRAIN_DAMAGE) +
    loadAbove(-previous, -human.thermalLoad, -target, seconds, THERMAL_STRAIN_DAMAGE)
  const healthLoss = dose / (100 - THERMAL_STRAIN_DAMAGE) * maximumDailyThermalDamage / SECONDS_PER_DAY
  const restEfficiency = (1 - coldAir * (0.14 + 0.48 * meanWetness / 100 + 0.32 * Math.min(1, wind / 36))) * (1 - heat * 0.55)
  return { ambientExchange, retention: decay, restEfficiency, heat, cold, healthLoss }
}
