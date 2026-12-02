import { HEARTH_BURN_KG_PER_SECOND } from './hearth'
import { rememberAnimalBurn } from './animalFire'
import { isFlooded } from './disasterTerrain'
import type { FireCell, Position, Tile, World } from '../types/simulation'
import { logHuman, remember } from './brain/cognitiveMemory'
import { isBurned, markBurned } from './burnScars'
import { climateOf, fuelWetnessAt } from './climate'
import { reserveSerial } from './entityIds'
import { archiveDeath } from './family'
import { releaseTreeStress, rootedTreesAt, stopTreeGrowth, treeBranchSource } from './forest'
import { depositMaterial } from './materials'
import { recordIslandEvent } from './islandJournal'
import { leaveRemains } from './remains'

export { isBurned } from './burnScars'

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
    if (source && source.availableKg >= 0.04) depositMaterial(world, 'branch', tree, Math.min(1.2, source.availableKg / 4), tree.id)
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
  if (!isBurned(world, cell)) {
    if (tile.biome === 'forest') return 1
    if (tile.biome === 'grass') {
      const treeStock = world.plantedTrees?.length || world.forestRecruits?.length || world.nativePines?.length
        ? rootedTreesAt(world, cell).reduce((fuel, tree) => Math.max(fuel, Math.min(1, tree.height / 7)), 0) : 0
      return Math.max(hasBush ? 0.8 : 0.65, treeStock)
    }
  }
  // A planted shrub supplies its own fuel, including on an old scar.
  return hasBush ? 0.35 : 0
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

function burnOccupants(world: World, heat: ReadonlyMap<number, number>, dangerousPulse: ReadonlySet<number>): void {
  for (const human of world.humans) {
    const exposure = heat.get(cellOf(world, human))
    if (!exposure || human.health <= 0) continue
    human.health = Math.max(0, human.health - 12 * exposure)
    if (human.health === 0) human.fatalInjury = 'aux brûlures de l’incendie'
    const recent = human.spatialMemory.some(memory => memory.kind === 'danger' &&
      world.elapsedSeconds - memory.timestamp < 5 && Math.hypot(memory.x - human.x, memory.y - human.y) < 1)
    const injury = 'Les flammes lui ont brûlé la peau.'
    if (!recent || !human.logs.includes(injury)) {
      remember(human, { x: human.x, y: human.y, kind: 'danger', timestamp: world.elapsedSeconds, strength: 0.85 })
      human.nextDecisionAt = world.elapsedSeconds
      logHuman(human, injury)
      recordIslandEvent(world, 'human', `${human.name} a été pris dans les flammes.`, human.id)
    }
  }

  // Fire destroys the whole plant, including unripe shrubs; it cannot then regrow berries.
  for (let i = world.resources.length - 1; i >= 0; i--) {
    const plant = world.resources[i]
    if (heat.has(cellOf(world, plant))) {
      world.nextResourceId = reserveSerial(world.nextResourceId ?? 1, plant.id, 'resource-')
      world.resources.splice(i, 1)
      archiveDeath(world, plant)
    }
  }
  let casualties = 0
  for (let i = world.animals.length - 1; i >= 0; i--) {
    const animal = world.animals[i]
    const cell = cellOf(world, animal)
    const exposure = heat.get(cell)
    if (!exposure) continue
    const before = animal.health ?? 100
    animal.health = Math.max(0, before - 12 * exposure)
    rememberAnimalBurn(world, animal, before - animal.health)
    if (animal.health === 0 || dangerousPulse.has(cell)) {
      world.animals.splice(i, 1)
      leaveRemains(world, animal)
      casualties++
    }
  }
  if (casualties) {
    const message = casualties === 1 ? 'Un animal a péri dans l’incendie.' : `${casualties} animaux ont péri dans l’incendie.`
    recordIslandEvent(world, 'nature', message)
  }
}

/** Advance sparse burning cells. A newly ignited neighbour starts burning on the next tick. */
export function updateFire(world: World, dt: number, random: () => number): void {
  const fires = world.fires
  if (!fires?.length || !Number.isFinite(dt) || dt <= 0) return
  const priorCount = fires.length
  const priorScars = world.burnScars?.length ?? 0
  const weather = climateOf(world).weather
  const precipitation = weather === 'rain' ? 0.85 : weather === 'snow' ? 1.15 : 0
  let dampenedByGround = false
  const heat = new Map<number, number>()
  const pulses = new Set<number>()
  const wasHearthOnly = fires.every(fire => fire.hearth)
  let remaining = 0
  for (const fire of fires) {
    if (!dryLand(world.tiles[fire.cell])) continue
    if (fire.hearth) {
      if (isFlooded(world, fire.cell)) continue
      const duration = Math.min(dt, fire.fuel / HEARTH_BURN_KG_PER_SECOND)
      const consumed = HEARTH_BURN_KG_PER_SECOND * duration
      world.emittedMatterKg = (world.emittedMatterKg ?? 0) + consumed
      fire.fuel = Math.max(0, fire.fuel - consumed)
      const previous = fire.intensity
      fire.intensity = Math.min(1, fire.fuel / 0.045)
      heat.set(fire.cell, duration * (previous + fire.intensity) / 2)
      if (fire.fuel > 1e-8) fires[remaining++] = fire
      continue
    }
    const damping = Math.max(precipitation, (fuelWetnessAt(world, fire.cell) - 0.55) * 0.9)
    dampenedByGround ||= damping > 0
    const duration = Math.min(dt, fire.fuel / fuelPerSecond, damping ? fire.intensity / damping : Infinity)
    const oldFuel = fire.fuel, oldIntensity = fire.intensity
    fire.fuel = Math.max(0, oldFuel - duration * fuelPerSecond)
    const intensity = damping ? oldIntensity - damping * duration : oldIntensity + duration * 0.55
    fire.intensity = Math.max(0, Math.min(1, intensity, fire.fuel * 6))
    heat.set(fire.cell, duration * (oldIntensity + fire.intensity) / 2)
    // Fuel thresholds produce occasional opportunities to spread without extra timers or per-tick rolls.
    if (!damping && fire.intensity >= 0.5 && Math.ceil(oldFuel * 8) > Math.ceil(fire.fuel * 8)) pulses.add(fire.cell)
    if (fire.intensity > 1e-8 && fire.fuel > 1e-8) fires[remaining++] = fire
  }
  fires.length = remaining
  burnOccupants(world, heat, pulses)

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
      return
    }
    const cause = precipitation ? 'Les précipitations ont éteint les derniers foyers.' :
      dampenedByGround ? 'Le sol encore humide a étouffé les derniers foyers.' : 'Le feu s’est éteint après avoir épuisé son combustible.'
    const total = scars === 1 ? 'Une parcelle reste brûlée.' : `L’archipel compte désormais ${scars} parcelles brûlées.`
    recordIslandEvent(world, 'nature', `${cause} ${total}`)
  }
}
