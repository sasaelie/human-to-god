import { applyInjury } from '../bodyHealth'
import type { BerryKind, Human, IslandId, Position, Resource, Tile, World } from '../../types/simulation'
import { climateOf, SEASON_SECONDS, supportsFiberGrowth, type Climate } from '../climate'
import { CONTACT_LIMIT, RESOURCES } from '../constants'
import { cellAt } from '../disasterTerrain'
import { nextSerial } from '../entityIds'
import { archiveDeath, individualLabel } from '../family'
import { isBurned } from '../burnScars'
import { isExposedGround } from '../hydrology'
import { recordIslandEvent } from '../islandJournal'
import { remainingSeconds } from '../time'
import { traversableFraction } from '../terrainMovement'

export const SHRUB_FIBER_CAPACITY_KG = 0.18
export const SHRUB_STRESS_SECONDS = 18
const stressRange = 8
const pollenInterval = 12
const pollenRest = 120
const pollenRange = 12
const seedDelay = 20
const firstFruitDelay = 60

export function plantGrowth(plant: Resource, elapsed: number): number {
  return plant.germinatesAt === undefined ? 1 : Math.max(0, Math.min(1, (elapsed - plant.germinatesAt) / firstFruitDelay))
}

export function plantStage(plant: Resource, elapsed: number): 'seed' | 'sapling' | 'ripe' | 'regrowing' {
  if (plant.germinatesAt !== undefined && elapsed + 1e-8 < plant.germinatesAt) return 'seed'
  if (plantGrowth(plant, elapsed + 1e-8) < 1) return 'sapling'
  return plant.regrowthRemaining === 0 ? 'ripe' : 'regrowing'
}

/** A ripe portion is accessible only while its shrub stands on dry, unburned land. */
export function canHarvestBerry(world: World, bush: Resource): boolean {
  if (plantStage(bush, world.elapsedSeconds) !== 'ripe') return false
  const cell = cellAt(world, bush)
  return isExposedGround(world, cell) && !isBurned(world, cell)
}

const seedOffsets = [[3, 0], [3, 2], [1, 3], [-2, 3], [-3, 1], [-3, -2], [0, -3], [2, -3]] as const

const islandCapacities = new WeakMap<World, {
  tiles: Tile[]
  hydrology?: number
  burn?: number
  limits: Record<IslandId, number>
}>()

function soil(world: World, cell: number): boolean {
  const tile = world.tiles[cell]
  return !!tile?.island && !tile.freshwater && (tile.biome === 'grass' || tile.biome === 'forest') && !isBurned(world, cell)
}

/** Cutting stems and picking fruit draw on distinct plant tissues. */
export function availableShrubFiber(world: World, bush: Resource): number {
  const cell = Math.floor(bush.y) * world.width + Math.floor(bush.x)
  return plantGrowth(bush, world.elapsedSeconds) >= 1 && isExposedGround(world, cell) && !isBurned(world, cell)
    ? bush.fiberReserveKg ?? SHRUB_FIBER_CAPACITY_KG : 0
}

export function harvestShrubFiber(world: World, bush: Resource, kg: number): boolean {
  const available = availableShrubFiber(world, bush)
  if (!(kg > 0 && kg <= available)) return false
  bush.fiberReserveKg = available - kg
  signalHarvest(world, bush)
  return true
}

// The terrain is static between a spring placement and a fire. Count its supporting area once per revision.
function habitatLimits(world: World): Record<IslandId, number> {
  const cached = islandCapacities.get(world)
  if (cached?.tiles === world.tiles && cached.hydrology === world.hydrologyVersion && cached.burn === world.burnRevision) return cached.limits
  const limits = { main: 0, northwest: 0, southeast: 0 }
  for (let cell = 0; cell < world.tiles.length; cell++) {
    const island = world.tiles[cell].island
    if (island && soil(world, cell)) limits[island]++
  }
  for (const island of ['main', 'northwest', 'southeast'] as const) {
    limits[island] = Math.min(42, Math.ceil(limits[island] / 10))
  }
  islandCapacities.set(world, { tiles: world.tiles, hydrology: world.hydrologyVersion, burn: world.burnRevision, limits })
  return limits
}

function dryPath(world: World, island: IslandId, from: Position, to: Position): boolean {
  return traversableFraction(world, from, to, tile => tile.island === island && !tile.freshwater &&
    tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') === 1
}

function seedSite(world: World, island: IslandId, parent: Resource, neighbours: Resource[], phase: number): Position | undefined {
  for (let i = 0; i < seedOffsets.length; i++) {
    const [dx, dy] = seedOffsets[(phase + i) % seedOffsets.length]
    const x = Math.floor(parent.x) + dx, y = Math.floor(parent.y) + dy
    if (x < 0 || y < 0 || x >= world.width || y >= world.height || !soil(world, y * world.width + x)) continue
    const point = { x: x + 0.5, y: y + 0.5 }
    if (!isExposedGround(world, cellAt(world, point)) || !dryPath(world, island, parent, point)) continue
    let nearby = 0
    let crowded = false
    for (const bush of neighbours) {
      const squared = (point.x - bush.x) ** 2 + (point.y - bush.y) ** 2
      if (squared <= 49) nearby++
      if (squared < 4 || nearby >= 6) { crowded = true; break }
    }
    if (!crowded) return point
  }
}

function canFlower(world: World, plant: Resource, at: number): boolean {
  const cell = cellAt(world, plant)
  return isExposedGround(world, cell) && !isBurned(world, cell) && plantStage(plant, at) === 'ripe' && at + 1e-8 >= (plant.stressSignal?.at ?? -Infinity) + SHRUB_STRESS_SECONDS &&
    at >= (plant.pollination?.at ?? -Infinity) + pollenRest
}

function pollinate(world: World, at: number): void {
  if (world.resources.length < 2) return
  const patches = new Map<IslandId, Resource[]>()
  for (const plant of world.resources) {
    const island = world.tiles[Math.floor(plant.y) * world.width + Math.floor(plant.x)]?.island
    if (!island) continue
    const patch = patches.get(island)
    if (patch) patch.push(plant)
    else patches.set(island, [plant])
  }
  const limits = habitatLimits(world)
  const phase = world.seed + Math.round(at / pollenInterval)
  for (const [island, plants] of patches) {
    const count = plants.length
    if (count < 2) continue
    const crossed = new Set<BerryKind>()
    // Even in an island flooded with divine plantings, inspect a rotating, bounded number of potential mothers.
    for (let i = 0; i < Math.min(count, 42) && crossed.size < 2; i++) {
      const mother = plants[(phase + i) % count]
      if (crossed.has(mother.kind) || !canFlower(world, mother, at)) continue
      const donor = plants.find(other => other !== mother && other.kind === mother.kind && canFlower(world, other, at) &&
        Math.hypot(mother.x - other.x, mother.y - other.y) <= pollenRange && dryPath(world, island, other, mother))
      if (!donor) continue
      mother.pollination = { partnerId: donor.id, at }
      donor.pollination = { partnerId: mother.id, at }
      crossed.add(mother.kind)
      const position = plants.length < limits[island] ? seedSite(world, island, mother, plants, phase + i) : undefined
      const transfer = `${individualLabel(mother)} reçoit le pollen de ${individualLabel(donor)}`
      if (!position) {
        recordIslandEvent(world, 'nature', `${transfer}.`)
        continue
      }
      const serial = nextSerial(world.resources, 'resource-', world.nextResourceId)
      world.nextResourceId = serial + 1
      const seed: Resource = {
        id: `resource-${serial}`, kind: mother.kind, ...position,
        parentIds: [mother.id, donor.id], generation: 1 + Math.max(mother.generation ?? 1, donor.generation ?? 1),
        germinatesAt: at + seedDelay, regrowthRemaining: seedDelay + firstFruitDelay,
      }
      plants.push(seed)
      world.resources.push(seed)
      recordIslandEvent(world, 'nature', `${transfer} et produit une graine.`)
    }
  }
}

function grow(world: World, dt: number, at: number): void {
  let climate: Climate | undefined
  for (let i = world.resources.length - 1; i >= 0; i--) {
    const bush = world.resources[i]
    if (bush.fiberReserveKg !== undefined && bush.fiberReserveKg < SHRUB_FIBER_CAPACITY_KG &&
        plantGrowth(bush, at) >= 1 && soil(world, Math.floor(bush.y) * world.width + Math.floor(bush.x))) {
      climate ??= climateOf(world, at)
      const cell = Math.floor(bush.y) * world.width + Math.floor(bush.x)
      if (isExposedGround(world, cell) && supportsFiberGrowth(world, cell, climate)) {
        const gain = dt * SHRUB_FIBER_CAPACITY_KG / SEASON_SECONDS
        bush.fiberReserveKg = Math.min(SHRUB_FIBER_CAPACITY_KG, bush.fiberReserveKg + gain)
      }
    }
    if (bush.regrowthRemaining > 0) bush.regrowthRemaining = remainingSeconds(bush.regrowthRemaining, dt)
    if (bush.germinatesAt === undefined || at + 1e-8 < bush.germinatesAt ||
        at - dt + 1e-8 >= bush.germinatesAt) continue
    const cell = Math.floor(bush.y) * world.width + Math.floor(bush.x)
    if (!soil(world, cell) || !isExposedGround(world, cell)) {
      archiveDeath(world, bush)
      world.resources.splice(i, 1)
      recordIslandEvent(world, 'nature', `La graine de ${individualLabel(bush)} n’a pas germé.`)
    } else {
      recordIslandEvent(world, 'nature', `${individualLabel(bush)} a germé.`)
    }
  }
}

export function updateResources(world: World, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0 || !world.resources.length) return
  let cursor = world.elapsedSeconds
  const end = cursor + dt
  if (end <= cursor || !Number.isSafeInteger(Math.floor(end / pollenInterval))) return
  // Flowering is scheduled in simulated time; neither a frame nor an agent's random draw triggers it.
  const firstPulse = (Math.floor((cursor + 1e-8) / pollenInterval) + 1) * pollenInterval
  if (firstPulse > end + 1e-8) {
    grow(world, dt, end)
    return
  }
  for (let at = firstPulse; at <= end + 1e-8; at += pollenInterval) {
    grow(world, Math.min(end, at) - cursor, at)
    pollinate(world, at)
    cursor = Math.min(end, at)
  }
  if (end > cursor) grow(world, end - cursor, end)
}

function signalHarvest(world: World, harvested: Resource): void {
  const island = world.tiles[Math.floor(harvested.y) * world.width + Math.floor(harvested.x)]?.island
  if (!island) return
  let nearest: Resource | undefined
  let closest = stressRange ** 2
  for (const other of world.resources) {
    if (other === harvested || other.kind !== harvested.kind || plantStage(other, world.elapsedSeconds) === 'seed') continue
    const squared = (other.x - harvested.x) ** 2 + (other.y - harvested.y) ** 2
    if (squared > closest || !dryPath(world, island, harvested, other)) continue
    closest = squared
    nearest = other
  }
  if (!nearest) return
  nearest.stressSignal = { fromId: harvested.id, at: world.elapsedSeconds }
  recordIslandEvent(world, 'nature', `${individualLabel(nearest)} reçoit un signal de stress de ${individualLabel(harvested)} après la cueillette.`)
}

/** Remove one ripe portion, whether it will be eaten here or carried away. */
export function harvestBerry(world: World, human: Human, resourceId: string): BerryKind | undefined {
  const plant = world.resources.find(candidate => candidate.id === resourceId)
  if (human.health <= 0 || !plant || !canHarvestBerry(world, plant)) return
  if (Math.hypot(human.x - plant.x, human.y - plant.y) > CONTACT_LIMIT.berry ||
      traversableFraction(world, human, plant) < 1) return
  plant.regrowthRemaining = RESOURCES.regrowthSeconds
  signalHarvest(world, plant)
  return plant.kind
}

export function eatBerryPortion(human: Human, kind: BerryKind): void {
  if (kind === 'berry_safe') {
    human.hunger = Math.max(0, human.hunger - RESOURCES.safeHungerRelief)
    human.energy = Math.min(100, human.energy + RESOURCES.safeEnergyGain)
  } else {
    applyInjury(human, RESOURCES.toxicDamage, 'poison')
    if (human.health === 0) human.fatalInjury = 'à l’ingestion d’une baie toxique'
    human.slowRemaining = Math.max(human.slowRemaining, RESOURCES.toxicSlowSeconds)
  }
}

export function consumeBerry(world: World, humanId: string, resourceId: string): boolean {
  const human = world.humans.find(candidate => candidate.id === humanId)
  if (!human) return false
  const portion = harvestBerry(world, human, resourceId)
  if (!portion) return false
  eatBerryPortion(human, portion)
  return true
}
