import type { World } from '../types/simulation'
import type { FlameInterval } from './flameContact'
import type { BurningTip } from './hearth'
import { isExposedGround } from './groundSurface'

/** Flames active at the start of the elapsed step, including those that expire before the end. */
export interface FireHeat {
  dt: number
  cells: ReadonlyMap<number, FlameInterval>
  tips: readonly BurningTip[]
}

export const noFlameIntervals: ReadonlyMap<number, FlameInterval> = new Map()

const radiantFields = new WeakMap<World, { at: number; fires: World['fires']; heat: Map<number, number> }>()

export function invalidateRadiantHeat(world: World): void {
  radiantFields.delete(world)
}

/** A forecast samples the flames visible now. Active sites are sparse, so share their field. */
export function radiantHeat(world: World, cell: number): number {
  const fires = world.fires
  if (!fires?.length) return 0
  let field = radiantFields.get(world)
  if (!field || field.at !== world.elapsedSeconds || field.fires !== fires) {
    field = { at: world.elapsedSeconds, fires, heat: new Map() }
    for (const flame of fires) {
      if (flame.fuel <= 0 || flame.intensity <= 0 || !isExposedGround(world, flame.cell)) continue
      const fx = flame.cell % world.width, fy = Math.floor(flame.cell / world.width)
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = fx + dx, y = fy + dy
        if (x < 0 || y < 0 || x >= world.width || y >= world.height) continue
        const index = y * world.width + x, warmth = 27 * flame.intensity / (1 + dx * dx + dy * dy)
        field.heat.set(index, Math.max(warmth, field.heat.get(index) ?? 0))
      }
    }
    radiantFields.set(world, field)
  }
  return field.heat.get(cell) ?? 0
}

/** Standalone consumers can sample a prescribed fire held steady for a duration. */
export function steadyFlameIntervals(world: World, seconds: number): ReadonlyMap<number, FlameInterval> {
  if (!world.fires?.length) return noFlameIntervals
  const cells = new Map<number, FlameInterval>()
  for (const flame of world.fires) {
    if (flame.fuel > 0 && flame.intensity > 0 && isExposedGround(world, flame.cell)) {
      cells.set(flame.cell, { duration: seconds, intensity: flame.intensity, source: flame.hearth ? 'hearth' : 'wildfire' })
    }
  }
  return cells
}
