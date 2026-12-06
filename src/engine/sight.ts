import type { Position, Tile, World } from '../types/simulation'
import { craterDepressions, isSeaTile } from './disasterTerrain'

// The elevation of a sea tile describes its bed. An observer or a target on the water is at its surface.
function surfaceHeight(tiles: readonly Tile[], craters: ReadonlyMap<number, number> | undefined, cell: number): number {
  const tile = tiles[cell]
  return isSeaTile(tile) ? 0 : (tile?.elevation ?? 1) - (craters?.get(cell) ?? 0)
}

/** A terrain ray between an observer and a target. Open water transmits sight. */
export function canSeeAcrossRelief(world: World, witness: Position, actor: Position): boolean {
  const dx = witness.x - actor.x, dy = witness.y - actor.y
  const { tiles, width } = world
  const origin = Math.floor(witness.y) * width + Math.floor(witness.x)
  const destination = Math.floor(actor.y) * width + Math.floor(actor.x)
  if (!tiles[origin] || !tiles[destination]) return false
  if (origin === destination) return true
  const steps = Math.ceil(4 * Math.max(Math.abs(dx), Math.abs(dy)))
  // Eye/hand height as a fraction of this map's normalized relief, not a height in metres.
  const craters = craterDepressions(world)
  const eyes = surfaceHeight(tiles, craters, origin) + 0.06
  const rise = surfaceHeight(tiles, craters, destination) + 0.04 - eyes
  // Follow the same samples from the lower end of the ray. Its first sample
  // in a cell is the most restrictive, so the remaining ones need no terrain read.
  const increment = rise < 0 ? -1 : 1
  let previous: number | undefined
  for (let i = increment === 1 ? 1 : steps - 1; i > 0 && i < steps; i += increment) {
    const along = i / steps
    const index = Math.floor(witness.y - dy * along) * width + Math.floor(witness.x - dx * along)
    if (index === previous || index === origin || index === destination) continue
    previous = index
    if (surfaceHeight(tiles, craters, index) >= eyes + rise * along) return false
  }
  return true
}
