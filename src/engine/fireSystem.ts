import { HEARTH_BURN_KG_PER_SECOND, type BurningTip } from './hearth'
import { finishFireStep, startFlameContact, type FlameInterval } from './flameContact'
import { isFlooded } from './disasterTerrain'
import type { FireCell, Position, Tile, World } from '../types/simulation'
import { isBurned, markBurned } from './burnScars'
import { climateOf, fuelWetnessAt } from './climate'
import { reserveSerial } from './entityIds'
import { archiveDeath } from './family'
import { burnFallenWood, harvestTreeBranch, treeAlive, woodcutState, releaseTreeStress, rootedTreesAt, stopTreeGrowth, treeBranchSource } from './forest'
import { depositMaterial } from './materials'
import { recordIslandEvent } from './islandJournal'

export { isBurned } from './burnScars'
export { finishFireStep } from './flameContact'

const maxActive = 96
const fuelPerSecond = 0.1
const offsets = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const

function charGround(world: World, cell: number): void {
  if (isBurned(world, cell)) return
  const roots = rootedTreesAt(world, cell)
  // Heat at the root may bring down part of the attached wood; the resulting object
  // follows the same wetness and charring rules as every branch already on the ground.
  for (const tree of roots) {
    const source = treeBranchSource(world, tree.id)
    if (source && source.availableKg >= 0.04) {
      const kg = Math.min(1.2, source.availableKg / 4)
      depositMaterial(world, 'branch', tree, kg, tree.id, () => harvestTreeBranch(world, tree.id, kg))
    }
  }
  if (!markBurned(world, cell)) return
  if (roots.length) {
    stopTreeGrowth(world, cell)
    releaseTreeStress(world, cell)
  }
}

const cellOf = (world: World, point: Position) => Math.floor(point.y) * world.width + Math.floor(point.x)
const dryLand = (tile: Tile) => tile.island !== null && !tile.freshwater &&
  tile.biome !== 'deep_water' && tile.biome !== 'shallow_water'

function fuelAt(world: World, cell: number, hasBush: boolean): number {
  const tile = world.tiles[cell]
  if (!tile || !dryLand(tile) || isFlooded(world, cell)) return 0
  const trunkFuel = world.woodcuts?.length ? rootedTreesAt(world, cell).reduce((fuel, tree) => {
    const cut = woodcutState(world, tree.id)
    return cut?.fallenAt !== undefined ? Math.max(fuel, Math.min(1, cut.remainingKg)) : fuel
  }, 0) : 0
  if (!isBurned(world, cell)) {
    if (tile.biome === 'forest') return 1
    if (tile.biome === 'grass') {
      const treeStock = world.plantedTrees?.length || world.forestRecruits?.length || world.nativePines?.length
        ? rootedTreesAt(world, cell).reduce((fuel, tree) => treeAlive(world, tree) ? Math.max(fuel, Math.min(1, tree.height / 7)) : fuel, 0) : 0
      return Math.max(hasBush ? 0.8 : 0.65, treeStock, trunkFuel)
    }
  }
  // A planted shrub supplies its own fuel, including on an old scar.
  return Math.max(hasBush ? 0.35 : 0, trunkFuel)
}

/** The strike can char living vegetation during pause; subsequent fire dynamics use simulation time. */
export function igniteFromLightning(world: World, point: Position): boolean {
  if (!(point.x >= 0 && point.x < world.width && point.y >= 0 && point.y < world.height)) return false
  const cell = cellOf(world, point)
  if (!dryLand(world.tiles[cell]) || isFlooded(world, cell)) return false
  const fires = world.fires
  const existing = fires?.find(fire => fire.cell === cell)
  const moisture = fuelWetnessAt(world, cell)
  const intensity = (climateOf(world).weather === 'clear' ? 0.7 : 0.20) * (1 - 0.8 * moisture)
  if (existing) {
    existing.intensity = Math.max(existing.intensity, intensity)
    return true
  }
  if (moisture >= 0.9) return false
  const fuel = fuelAt(world, cell, world.resources.some(plant => cellOf(world, plant) === cell))
  if (fuel === 0 || (fires?.length ?? 0) >= maxActive) return false
  const active = world.fires ??= []
  active.push({ cell, fuel, intensity })
  charGround(world, cell)
  return true
}

export function extinguishAtSpring(world: World, point: Position): void {
  const fires = world.fires
  if (!fires?.length) return
  const at = fires.findIndex(fire => fire.cell === cellOf(world, point))
  if (at < 0) return
  fires.splice(at, 1)
  recordIslandEvent(world, 'nature', fires.length ? 'Une source a éteint un foyer.' : 'Une source a éteint le dernier foyer.')
}

function burnPlants(world: World, heat: ReadonlyMap<number, FlameInterval>): void {
  // Fire destroys the whole plant, including unripe shrubs; it cannot then regrow berries.
  for (let i = world.resources.length - 1; i >= 0; i--) {
    const plant = world.resources[i]
    if (heat.has(cellOf(world, plant))) {
      world.nextResourceId = reserveSerial(world.nextResourceId ?? 1, plant.id, 'resource-')
      world.resources.splice(i, 1)
      archiveDeath(world, plant)
    }
  }
}

/** Advance sparse burning cells. A newly ignited neighbour starts burning on the next tick. */
export function beginFireStep(world: World, dt: number, random: () => number, tips: readonly BurningTip[] = []) {
  const fires = world.fires
  if (!Number.isFinite(dt) || dt <= 0) return
  if (!fires?.length) return tips.length ? startFlameContact(world, dt, new Map(), tips) : undefined
  const priorCount = fires.length
  const priorScars = world.burnScars?.length ?? 0
  const weather = climateOf(world).weather
  const precipitation = weather === 'rain' ? 0.85 : weather === 'snow' ? 1.15 : 0
  let dampenedByGround = false
  const heat = new Map<number, FlameInterval>()
  const pulses = new Set<number>()
  const wasHearthOnly = fires.every(fire => fire.hearth)
  let remaining = 0
  for (const fire of fires) {
    if (!dryLand(world.tiles[fire.cell]) || isFlooded(world, fire.cell)) continue
    if (fire.hearth) {
      const duration = Math.min(dt, fire.fuel / HEARTH_BURN_KG_PER_SECOND)
      const consumed = HEARTH_BURN_KG_PER_SECOND * duration
      world.emittedMatterKg = (world.emittedMatterKg ?? 0) + consumed
      fire.fuel = Math.max(0, fire.fuel - consumed)
      const previous = fire.intensity
      fire.intensity = Math.min(1, fire.fuel / 0.045)
      if (duration > 0) {
        const intensity = (previous + fire.intensity) / 2
        heat.set(fire.cell, { duration, intensity, source: 'hearth' })
        burnFallenWood(world, fire.cell, duration * intensity * HEARTH_BURN_KG_PER_SECOND)
      }
      if (fire.fuel > 1e-8) fires[remaining++] = fire
      continue
    }
    const damping = Math.max(precipitation, (fuelWetnessAt(world, fire.cell) - 0.55) * 0.9)
    dampenedByGround ||= damping > 0
    const duration = Math.min(dt, fire.fuel / fuelPerSecond, damping ? fire.intensity / damping : Infinity)
    const oldFuel = fire.fuel, oldIntensity = fire.intensity
    const spent = duration * fuelPerSecond
    const fromTrunk = burnFallenWood(world, fire.cell, spent * oldIntensity)
    fire.fuel = Math.max(0, oldFuel - spent + fromTrunk)
    const intensity = damping ? oldIntensity - damping * duration : oldIntensity + duration * 0.55
    fire.intensity = Math.max(0, Math.min(1, intensity, fire.fuel * 6))
    if (duration > 0) heat.set(fire.cell, { duration, intensity: (oldIntensity + fire.intensity) / 2, source: 'wildfire' })
    // Fuel thresholds produce occasional opportunities to spread without extra timers or per-tick rolls.
    if (!damping && fire.intensity >= 0.5 && Math.ceil(oldFuel * 8) > Math.ceil(fire.fuel * 8)) pulses.add(fire.cell)
    if (fire.intensity > 1e-8 && fire.fuel > 1e-8) fires[remaining++] = fire
  }
  fires.length = remaining
  burnPlants(world, heat)

  if (pulses.size && fires.length < maxActive) {
    const bushes = new Set(world.resources.map(plant => cellOf(world, plant)))
    const occupied = new Set(heat.keys())
    for (const cell of pulses) {
      if (fires.length >= maxActive) break
      const options: FireCell[] = []
      const x = cell % world.width, y = Math.floor(cell / world.width)
      for (const [dx, dy] of offsets) {
        const nx = x + dx, ny = y + dy, next = ny * world.width + nx
        if (nx < 0 || nx >= world.width || ny < 0 || ny >= world.height || occupied.has(next)) continue
        const fuel = fuelAt(world, next, bushes.has(next))
        if (fuel && fuelWetnessAt(world, next) < 0.9) options.push({ cell: next, fuel, intensity: 0.48 })
      }
      const moisture = fuelWetnessAt(world, cell)
      if (!options.length || random() >= 0.62 * (1 - moisture) ** 2) continue
      const next = options[Math.floor(random() * options.length)]
      next.intensity *= 1 - 0.8 * fuelWetnessAt(world, next.cell)
      fires.push(next)
      occupied.add(next.cell)
      charGround(world, next.cell)
    }
  }
  const scars = world.burnScars?.length ?? 0
  if (scars > priorScars && (priorCount === 1 || Math.floor(scars / 16) !== Math.floor(priorScars / 16))) {
    recordIslandEvent(world, 'nature', 'Le feu s’est propagé à la végétation voisine.')
  }
  if (!fires.length) {
    if (wasHearthOnly) {
      recordIslandEvent(world, 'nature', 'Le dernier feu de camp s’est éteint.')
    } else {
      const cause = precipitation ? 'Les précipitations ont éteint les derniers foyers.' :
        dampenedByGround ? 'Le sol encore humide a étouffé les derniers foyers.' : 'Le feu s’est éteint après avoir épuisé son combustible.'
      const total = scars === 1 ? 'Une parcelle reste brûlée.' : `L’archipel compte désormais ${scars} parcelles brûlées.`
      recordIslandEvent(world, 'nature', `${cause} ${total}`)
    }
  }
  return startFlameContact(world, dt, heat, tips)
}

/** Standalone advance for callers whose occupants remain at their supplied positions. */
export function updateFire(world: World, dt: number, random: () => number): void {
  const step = beginFireStep(world, dt, random)
  if (step) finishFireStep(world, step)
}
