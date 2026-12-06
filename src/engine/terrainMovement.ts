import type { Position, Tile, World } from '../types/simulation'

const walkable = (tile: Tile) => tile.biome !== 'deep_water'

/** Stop inside interaction range, leaving room for floating-point rounding at arrival. */
export function approachContact(from: Position, target: Position, reach: number): Position {
  const dx = target.x - from.x, dy = target.y - from.y
  const range = Math.hypot(dx, dy)
  const part = range > reach ? 1 - (reach - 0.05) / range : 0
  return { x: from.x + dx * part, y: from.y + dy * part }
}

/** Traverse the segment in tile order. A blocked corner also blocks its diagonal. */
export function traversableFraction(
  world: World, from: Position, to: Position, canEnter: (tile: Tile, cell: number) => boolean = walkable,
): number {
  const open = (col: number, row: number) => {
    if (col < 0 || row < 0 || col >= world.width || row >= world.height) return false
    const cell = row * world.width + col, tile = world.tiles[cell]
    return tile.freshwater !== 'lake' && canEnter(tile, cell)
  }

  let col = Math.floor(from.x)
  let row = Math.floor(from.y)
  if (!open(col, row)) return 0
  const endCol = Math.floor(to.x)
  const endRow = Math.floor(to.y)
  if (col === endCol && row === endRow) return 1

  // Most 50 ms movement steps stay inside one tile; only crossings require segment lengths.
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (!Number.isFinite(length)) return 0
  const stepX = Math.sign(dx)
  const stepY = Math.sign(dy)
  // Distances along the segment to successive vertical and horizontal grid lines.
  const strideX = dx === 0 ? Infinity : length / Math.abs(dx)
  const strideY = dy === 0 ? Infinity : length / Math.abs(dy)
  const edgeX = stepX > 0 ? col + 1 : col
  const edgeY = stepY > 0 ? row + 1 : row
  let nextX = col === endCol ? Infinity : Math.abs((edgeX - from.x) / dx) * length
  let nextY = row === endRow ? Infinity : Math.abs((edgeY - from.y) / dy) * length

  while (col !== endCol || row !== endRow) {
    const crossing = Math.min(nextX, nextY)
    // Equal distances mean a corner; check both adjacent tiles before stepping diagonally.
    const tolerance = 1e-12 * Math.max(1, crossing)
    const crossX = nextX <= crossing + tolerance
    const crossY = nextY <= crossing + tolerance
    if ((crossX && !open(col + stepX, row)) ||
        (crossY && !open(col, row + stepY)) ||
        (crossX && crossY && !open(col + stepX, row + stepY))) {
      // Stop just inside the last open tile even on its right or lower (exclusive) edge.
      const setback = 1e-10 * Math.max(crossX ? strideX : 0, crossY ? strideY : 0)
      return Math.max(0, crossing - setback) / length
    }
    if (crossX) {
      col += stepX
      nextX = col === endCol ? Infinity : nextX + strideX
    }
    if (crossY) {
      row += stepY
      nextY = row === endRow ? Infinity : nextY + strideY
    }
  }
  return 1
}
