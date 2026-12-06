import { applyInjury } from './bodyHealth'
import type { IslandId, Position, World } from '../types/simulation'
import { caveAt, shelteredCave, worldCaves, type Cave } from './caves'
import type { WeatherConditions } from './climate'
import { burningBranches } from './hearth'
import { steadyFlameIntervals, type FireHeat } from './fireHeat'
import { materialPosition } from './materials'
import { leaveRemains } from './remains'
import { windDirectionAt } from './wind'

type Rooms = Partial<Record<IslandId, number>>
type BreathingBody = Position & { id: string; smokeLoad?: number }

export function validCaveSmoke(value: unknown): boolean {
  return value === undefined || (!!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, amount]) => (key === 'main' || key === 'northwest' || key === 'southeast') &&
      typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 && amount <= 1))
}

// The rock illustration opens to the south. The sheltered footprint is continuous with the mouth.
export function caveEntrance(cave: Cave): Position {
  return { x: cave.x, y: cave.y + cave.radius }
}

function depthAt(cave: Cave, y: number): number {
  return Math.max(0, Math.min(1, (cave.y + cave.radius - y) / (2 * cave.radius)))
}

export function caveSmokeAt(world: World, x: number, y: number, occupant?: { id: string }): number {
  if (!world.caveSmoke) return 0
  const room = occupant ? shelteredCave(world, { x, y, id: occupant.id }) : caveAt(world, x, y)
  return room ? (world.caveSmoke[room.id] ?? 0) * (0.12 + 0.88 * depthAt(room, y)) : 0
}

/** A local perceptible gradient, with no information about distant exits or past fires. */
export function clearerCaveAir(world: World, point: Position & { id?: string }): Position | undefined {
  const concentration = caveSmokeAt(world, point.x, point.y, point.id ? { id: point.id } : undefined)
  if (concentration < 0.1) return
  const forward = caveSmokeAt(world, point.x, point.y + 0.5)
  return concentration - forward > 0.008 ? { x: 0, y: 1 } : undefined
}

/** Dimensionless irritation lags behind the air and subsides gradually in clean air.
 * Only prolonged high exposure damages health. Coefficients use accelerated game time. */
export function breatheCaveAir(world: World, body: BreathingBody, seconds: number): number {
  const before = body.smokeLoad ?? 0
  if (!(seconds > 0) || (!before && !world.caveSmoke)) return 0
  const target = caveSmokeAt(world, body.x, body.y, body)
  if (!before && !target) return 0
  const rate = target > before ? 0.20 : 0.36
  const persistence = Math.exp(-rate * seconds)
  const after = target + (before - target) * persistence
  if (after > 0.001) body.smokeLoad = after
  else delete body.smokeLoad
  const average = target + (before - target) * (1 - persistence) / (rate * seconds)
  return Math.max(0, average - 0.32) * 2.4 * seconds
}

/** One well-mixed reservoir per cave, with a mouth-to-back gradient. A flame at the
 * mouth vents most of its smoke immediately. Finite ventilation also clears extinct fires. */
export function updateCaveSmoke(world: World, seconds: number, weather: WeatherConditions, heat?: FireHeat | null,
  deferAnimalExposure = false): void {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return
  const cells = heat === undefined ? steadyFlameIntervals(world, seconds) : heat?.cells
  const torches = heat === undefined ? burningBranches(world) : heat?.tips
  if (cells?.size || torches?.length || world.caveSmoke) {
    const input = new Map<Cave['id'], { duration: number; strength: number }[]>()
    const emit = (point: Position, strength: number, duration: number) => {
      const room = caveAt(world, point.x, point.y)
      if (!room || strength <= 0 || duration <= 0) return
      const depth = depthAt(room, point.y)
      const trapped = 0.025 + 0.975 * depth * depth
      const emission = { duration, strength: strength * trapped }
      const local = input.get(room.id)
      if (local) local.push(emission)
      else input.set(room.id, [emission])
    }
    for (const [cell, flame] of cells ?? []) {
      emit({ x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }, 0.25 * flame.intensity, flame.duration)
    }
    for (const torch of torches ?? []) {
      if ('duration' in torch) emit(torch, 0.055, torch.duration)
      else if (torch.parts.some(part => part.lit)) {
        const position = materialPosition(world, torch)
        if (position) emit(position, 0.055, seconds)
      }
    }
    // A crosswind exchanges less air through this south-facing mouth than an axial wind.
    const wind = Math.max(0, weather.windKph ?? 0)
    const axial = wind > 0 ? Math.abs(windDirectionAt(world.seed, world.elapsedSeconds, world.calendar).y) : 0
    const ventilation = 0.028 + 0.0025 * wind * (0.3 + 0.7 * axial)
    const next: Rooms = {}
    let smoky = false
    for (const room of worldCaves(world)) {
      const local = input.get(room.id) ?? []
      let amount = world.caveSmoke?.[room.id] ?? 0
      if (!local.length && amount === 0) continue
      let source = local.reduce((sum, emission) => sum + emission.strength, 0), elapsed = 0
      for (const emission of local.sort((a, b) => a.duration - b.duration)) {
        const turnover = Math.max(0, source) + ventilation
        const equilibrium = Math.max(0, source) / turnover
        amount = equilibrium + (amount - equilibrium) * Math.exp(-turnover * (emission.duration - elapsed))
        elapsed = emission.duration
        source -= emission.strength
      }
      amount *= Math.exp(-ventilation * (seconds - elapsed))
      if (amount > 0.0001) { next[room.id] = amount; smoky = true }
    }
    if (smoky) world.caveSmoke = next
    else delete world.caveSmoke
  }
  if (deferAnimalExposure) return
  for (let i = world.animals.length - 1; i >= 0; i--) {
    const animal = world.animals[i]
    if (!world.caveSmoke && !animal.smokeLoad) continue
    const loss = breatheCaveAir(world, animal, seconds)
    if (loss <= 0) continue
    applyInjury(animal, loss)
    if (animal.health !== 0) continue
    world.animals.splice(i, 1)
    leaveRemains(world, animal, 'aux fumées inhalées dans la grotte', world.elapsedSeconds + seconds)
  }
}
