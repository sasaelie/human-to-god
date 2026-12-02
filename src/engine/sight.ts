import type { Position, World } from '../types/simulation'
import { seaCell, terrainElevationAt } from './disasterTerrain'

// The elevation of a sea tile describes its bed. An observer or a target on the water is at its surface.
function surfaceHeight(world: World, cell: number): number {
  return seaCell(world, cell) ? 0 : terrainElevationAt(world, cell)
}

/** A terrain ray between an observer and a target. Open water transmits sight. */
export function canSeeAcrossRelief(world: World, witness: Position, actor: Position): boolean {
  const dx = witness.x - actor.x, dy = witness.y - actor.y
  const cell = (x: number, y: number) => Math.floor(y) * world.width + Math.floor(x)
  const origin = cell(witness.x, witness.y), destination = cell(actor.x, actor.y)
  if (!world.tiles[origin] || !world.tiles[destination]) return false
  if (origin === destination) return true
  const steps = Math.ceil(4 * Math.max(Math.abs(dx), Math.abs(dy)))
  // Eye/hand height as a fraction of this map's normalized relief, not a height in metres.
  const eyes = surfaceHeight(world, origin) + 0.06, hands = surfaceHeight(world, destination) + 0.04
  for (let i = 1; i < steps; i++) {
    const along = i / steps
    const index = cell(witness.x - dx * along, witness.y - dy * along)
    if (index !== origin && index !== destination && surfaceHeight(world, index) >= eyes + (hands - eyes) * along) return false
  }
  return true
}
