import type { RefugeMemory } from './brain/refugeMemory'
import { SECONDS_PER_DAY } from './worldUnits'
import { canEnterCave, caveAt, caveClimateTemperature, shelteredCave, worldCaves } from './caves'
import { HEARTH_BURN_KG_PER_SECOND, HEARTH_WARM_RADIUS, nearHearth, torchHeatAt } from './hearth'
import type { CampCookingView } from './illumination/campCooking'
import { isImmersedGround } from './groundSurface'
import type { MaterialObject } from '../types/materials'
import type { Human, Position, World } from '../types/simulation'
import { climateOf, localAirTemperature, snowDepthAt, SNOW_THRESHOLD_C, type WeatherConditions } from './climate'
import { forestTrees, hasMatureCrown, type ForestTree } from './forest'
import { materialPosition, materialShelterAt } from './materials'
import { radiantHeat, type FireHeat } from './fireHeat'
import { canEnterHut, shelteredHut } from './hutStructure'
import { aboardCanoe } from './illumination/canoes'
import { DECISION_SECONDS } from './constants'
import { canSeeAcrossRelief } from './sight'
import { breatheCaveAir, caveSmokeAt } from './caveSmoke'
import { SIGHT_RADIUS } from './systems/perceptionIndex'
import { sleepEnergyRate } from './humanMetabolism'
import { MAX_THERMAL_DAMAGE_PER_SECOND, THERMAL_STRAIN_DAMAGE } from './vitals'

export { MAX_THERMAL_DAMAGE_PER_SECOND, THERMAL_STRAIN_DAMAGE }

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
export function coverAt(world: World, x: number, y: number, occupant?: { id: string }, exclude?: MaterialObject): number {
  const cave = occupant ? shelteredCave(world, { x, y, id: occupant.id }) : caveAt(world, x, y)
  if (cave || shelteredHut(world, { x, y }, occupant?.id)) return 1
  return outdoorCover(world, x, y, exclude)
}

function outdoorCover(world: World, x: number, y: number, exclude?: MaterialObject): number {
  const canopy = canopyCoverAt(world, x, y)
  const shelter = materialShelterAt(world, x, y, exclude)
  return 1 - (1 - canopy) * (1 - shelter)
}

const exchangeRate = 18 / SECONDS_PER_DAY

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
  /** Upper bound for an observed, fuel-limited heat source, including the walk. */
  warmthSeconds?: number
  energyGain: number
  healthSaved: number
  immediateHealthSaved?: number
  /** Does staying here actually bring the body back below the damage threshold? */
  relievesStrain?: boolean
  improvesStrain?: boolean
  sleepRate: number
  /** Estimated load under the perceived conditions, independent of how cold the visitor already is. */
  equilibrium?: number
  protected?: boolean
  smokeRate?: number
}

export interface RestObservation {
  sleepRate: number
  damageRate: number
  relievesStrain: boolean
  equilibrium?: number
  travelEquilibrium?: number
  protected?: boolean
  smokeRate?: number
}

export const restHorizon = 15 * DECISION_SECONDS

/** Identical heat exchange and threshold crossings for the body and its forecast. */
export function thermalInterval(previous: number, target: number, seconds: number) {
  if (seconds <= 0) return { end: previous, heat: 0, cold: 0, healthLoss: 0, decay: 1 }
  const decay = Math.exp(-exchangeRate * seconds)
  const end = target + (previous - target) * decay
  const mean = target + (previous - target) * (1 - decay) / (exchangeRate * seconds)
  const positiveMean = previous * end < 0
    ? loadAbove(previous, end, target, seconds, 0) / seconds : Math.max(0, mean)
  const heat = positiveMean / 100, cold = Math.max(0, positiveMean - mean) / 100
  const dose = loadAbove(previous, end, target, seconds, THERMAL_STRAIN_DAMAGE) +
    loadAbove(-previous, -end, -target, seconds, THERMAL_STRAIN_DAMAGE)
  const healthLoss = dose / (100 - THERMAL_STRAIN_DAMAGE) * MAX_THERMAL_DAMAGE_PER_SECOND
  return { end, heat, cold, healthLoss, decay }
}

export function hazardAtRefuge(world: World, human: Human, spot: Position): RefugeMemory['issue'] {
  const cell = Math.floor(spot.y) * world.width + Math.floor(spot.x)
  if (isImmersedGround(world, cell)) return 'flood'
  if (world.fires?.some(f => f.cell === cell && f.fuel > 0 && f.intensity > 0)) return 'fire'
  if (!canEnterCave(world, human, spot) || !canEnterHut(world, human, spot)) return 'occupied'
  if (caveSmokeAt(world, spot.x, spot.y) > 0.14) return 'smoke'
}

/** Compare staying exposed with a nearby visible place to rest under the current weather. */
export function observeRestSites(world: World, human: Human, directions: readonly Position[], camp?: CampCookingView) {
  const strain = Math.abs(human.thermalLoad ?? 0)
  if (strain < 18 && !human.illuminationMind?.suspended && human.activity !== 'sleeping') return
  const climate = climateOf(world)
  const interval = restHorizon
  const protectedAt = (point: Position) => !!shelteredCave(world, { id: human.id, x: point.x, y: point.y }) ||
    !!shelteredHut(world, point, human.id) || nearHearth(world, point)
  function rest(point: Position, duration = interval) {
    const body: Human = { ...human, x: point.x, y: point.y, activity: 'sleeping', moveDirection: undefined }
    const exposure = updateBodyExposure(world, body, climate, duration)
    const smoke = breatheCaveAir(world, body, duration)
    const healthLoss = exposure.healthLoss + smoke
    const sleepRate = sleepEnergyRate(body, exposure.restEfficiency)
    return { healthLoss, sleepRate, gain: Math.min(100 - body.energy, duration * sleepRate), smokeRate: smoke / duration,
      equilibrium: thermalTarget(exposure.ambientExchange + insulation(body)),
      relievesStrain: Math.abs(body.thermalLoad ?? 0) < THERMAL_STRAIN_DAMAGE,
      improvesStrain: Math.abs(body.thermalLoad ?? 0) + 1 < Math.abs(human.thermalLoad ?? 0) }
  }
  const current = rest(human)
  const protectedHere = protectedAt(human)
  if (strain < 18 && !protectedHere) return
  const walking = updateBodyExposure(world, { ...human }, climate, interval, true)
  const travelEquilibrium = thermalTarget(walking.ambientExchange + insulation(human))
  let immediateLoss: number | undefined
  const sites: RestSite[] = []
  function consider(point: Position) {
    const distance = Math.hypot(point.x - human.x, point.y - human.y)
    if (distance < 0.1 || distance > SIGHT_RADIUS || !canSeeAcrossRelief(world, human, point) ||
        hazardAtRefuge(world, human, point)) return
    if (sites.some(site => site.x === point.x && site.y === point.y)) return
    const alternative = rest(point)
    const energyGain = alternative.gain - current.gain
    const healthSaved = current.healthLoss - alternative.healthLoss
    // A longer walk will be priced using the route the traveller can actually follow.
    if (healthSaved < 0 || (energyGain <= 0 && healthSaved === 0)) return
    const immediateHealthSaved = healthSaved <= 0 ? 0 :
      (immediateLoss ??= rest(human, DECISION_SECONDS).healthLoss) - rest(point, DECISION_SECONDS).healthLoss
    const warmthSeconds = camp && !shelteredCave(world, { id: human.id, x: point.x, y: point.y }) && !shelteredHut(world, point, human.id)
      ? remainingWarmth(camp, point) : undefined
    sites.push({ x: point.x, y: point.y, energyGain, healthSaved, immediateHealthSaved, sleepRate: alternative.sleepRate,
      ...(warmthSeconds !== undefined && { warmthSeconds }),
      equilibrium: alternative.equilibrium, protected: protectedAt(point), smokeRate: alternative.smokeRate,
      relievesStrain: alternative.relievesStrain, improvesStrain: alternative.improvesStrain })
  }
  if (strain >= THERMAL_STRAIN_DAMAGE) {
    for (const step of directions) consider({ x: human.x + step.x, y: human.y + step.y })
  }
  for (const remembered of human.refuges ?? []) if (!remembered.issue) consider(remembered)
  for (const cave of worldCaves(world)) consider(cave)
  for (const hut of world.huts ?? []) consider(hut)
  // The cooking observation has already checked sight, water and the burning
  // cell. The same safe margins are available to a tired or hungry traveller.
  if ((human.thermalLoad ?? 0) <= -18 && camp) {
    for (const site of camp.sites) if (site.fire?.hearth) for (const margin of site.margin) consider(margin)
  }
  return { restSites: sites.length ? sites : undefined,
    restHere: { sleepRate: current.sleepRate, damageRate: current.healthLoss / interval, relievesStrain: current.relievesStrain,
      protected: protectedHere, equilibrium: current.equilibrium, travelEquilibrium, smokeRate: current.smokeRate } }
}

function remainingWarmth(camp: CampCookingView, point: Position): number | undefined {
  let seconds = 0
  for (const site of camp.sites) {
    if (site.fire?.hearth && Math.hypot(site.x - point.x, site.y - point.y) <= HEARTH_WARM_RADIUS) {
      seconds = Math.max(seconds, site.fire.fuel / HEARTH_BURN_KG_PER_SECOND)
    }
  }
  return seconds || undefined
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
    return { anticipatedRelief: { direction, waypoint: { x: human.x + direction.x, y: human.y + direction.y },
      improvesStrain: best + 1 < Math.abs(human.thermalLoad ?? 0), score: (current - best) / 20 } }
  }
  if (Math.abs(human.thermalLoad ?? 0) - current > 1 && worst - current > 1) return { recoveringInPlace: true as const }
}

/** Radiant warmth shared by all bodies; flame contact is resolved separately. */
export function flameWarmthAt(world: World, spot: Position & { id?: string }, fire?: FireHeat | null, seconds = fire?.dt ?? 0, from = 0): number {
  const cell = Math.floor(spot.y) * world.width + Math.floor(spot.x)
  if (fire === undefined) return radiantHeat(world, cell) + 12 * torchHeatAt(world, spot)
  if (!fire || seconds <= 0) return 0
  const ground: Warmth[] = [], torches: Warmth[] = []
  const col = cell % world.width, row = Math.floor(cell / world.width)
  if (fire.cells.size) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = col + dx, y = row + dy
      if (x < 0 || y < 0 || x >= world.width || y >= world.height) continue
      const flame = fire.cells.get(y * world.width + x)
      if (flame && flame.duration > from) ground.push({
        seconds: Math.min(seconds, flame.duration - from), strength: 27 * flame.intensity / (1 + dx * dx + dy * dy),
      })
    }
  }
  for (const tip of fire.tips) {
    if (tip.duration <= from) continue
    const position = materialPosition(world, tip.object) ?? tip
    const strength = spot.id && spot.id === tip.carrier ? 12 : 12 * (1 - Math.hypot(position.x - spot.x, position.y - spot.y) / 1.65)
    if (strength > 0) torches.push({ seconds: Math.min(seconds, tip.duration - from), strength })
  }
  return (highestWarmth(ground) + highestWarmth(torches)) / seconds
}

interface Warmth { seconds: number; strength: number }

/** Use the strongest exposure on each interval, including after a stronger flame goes out. */
function highestWarmth(sources: Warmth[]): number {
  let seconds = 0, dose = 0
  for (const source of sources.sort((a, b) => b.strength - a.strength)) {
    if (source.seconds <= seconds) continue
    dose += (source.seconds - seconds) * source.strength
    seconds = source.seconds
  }
  return dose
}

function hearthWarmSeconds(world: World, point: Position, fire: FireHeat | null | undefined, seconds: number, from: number): number {
  if (fire === undefined) return nearHearth(world, point) ? seconds : 0
  let duration = 0
  if (fire) for (const [cell, flame] of fire.cells) {
    if (flame.source === 'hearth' && (cell % world.width + 0.5 - point.x) ** 2 +
        (Math.floor(cell / world.width) + 0.5 - point.y) ** 2 <= HEARTH_WARM_RADIUS ** 2) duration = Math.max(duration, flame.duration - from)
  }
  return Math.min(seconds, duration)
}

export function isWadingAt(world: World, cell: number): boolean {
  return isImmersedGround(world, cell)
}

export function thermalTarget(exchange: number): number {
  return Math.max(-100, Math.min(100, 4.5 * Math.max(0, exchange - 28) - 3.1 * Math.max(0, 12 - exchange)))
}

const insulation = (human: Human): number => human.hide ? 3.5 : 0

/** The load is a compressed game index. It lags behind local conditions even after moving indoors. */
export function updateBodyExposure(world: World, human: Human, climate: WeatherConditions, seconds: number,
  walking = human.activity === 'acting' && !!human.moveDirection, fire?: FireHeat | null, from = 0): BodyExposure {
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
  const clothing = insulation(human)
  const work = walking ? 2 : 0
  const warmth = flameWarmthAt(world, human, fire, seconds, from)
  const exchange = air + sunlight + work + 5 * humidity * hotAir
    - windLoss - wetLoss - Math.min(4, snow / 5) - (wading ? 3 : 0)
  // The hearth prevents further cold load only while its flame is actually present.
  const warmSeconds = exchange < 12 ? hearthWarmSeconds(world, human, fire, seconds, from) : 0
  const hearthWarmth = warmSeconds === seconds ? warmth : warmSeconds > 0 ? flameWarmthAt(world, human, fire, warmSeconds, from) : 0
  const ambientExchange = exchange + warmth + Math.max(0, 12 - exchange - hearthWarmth) * warmSeconds / seconds
  const target = thermalTarget(ambientExchange + clothing)
  const previous = human.thermalLoad ?? 0
  const { end, heat, cold, healthLoss, decay } = thermalInterval(previous, target, seconds)
  human.thermalLoad = end
  const restEfficiency = (1 - coldAir * (0.14 + 0.48 * meanWetness / 100 + 0.32 * Math.min(1, wind / 36))) * (1 - heat * 0.55)
  return { ambientExchange, retention: decay, restEfficiency, heat, cold, healthLoss }
}
