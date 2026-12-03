import { decayStep, decomposeMeat } from './organicDecay'
import { caveAt, shelteredCave, caveClimateTemperature } from './caves'
import { isFlooded } from './disasterTerrain'
import type { MaterialKind, MaterialObject } from '../types/materials'
import { SALT_SOLUBILITY_KG_PER_KG_WATER, type BrinePool } from '../types/chemistry'
import type { World } from '../types/simulation'
import { localAirTemperature, SNOW_THRESHOLD_C, snowDepthAt, type WeatherConditions } from './climate'
import { depositMaterial, materialPosition, materialShelterAt } from './materials'
import { canopyCoverAt } from './exposure'

const SALT_EPSILON = 1e-8
const CHAR_YIELD = 0.18
const HEAT_TO_CHAR = 5

export interface CompositionDescription {
  label: string
  formula?: string
  note?: string
}

/** Display approximations. The engine does not model every molecule in a natural material. */
export function describeComposition(object: MaterialObject): CompositionDescription[] {
  const materials: Record<MaterialKind, CompositionDescription> = {
    stone: { label: 'Roche', note: 'Mélange de minéraux, composition variable.' },
    branch: { label: 'Bois', note: 'Matière végétale contenant notamment du carbone, de l’hydrogène et de l’oxygène.' },
    fiber: { label: 'Fibres végétales', note: 'Mélange contenant notamment de la cellulose.' },
    bone: { label: 'Os', note: 'Mélange de matière organique et de minéraux riches en calcium.' },
    salt: { label: 'Sel', formula: 'NaCl', note: 'Sel simplifié en chlorure de sodium.' },
    charcoal: { label: 'Charbon de bois', note: 'Matière riche en carbone, composition variable.' },
    clay: { label: 'Argile', note: 'Mélange de minéraux argileux et d’impuretés.' },
    mineral: { label: 'Roche ferrugineuse', note: 'Roche contenant des minéraux riches en fer.' },
    meat: { label: 'Viande', note: 'Tissu animal composé notamment d’eau, de protéines et de lipides.' },
    hide: { label: 'Peau animale', note: 'Matière animale contenant notamment de l’eau et du collagène.' },
  }
  return [...new Set(object.parts.map(part => part.kind))].map(kind => materials[kind])
}

/** Fraction of salt in the water and its dissolved salt, from 0 to 1. */
export function brineConcentration(pool: BrinePool): number {
  const total = pool.waterKg + pool.dissolvedSaltKg
  return total > 0 ? pool.dissolvedSaltKg / total : 0
}

const isSea = (world: World, x: number, y: number) => {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return false
  const tile = world.tiles[y * world.width + x]
  return tile.biome === 'shallow_water' || tile.biome === 'deep_water'
}

function depositFirst(world: World, biome: 'sand' | 'rock', kind: 'clay' | 'mineral'): void {
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i]
    if (tile.biome !== biome || tile.island === null || tile.freshwater) continue
    const x = i % world.width, y = Math.floor(i / world.width)
    if (kind === 'clay' && ![[-1,0],[1,0],[0,-1],[0,1]].some(([dx, dy]) => {
      const neighbour = world.tiles[(y + dy) * world.width + x + dx]
      return x + dx >= 0 && x + dx < world.width && y + dy >= 0 &&
        y + dy < world.height && Boolean(neighbour?.freshwater)
    })) continue
    depositMaterial(world, kind, { x: x + 0.5, y: y + 0.5 }, kind === 'clay' ? 3 : 4, `terrain-${i}`)
    return
  }
}

/** Establish naturally occurring coast pools and small finite deposits exactly once. */
export function initializeChemistry(world: World): void {
  if (world.brinePools !== undefined) return
  const pools: BrinePool[] = []
  const islands = new Set<string>()
  for (let i = 0; i < world.tiles.length && pools.length < 3; i++) {
    const tile = world.tiles[i]
    if (tile.biome !== 'sand' || !tile.island || tile.freshwater || islands.has(tile.island)) continue
    const x = i % world.width, y = Math.floor(i / world.width)
    if (!isSea(world, x - 1, y) && !isSea(world, x + 1, y) &&
        !isSea(world, x, y - 1) && !isSea(world, x, y + 1)) continue
    pools.push({ id: `brine-${pools.length + 1}`, x: x + 0.5, y: y + 0.5,
      waterKg: 20, dissolvedSaltKg: 0.7, capacityKg: 30 })
    islands.add(tile.island)
  }
  world.brinePools = pools
  depositFirst(world, 'sand', 'clay')
  depositFirst(world, 'rock', 'mineral')
}

/** Crystals only dissolve if water reaches an object lying in the pool's cell. */
function dissolveCrystals(world: World, pool: BrinePool): void {
  let space = Math.max(0, pool.waterKg * SALT_SOLUBILITY_KG_PER_KG_WATER - pool.dissolvedSaltKg)
  if (space <= SALT_EPSILON) return
  const objects = world.objects ?? []
  for (let i = objects.length - 1; i >= 0; i--) {
    const object = objects[i]
    if (object.location.kind !== 'ground' || Math.floor(object.location.x) !== Math.floor(pool.x) ||
        Math.floor(object.location.y) !== Math.floor(pool.y)) continue
    for (let j = object.parts.length - 1; j >= 0; j--) {
      const part = object.parts[j]
      if (part.kind !== 'salt') continue
      const amount = Math.min(space, part.mass)
      part.mass -= amount
      pool.dissolvedSaltKg += amount
      space -= amount
      if (part.mass <= 0) object.parts.splice(j, 1)
      if (space <= SALT_EPSILON) break
    }
    if (!object.parts.length) objects.splice(i, 1)
    else object.id = object.parts[0].id
    if (space <= SALT_EPSILON) break
  }
}

function crystallize(world: World, pool: BrinePool): void {
  let amount = Math.max(0, pool.dissolvedSaltKg - pool.waterKg * SALT_SOLUBILITY_KG_PER_KG_WATER)
  if (amount <= SALT_EPSILON) return
  const existing = world.objects?.find(object => object.location.kind === 'ground' &&
    Math.floor(object.location.x) === Math.floor(pool.x) && Math.floor(object.location.y) === Math.floor(pool.y) &&
    object.parts.length === 1 && object.parts[0].kind === 'salt' &&
    object.parts[0].sourceId === pool.id && object.parts[0].mass < 50)
  if (existing) {
    const increment = Math.min(amount, 50 - existing.parts[0].mass)
    existing.parts[0].mass += increment
    pool.dissolvedSaltKg -= increment
    amount -= increment
  }
  if (amount <= SALT_EPSILON) return
  if (depositMaterial(world, 'salt', pool, amount, pool.id)) pool.dissolvedSaltKg -= amount
}

/** Stable, deterministic mass transfers; vapour and released smoke leave the local material. */
export function updateChemistry(world: World, seconds: number, weather: WeatherConditions): void {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  initializeChemistry(world)
  // At equal temperature and wind, dry air can take up more water vapour.
  const drying = 1.5 - (weather.relativeHumidity ?? 50) / 100
  for (const pool of world.brinePools ?? []) {
    const cell = Math.floor(pool.y) * world.width + Math.floor(pool.x)
    const temperature = localAirTemperature(world, cell, weather.temperature)
    const rain = weather.weather !== 'clear' && temperature > SNOW_THRESHOLD_C
    const inflow = (rain ? 0.4 : 0) + (world.tiles[cell]?.freshwater === 'spring' ? 0.4 : 0)
    const waterWithInflow = pool.waterKg + inflow * seconds
    const overflow = Math.max(0, waterWithInflow - pool.capacityKg)
    if (overflow > 0) {
      const saltInRunoff = pool.dissolvedSaltKg * overflow / waterWithInflow
      pool.dissolvedSaltKg -= saltInRunoff
      pool.runoffSaltKg = (pool.runoffSaltKg ?? 0) + saltInRunoff
    }
    pool.waterKg = Math.min(pool.capacityKg, waterWithInflow)
    if (weather.weather === 'clear') {
      pool.waterKg = Math.max(0, pool.waterKg - (0.08 + Math.max(0, temperature) * 0.004) * drying * seconds)
    }
    dissolveCrystals(world, pool)
    crystallize(world, pool)
  }
  if (!world.objects?.length) return
  const heat = new Map(world.fires?.map(fire => [fire.cell, fire.intensity]) ?? [])
  const decay = decayStep(seconds, weather.temperature)
  for (let i = 0; i < world.objects.length;) {
    const object = world.objects[i]
    decomposeMeat(object, decay)
    if (!object.parts.length) {
      world.objects.splice(i, 1)
      continue
    }
    i++
    const position = materialPosition(world, object)
    if (!position) continue
    const x = Math.floor(position.x), y = Math.floor(position.y)
    const cell = y * world.width + x
    const tile = world.tiles[cell]
    const location = object.location
    const cave = location.kind === 'ground' ? caveAt(world, position.x, position.y)
      : shelteredCave(world, { ...position, id: location.humanId })
    const outside = localAirTemperature(world, cell, weather.temperature)
    const temperature = cave ? caveClimateTemperature(outside) : outside
    const inPool = object.location.kind === 'ground' && (world.brinePools ?? []).some(pool =>
      pool.waterKg > 0 && Math.floor(pool.x) === x && Math.floor(pool.y) === y)
    const immersed = inPool || isFlooded(world, cell) || (tile && (tile.biome === 'shallow_water' || tile.biome === 'deep_water' ||
      tile.freshwater === 'river' || tile.freshwater === 'lake'))
    let change: number
    if (immersed) change = 0.18
    else if (!cave && (weather.weather === 'rain' || weather.weather === 'snow')) {
      const canopy = canopyCoverAt(world, position.x, position.y)
      const shelter = materialShelterAt(world, position.x, position.y, object)
      const cover = 1 - (1 - canopy) * (1 - shelter)
      change = (temperature > SNOW_THRESHOLD_C ? 0.05 : 0.014) * (1 - cover)
    } else if (!cave && object.location.kind === 'ground' && temperature > 0 && snowDepthAt(world, cell) > 0) {
      change = 0.02 // Liquid meltwater reaches material in contact with the snowpack.
    } else change = -(0.008 + 0.0012 * Math.max(0, temperature) + 0.00055 * (cave ? 0 : weather.windKph ?? 0)) * drying
    object.wetness = Math.max(0, Math.min(1, object.wetness + change * seconds))
    if (object.location.kind !== 'ground') continue
    const intensity = heat.get(cell) ?? 0
    if (!intensity || object.wetness >= 0.7) continue
    for (const part of object.parts) {
      if (part.kind !== 'branch' || part.lit) continue
      part.heatExposure = Math.min(HEAT_TO_CHAR, (part.heatExposure ?? 0) + seconds * intensity)
      if (part.heatExposure < HEAT_TO_CHAR) continue
      const originalMass = part.mass
      part.kind = 'charcoal'
      delete part.woodForm
      if (object.location.tool === 'barkGuard') delete object.location.tool
      delete object.implement
      part.mass *= CHAR_YIELD
      delete part.heatExposure
      world.emittedMatterKg = (world.emittedMatterKg ?? 0) + originalMass - part.mass
    }
  }
}
