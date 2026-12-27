import { newCalendar } from './time'
import { humanSex } from './humanSex'
import { initializeChemistry } from './chemistry'
import { initializeIslandPlants } from './islandPlants'
import type {
  Animal,
  Human,
  Island,
  Position,
  Resource,
  Tile,
  World,
} from '../types/simulation'
import { SeededRandom } from './random'
import { initializeNativePines } from './forest'
import { initializeMaterials } from './materials'
import { emptyKnowledge } from './systems/physiologySystem'
import { HYDRATION, PHYSIOLOGY } from './constants'
import { isExposedGround } from './groundSurface'
import { initializeHydrology, initializeIsletStreams } from './hydrology'
import { emptyWaterKnowledge } from './brain/waterKnowledge'
import { inAnimalHabitat } from './fauna'
import { isPredatorSpecies } from '../types/simulation'
import { crossesLand, maturityAge } from './animalSociety'

const WIDTH = 240
const HEIGHT = 154
const TAU = 2 * Math.PI
const SHELF_DEPTH = 0.15
const DEPTH_SCALE = 36
const MAX_COAST_RADIUS = 1 + 0.115 + 0.077 + 0.045 + 0.023 + 0.012
type Random = () => number

interface Landform extends Island {
  radiusX: number
  radiusY: number
  rotation: number
  phases: number[]
}

function makeLandforms(random: Random): Landform[] {
  const layout: Array<Island & { radiusX: number; radiusY: number; rotation: number }> = [
    { id: 'main', name: 'Île d’Auréa', x: 120, y: 78, radiusX: 60, radiusY: 46, rotation: -0.18 },
    { id: 'northwest', name: 'Îlot des Brumes', x: 46, y: 34, radiusX: 16, radiusY: 12, rotation: 0.4 },
    { id: 'southeast', name: 'Îlot du Levant', x: 198, y: 117, radiusX: 17, radiusY: 13, rotation: -0.32 },
  ]

  const islands = layout.map((island) => ({
    ...island,
    x: island.x + (random() - 0.5) * 3,
    y: island.y + (random() - 0.5) * 3,
    rotation: island.rotation + (random() - 0.5) * 0.24,
    phases: Array.from({ length: 5 }, () => random() * TAU),
  }))
  const main = islands[0]
  for (const islet of islands.slice(1)) {
    const dx = islet.x - main.x
    const dy = islet.y - main.y
    const bearing = Math.atan2(dy, dx)
    // Project both maximum tidal shelves onto the line of centres. The remaining
    // channel is deep enough to separate the islands even with diagonal tile movement.
    const shelfExtent = (island: Landform) => {
      const angle = bearing - island.rotation
      const ellipseExtent = Math.hypot(island.radiusX * Math.cos(angle), island.radiusY * Math.sin(angle))
      return ellipseExtent * (MAX_COAST_RADIUS + SHELF_DEPTH * DEPTH_SCALE / island.radiusY)
    }
    const separation = Math.max(Math.hypot(dx, dy), shelfExtent(main) + shelfExtent(islet) + 3)
    islet.x = main.x + Math.cos(bearing) * separation
    islet.y = main.y + Math.sin(bearing) * separation
  }
  return islands
}

function smoothStep(t: number): number {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}

// Lattice value noise gives neighbouring tiles related vegetation and relief.
function field(x: number, y: number, seed: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const sample = (sx: number, sy: number) => {
    let bits = Math.imul(sx, 0x27d4eb2d) ^ Math.imul(sy, 0x165667b1) ^ seed
    bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
    return ((bits ^ (bits >>> 13)) >>> 0) / 4294967296
  }
  const tx = smoothStep(x - ix)
  const ty = smoothStep(y - iy)
  const north = sample(ix, iy) * (1 - tx) + sample(ix + 1, iy) * tx
  const south = sample(ix, iy + 1) * (1 - tx) + sample(ix + 1, iy + 1) * tx
  return north * (1 - ty) + south * ty
}

function terrainAt(x: number, y: number, islands: Landform[], seed: number): Tile {
  let coastDistance = -Infinity
  let nearest = islands[0]
  let localX = 0
  let localY = 0

  for (const island of islands) {
    const dx = x - island.x
    const dy = y - island.y
    const cos = Math.cos(island.rotation)
    const sin = Math.sin(island.rotation)
    const nx = (dx * cos + dy * sin) / island.radiusX
    const ny = (-dx * sin + dy * cos) / island.radiusY
    const angle = Math.atan2(ny, nx)
    const p = island.phases
    // A positive radial profile keeps each landmass connected while cutting bays into its coast.
    const bay = 0.22 * Math.max(0, Math.cos(angle - p[4])) ** 18
    const radius = 1 + 0.115 * Math.cos(3 * angle + p[0])
      + 0.077 * Math.sin(5 * angle + p[1]) + 0.045 * Math.cos(9 * angle + p[2])
      + 0.023 * Math.sin(14 * angle + p[3]) + 0.012 * Math.sin(23 * angle - p[1]) - bay
    const distance = (radius - Math.hypot(nx, ny)) * island.radiusY
    if (distance > coastDistance) {
      coastDistance = distance
      nearest = island
      localX = nx
      localY = ny
    }
  }

  if (coastDistance < 0) {
    const elevation = Math.max(-1, coastDistance / DEPTH_SCALE)
    return { biome: elevation < -SHELF_DEPTH ? 'deep_water' : 'shallow_water', elevation, island: null }
  }

  // An inland ridge breaks into peaks; its foothills fade before reaching the sand.
  const upland = Math.exp(-(((localX + 0.04) / 0.75) ** 2 + ((localY + 0.22 + localX * 0.35) / 0.28) ** 2))
  const crags = 0.4 + 0.6 * field(x / 10, y / 8, seed + 1)
  const lowland = 0.23 * (1 - Math.exp(-coastDistance / 8)) + 0.13 * (1 - Math.exp(-coastDistance / 21))
  const elevation = Math.min(1, lowland + 0.66 * upland * crags * smoothStep(coastDistance / 12))
  const moisture = 0.7 * field(x / 22, y / 17, seed + 2) + 0.3 * field(x / 7, y / 7, seed + 3)
  let biome: Tile['biome'] = 'grass'
  if (elevation < 0.055) biome = 'sand'
  else if (elevation > 0.62) biome = 'rock'
  else if (elevation > 0.13 && moisture > 0.53) biome = 'forest'
  return { biome, elevation, island: nearest.id }
}

export function createFounder(id: string, name: string, position: Position, random: Random): Human {
  const trait = () => Math.round((PHYSIOLOGY.minTrait + random() * (PHYSIOLOGY.maxTrait - PHYSIOLOGY.minTrait)) * 1000) / 1000
  return {
    id, name, kind: 'human', sex: humanSex({ id }), x: position.x, y: position.y,
    age: PHYSIOLOGY.adultAge + Math.floor(random() * 12),
    health: 100, energy: 95, hunger: 20, thirst: HYDRATION.initialThirst,
    dna: { speed: trait(), curiosity: trait(), caution: trait(), strength: trait(), sociability: trait() },
    generation: 1, parentIds: null,
    knowledge: emptyKnowledge(), waterKnowledge: emptyWaterKnowledge(),
    spatialMemory: [], logs: [], reproductionCooldown: 0, slowRemaining: 0,
  }
}

export function generateWorld(
  seed = Math.floor(Math.random() * 4294967296),
  layout: 'landscape' | 'portrait' = 'landscape',
  startDay = 1,
): World {
  const worldSeed = seed >>> 0
  const generator = new SeededRandom(worldSeed)
  const random = generator.next
  const landforms = makeLandforms(random)
  const portrait = layout === 'portrait'
  const width = portrait ? HEIGHT : WIDTH
  const height = portrait ? WIDTH : HEIGHT
  const tiles = new Array<Tile>(width * height)
  const habitable: Position[] = []
  // Generate the same archipelago for a seed, then express it in the chosen axes.
  const orient = ({ x, y }: Position): Position => portrait ? { x: y, y: x } : { x, y }

  for (let row = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++) {
      const x = col + 0.5
      const y = row + 0.5
      const tile = terrainAt(x, y, landforms, worldSeed)
      tiles[portrait ? col * width + row : row * width + col] = tile
      if (tile.island === 'main' && (tile.biome === 'grass' || tile.biome === 'forest')) {
        habitable.push({ x, y })
      }
    }
  }

  // Choose the nearest free habitable tile to each anchor, even when a seed shifts the ridge.
  const occupied: Position[] = []
  const main = landforms[0]
  function closestFreeLand(targetX: number, targetY: number, dryWorld?: World): Position {
    let best: Position | undefined
    let score = Infinity
    for (const point of habitable) {
      const dist = (point.x - targetX) ** 2 + (point.y - targetY) ** 2
      if (dist >= score) continue
      if (dryWorld) {
        const site = orient(point)
        if (!isExposedGround(dryWorld, Math.floor(site.y) * width + Math.floor(site.x))) continue
      }
      if (occupied.some((used) => (point.x - used.x) ** 2 + (point.y - used.y) ** 2 < 13)) continue
      best = point
      score = dist
    }
    if (!best) throw new Error('Aucune case disponible sur l’île principale.')
    occupied.push(best)
    return orient(best)
  }

  function place(fractionX: number, fractionY: number): Position {
    return closestFreeLand(main.x + main.radiusX * fractionX + (random() - 0.5) * 3,
      main.y + main.radiusY * fractionY + (random() - 0.5) * 3)
  }

  const humans = [
    createFounder('human-1', 'Kael', place(-0.32, 0.15), random),
    createFounder('human-2', 'Naïa', place(0.12, 0.32), random),
    createFounder('human-3', 'Ayo', place(-0.05, -0.15), random),
  ]
  const animals: Animal[] = [
    { id: 'animal-1', kind: 'prey', species: 'deer', ...place(-0.56, -0.2) },
    { id: 'animal-2', kind: 'prey', species: 'deer', ...place(0.46, 0.11) },
    { id: 'animal-3', kind: 'prey', species: 'rabbit', ...place(-0.2, 0.54) },
    { id: 'animal-4', kind: 'prey', species: 'rabbit', ...place(0.28, -0.52) },
    { id: 'animal-5', kind: 'predator', species: 'wolf', ...place(0.68, -0.31) },
  ]
  const resources: Resource[] = []
  for (let i = 0; i < 15; i++) {
    const angle = (i + random() * 0.45) * 2.399963229728653
    const radius = 0.23 + 0.55 * Math.sqrt((i + 0.5) / 15)
    resources.push({
      id: `resource-${i + 1}`,
      kind: i % 3 === 1 ? 'berry_toxic' : 'berry_safe',
      ...place(Math.cos(angle) * radius, Math.sin(angle) * radius),
      regrowthRemaining: 0,
    })
  }

  const world: World = {
    seed: worldSeed, width, height, tiles,
    islands: landforms.map((island) => ({ id: island.id, name: island.name, ...orient(island) })),
    humans, animals, resources, elapsedSeconds: 0, calendar: newCalendar(startDay),
    maxGeneration: 1, nextHumanId: humans.length + 1, nextAnimalId: animals.length + 1,
    nextResourceId: resources.length + 1, randomState: generator.state,
  }
  initializeHydrology(world)
  initializeIsletStreams(world)
  // Older map anchors predate the watershed. Place terrestrial founders on its banks.
  const exposed = (point: Position) => isExposedGround(world, Math.floor(point.y) * width + Math.floor(point.x))
  for (const founder of [...humans, ...animals]) {
    if (exposed(founder)) continue
    const anchor = orient(founder)
    const previous = occupied.findIndex(point => point.x === anchor.x && point.y === anchor.y)
    if (previous >= 0) occupied.splice(previous, 1)
    Object.assign(founder, closestFreeLand(anchor.x, anchor.y, world))
  }
  // Extend the historical founder groups after generating terrain, water and resources. A
  // separate stream keeps old map coordinates and the simulation's initial RNG unchanged.
  const herds = new SeededRandom(worldSeed ^ 0x7d348ec1)
  const anchors = [...animals]
  for (const founder of anchors) {
    const phase = herds.next() * TAU
    const maturity = maturityAge(founder.species)
    founder.age = maturity + herds.next() * maturity
    founder.reproductionCooldown = 2 + herds.next() * 5
    for (let k = 0; k < 3; k++) {
      const angle = phase + k * TAU / 3
      let point: Position = { x: founder.x, y: founder.y }
      for (const distance of [2.4, 1.65, 0.35]) {
        const offset = orient({ x: Math.cos(angle) * distance, y: Math.sin(angle) * distance })
        const candidate = { x: founder.x + offset.x, y: founder.y + offset.y }
        if (!exposed(candidate) || !crossesLand(world, founder, candidate, 'main')) continue
        point = candidate
        break
      }
      const start = {
        id: `animal-${animals.length + 1}`, ...point, age: maturity + herds.next() * maturity,
        reproductionCooldown: 2 + herds.next() * 9,
      }
      animals.push(isPredatorSpecies(founder.species) ? { ...start, kind: 'predator', species: founder.species }
        : { ...start, kind: 'prey', species: founder.species })
    }
  }
  // Enumerate in landscape order so portrait worlds are exact transpositions.
  for (const species of ['ibex', 'beaver', 'fox'] as const) {
    const sites: Position[] = []
    for (let row = 0; row < HEIGHT; row++) {
      for (let col = 0; col < WIDTH; col++) {
        const point = orient({ x: col + 0.5, y: row + 0.5 })
        const tile = tiles[Math.floor(point.y) * width + Math.floor(point.x)]
        if (tile.island === 'main' && exposed(point) && inAnimalHabitat(world, species, point.x, point.y)) sites.push(point)
      }
    }
    if (!sites.length) continue
    const centre = sites[Math.floor(herds.next() * sites.length)]
    const local = sites.filter(point => Math.hypot(point.x - centre.x, point.y - centre.y) <= 5 && crossesLand(world, centre, point, 'main'))
    const n = Math.min(local.length, species === 'fox' ? 2 : 4)
    for (let i = 0; i < n; i++) {
      const index = Math.floor(herds.next() * local.length)
      const [point] = local.splice(index, 1)
      const age = maturityAge(species) * (1 + herds.next())
      const founder = { ...point, id: `animal-${animals.length + 1}`, age, reproductionCooldown: 2 + herds.next() * 5 }
      animals.push(species === 'fox' ? { ...founder, species, kind: 'predator' } : { ...founder, species, kind: 'prey' })
    }
  }
  world.nextAnimalId = animals.length + 1
  initializeNativePines(world)
  initializeMaterials(world)
  initializeChemistry(world)
  initializeIslandPlants(world, layout)
  return world
}
