import type { Position, World } from '../types/simulation'

/** Marching squares joins interpolated elevations into continuous coastlines and contours.
 * Each shared tile edge has one integer key, so neighbouring cells meet exactly. */
export function terrainContour(world: World, level: number, field?: Float32Array,
  project?: (point: Position) => Position): Path2D {
  const { width, height, tiles } = world
  const valueAt = field ? (i: number) => field[i] : (i: number) => tiles[i].elevation
  const neighbours = new Map<number, number[]>()
  const points = new Map<number, Position>()

  function link(a: number, b: number): void {
    const first = neighbours.get(a)
    const second = neighbours.get(b)
    if (first) first.push(b)
    else neighbours.set(a, [b])
    if (second) second.push(a)
    else neighbours.set(b, [a])
  }

  function crossing(index: number, vertical: boolean): number {
    const key = index * 2 + Number(vertical)
    if (!points.has(key)) {
      const start = valueAt(index)
      const end = valueAt(index + (vertical ? width : 1))
      const fraction = (level - start) / (end - start)
      const point = {
        x: index % width + 0.5 + (vertical ? 0 : fraction),
        y: Math.floor(index / width) + 0.5 + (vertical ? fraction : 0),
      }
      points.set(key, project ? project(point) : point)
    }
    return key
  }

  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = y * width + x
      const a = valueAt(i)
      const b = valueAt(i + 1)
      const c = valueAt(i + width + 1)
      const d = valueAt(i + width)
      const highA = a >= level
      const highB = b >= level
      const highC = c >= level
      const highD = d >= level
      if (highA === highB && highA === highC && highA === highD) continue
      const edges: number[] = []
      if (highA !== highB) edges.push(crossing(i, false))
      if (highB !== highC) edges.push(crossing(i + 1, true))
      if (highC !== highD) edges.push(crossing(i + width, false))
      if (highD !== highA) edges.push(crossing(i, true))
      if (edges.length === 4 && ((a + b + c + d) / 4 >= level) !== highA) {
        link(edges[0]!, edges[3]!)
        link(edges[1]!, edges[2]!)
      } else {
        link(edges[0]!, edges[1]!)
        if (edges.length === 4) link(edges[2]!, edges[3]!)
      }
    }
  }

  const path = new Path2D()
  const visited = new Set<number>()
  const starts = [...neighbours.keys()].sort((a, b) => neighbours.get(a)!.length - neighbours.get(b)!.length)
  for (const start of starts) {
    if (visited.has(start)) continue
    const chain: Position[] = []
    let current: number | undefined = start
    let previous: number | undefined
    while (current !== undefined && !visited.has(current)) {
      visited.add(current)
      chain.push(points.get(current)!)
      const next: number | undefined = neighbours.get(current)!.find(key => key !== previous)
      previous = current
      current = next
    }
    if (chain.length < 3) continue
    const first = chain[0]!
    const last = chain[chain.length - 1]!
    const closed = current === start
    if (closed) path.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2)
    else path.moveTo(first.x, first.y)

    for (let i = 0; i < chain.length - 1; i++) {
      const p = chain[i]!
      const q = chain[i + 1]!
      path.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2)
    }
    if (closed) {
      path.quadraticCurveTo(last.x, last.y, (last.x + first.x) / 2, (last.y + first.y) / 2)
      path.closePath()
    } else path.lineTo(last.x, last.y)
  }
  return path
}
