import type { Human, Position, World } from '../types/simulation'
import { caveAt } from './caves'
import { hasMatureCrown, rootedTreesAt } from './forest'
import { isExposedGround } from './groundSurface'
import { recordIslandEvent } from './islandJournal'
import { steadyFlameIntervals } from './fireHeat'

export interface Hut extends Position {
  id: string
  builderId: string
  frameKg: number
  coverKg: number
  residents: string[]
}

// The amounts are construction costs at this island's material scale.
export const HUT_CAPACITY = 5
export const HUT_FRAME_KG = 3.6
export const HUT_COVER_KG = 0.54
export const HUT_RADIUS = 1.35
const epsilon = 1e-8
const range = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const cellAt = (world: World, spot: Position) => Math.floor(spot.y) * world.width + Math.floor(spot.x)

export function hutComplete(hut: Pick<Hut, 'frameKg' | 'coverKg'>): boolean {
  return hut.frameKg + epsilon >= HUT_FRAME_KG && hut.coverKg + epsilon >= HUT_COVER_KG
}

export function dryHutGround(world: World, spot: Position): boolean {
  if (spot.x < 0 || spot.y < 0 || spot.x >= world.width || spot.y >= world.height) return false
  const cell = cellAt(world, spot)
  return isExposedGround(world, cell) && !world.fires?.some(fire => fire.cell === cell && fire.intensity > 0 && fire.fuel > 0)
}

export function viableHutSite(world: World, point: Position): boolean {
  return dryHutGround(world, point) && !caveAt(world, point.x, point.y) &&
    !rootedTreesAt(world, cellAt(world, point)).some(tree => hasMatureCrown(world, tree)) &&
    !world.huts?.some(hut => range(hut, point) < 2 * HUT_RADIUS + 0.5)
}

export function hutAt(world: World, point: Position): Hut | undefined {
  return world.huts?.find(hut => hutComplete(hut) && range(hut, point) <= HUT_RADIUS && dryHutGround(world, hut) && dryHutGround(world, point))
}

/** A free place can be explored by moving there. Established residents keep their places while physically inside. */
export function hutOccupants(world: World, hut: Hut): string[] {
  if (!hutComplete(hut) || !dryHutGround(world, hut)) return []
  const present = world.humans.filter(person => person.health > 0 && range(person, hut) <= HUT_RADIUS && dryHutGround(world, person))
  const ids = new Set(present.map(person => person.id))
  const admitted = hut.residents.filter(id => ids.has(id)).slice(0, HUT_CAPACITY)
  for (const person of present) {
    if (admitted.length === HUT_CAPACITY) break
    if (!admitted.includes(person.id)) admitted.push(person.id)
  }
  return admitted
}

export function canEnterHut(world: World, human: Pick<Human, 'id' | 'x' | 'y'>, point: Position): boolean {
  const hut = hutAt(world, point)
  if (!hut) return true
  const residents = hutOccupants(world, hut)
  if (residents.includes(human.id) || residents.length < HUT_CAPACITY) return true
  // Anyone who is already inside can always move out after a birth, a teleport or a disaster.
  const from = range(human, hut)
  return from <= HUT_RADIUS && dryHutGround(world, human) && range(point, hut) >= from
}

export function hasHutSpaceForNewborn(world: World, point: Position): boolean {
  const hut = hutAt(world, point)
  return !hut || hutOccupants(world, hut).length < HUT_CAPACITY
}

export function shelteredHut(world: World, point: Position, id?: string): Hut | undefined {
  const hut = hutAt(world, point)
  if (!hut || !id) return hut
  const residents = hutOccupants(world, hut)
  return residents.includes(id) || residents.length < HUT_CAPACITY ? hut : undefined
}

/** Fire consumes built stock too. Flooded structures offer no shelter while their floor is submerged. */
export function refreshHuts(world: World, dt: number, heat = steadyFlameIntervals(world, dt)): void {
  if (!world.huts?.length) return
  for (let i = world.huts.length - 1; i >= 0; i--) {
    const hut = world.huts[i], cell = cellAt(world, hut)
    const flame = heat.get(cell)
    if (flame && dt > 0) {
      const completed = hutComplete(hut)
      const before = hut.frameKg + hut.coverKg
      const dose = flame.intensity * flame.duration
      hut.frameKg = Math.max(0, hut.frameKg - dose * 0.18)
      hut.coverKg = Math.max(0, hut.coverKg - dose * 0.09)
      world.emittedMatterKg = (world.emittedMatterKg ?? 0) + (before - (hut.frameKg + hut.coverKg))
      if (completed && !hutComplete(hut)) recordIslandEvent(world, 'nature', 'Le feu a endommagé une cabane qui ne protège plus ses occupants.')
      if (hut.frameKg <= epsilon && hut.coverKg <= epsilon) {
        world.emittedMatterKg += hut.frameKg + hut.coverKg
        world.huts.splice(i, 1)
        continue
      }
    }
    const ids = hutOccupants(world, hut)
    if (ids.length !== hut.residents.length || ids.some((id, n) => id !== hut.residents[n])) hut.residents = ids
  }
  if (!world.huts.length) delete world.huts
}

export function validHuts(value: unknown, width: number, height: number): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value) || value.length > width * height) return false
  const sites = new Set<string>(), occupants = new Set<string>()
  const stock = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
  for (const raw of value as unknown[]) {
    if (!raw || typeof raw !== 'object') return false
    const h = raw as Partial<Hut>
    if (typeof h.x !== 'number' || typeof h.y !== 'number' || !Number.isFinite(h.x) || !Number.isFinite(h.y) ||
        h.x < 0 || h.y < 0 || h.x >= width || h.y >= height || h.id !== 'hut-' + (Math.floor(h.y) * width + Math.floor(h.x)) ||
        sites.has(h.id) || typeof h.builderId !== 'string' || !h.builderId ||
        !stock(h.frameKg) || !stock(h.coverKg) || !Array.isArray(h.residents) || h.residents.length > HUT_CAPACITY) return false
    sites.add(h.id)
    for (const id of h.residents) {
      if (typeof id !== 'string' || !id || occupants.has(id)) return false
      occupants.add(id)
    }
  }
  return true
}
