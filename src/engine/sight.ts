import type { Position, World } from '../types/simulation'
import { terrainElevationAt } from './disasterTerrain'

/** Trace the short eye-to-hands segment over the height field. Open water can be seen across. */
export function canSeeAcrossRelief(world: World, witness: Position, actor: Position): boolean {
  const dx = witness.x - actor.x, dy = witness.y - actor.y
  const cell = (x: number, y: number) => Math.floor(y) * world.width + Math.floor(x)
  const origin = cell(witness.x, witness.y), destination = cell(actor.x, actor.y)
  if (!world.tiles[origin] || !world.tiles[destination]) return false
  const steps = Math.ceil(4 * Math.max(Math.abs(dx), Math.abs(dy)))
  // Eye/hand height as a fraction of this map's normalized relief, not a height in metres.
  const eyes = terrainElevationAt(world, origin) + 0.06, hands = terrainElevationAt(world, destination) + 0.04
  for (let i = 1; i < steps; i++) {
    const along = i / steps
    const index = cell(witness.x - dx * along, witness.y - dy * along)
    if (index !== origin && index !== destination && terrainElevationAt(world, index) >= eyes + (hands - eyes) * along) return false
  }
  return true
}
