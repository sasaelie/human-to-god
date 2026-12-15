import type { Position, Tile, World } from '../types/simulation'
import { craterDepressions, isSeaTile } from './disasterTerrain'

// The elevation of a sea tile describes its bed. An observer or a target on the water is at its surface.
function surfaceHeight(tiles: readonly Tile[], craters: ReadonlyMap<number, number> | undefined, cell: number): number {
  const tile = tiles[cell]
  return isSeaTile(tile) ? 0 : (tile?.elevation ?? 1) - (craters?.get(cell) ?? 0)
}

interface ReliefBuffer {
  heights: Float64Array
  examined: Uint32Array
  phase: number
}
const reliefBuffers = new WeakMap<World, ReliefBuffer>()

interface ReliefView {
  buffer: ReliefBuffer
  phase: number
  depths: ReadonlyMap<number, number> | undefined
}

function viewedHeight(tiles: readonly Tile[], depths: ReadonlyMap<number, number> | undefined, cell: number, view?: ReliefView): number {
  if (!view) return surfaceHeight(tiles, depths, cell)
  const { examined, heights } = view.buffer
  if (examined[cell] !== view.phase) {
    heights[cell] = surfaceHeight(tiles, depths, cell)
    examined[cell] = view.phase
  }
  return heights[cell] ?? 1
}

/** A decision phase reads the same relief while its observers and targets may differ. */
export function indexReliefSight(world: World): (witness: Position, actor: Position) => boolean {
  const { tiles, width, craters } = world
  let buffer = reliefBuffers.get(world)
  if (!buffer || buffer.heights.length !== tiles.length) {
    buffer = { heights: new Float64Array(tiles.length), examined: new Uint32Array(tiles.length), phase: 0 }
    reliefBuffers.set(world, buffer)
  }
  if (buffer.phase === 0xffffffff) {
    buffer.examined.fill(0)
    buffer.phase = 0
  }
  const view = { buffer, phase: ++buffer.phase, depths: craterDepressions(world) }
  return (witness, actor) => reliefRay(world, witness, actor,
    world.tiles === tiles && world.craters === craters && world.width === width ? view : undefined)
}

function reliefRay(world: World, witness: Position, actor: Position, view?: ReliefView): boolean {
  const x = witness.x, y = witness.y
  const dx = x - actor.x, dy = y - actor.y
  const { tiles, width } = world
  const origin = Math.floor(y) * width + Math.floor(x)
  const destination = Math.floor(actor.y) * width + Math.floor(actor.x)
  if (!tiles[origin] || !tiles[destination]) return false
  if (origin === destination) return true
  const steps = Math.ceil(4 * Math.max(Math.abs(dx), Math.abs(dy)))
  // Eye/hand height as a fraction of this map's normalized relief, not a height in metres.
  const craters = view ? view.depths : craterDepressions(world)
  const eyes = viewedHeight(tiles, craters, origin, view) + 0.06
  const rise = viewedHeight(tiles, craters, destination, view) + 0.04 - eyes
  // Follow the same samples from the lower end of the ray. Its first sample
  // in a cell is the most restrictive, so the remaining ones need no terrain read.
  const increment = rise < 0 ? -1 : 1
  let previous = -Infinity
  for (let i = increment === 1 ? 1 : steps - 1; i > 0 && i < steps; i += increment) {
    const along = i / steps
    const index = Math.floor(y - dy * along) * width + Math.floor(x - dx * along)
    if (index === previous || index === origin || index === destination) continue
    previous = index
    if (viewedHeight(tiles, craters, index, view) >= eyes + rise * along) return false
  }
  return true
}

/** A terrain ray between an observer and a target. Open water transmits sight. */
export function canSeeAcrossRelief(world: World, witness: Position, actor: Position): boolean {
  return reliefRay(world, witness, actor)
}
