import type { AgentPerception } from '../brain/AgentBrain'
import type { IlluminationNavigation } from './routes'

export const terrainCell = { unseen: 0, open: 1, water: 2, closed: 3, outside: 4 } as const
const side = 8
const maxPatches = 96

/** An 8 × 8 patch uses two 32-bit words for visibility and two for land. */
interface TerrainPatch {
  x: number
  y: number
  seen: [number, number]
  land: [number, number]
}
export type ExplorationMemory = TerrainPatch[]
// The normal atlas fits in two 16-bit axes, including its one-cell margin. Larger imported maps stay unambiguous.
export function terrainKey(x: number, y: number): number | string {
  return x >= -1 && x < 65535 && y >= -1 && y < 65535 ? (y + 1) * 65536 + x + 1 : x + ',' + y
}
export type RememberedTerrain = (x: number, y: number) => number
const charts = new WeakMap<ExplorationMemory, Map<number | string, TerrainPatch>>()
function index(memory: ExplorationMemory): Map<number | string, TerrainPatch> {
  let indexed = charts.get(memory)
  if (!indexed) {
    indexed = new Map(memory.map(p => [terrainKey(p.x, p.y), p]))
    charts.set(memory, indexed)
  }
  return indexed
}

/** Consecutive decisions use only terrain actually seen. Dynamic occupants and flames are checked on each route. */
const observations = new WeakMap<IlluminationNavigation, ExplorationMemory>()
export function rememberTerrain(view: AgentPerception, previous?: ExplorationMemory, limit = maxPatches): ExplorationMemory | undefined {
  const nav = view.navigation
  if (!nav || view.canoe?.aboard) return previous
  const existing = observations.get(nav)
  if (existing) return existing
  const known = previous ? index(previous) : undefined
  const touched = new Map<number | string, TerrainPatch>()
  const cells = nav.ground ?? nav.cells
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === terrainCell.unseen) continue
    const x = nav.left + i % nav.size, y = nav.top + Math.floor(i / nav.size)
    const px = Math.floor(x / side), py = Math.floor(y / side), id = terrainKey(px, py)
    let patch = touched.get(id)
    if (!patch) {
      const old = known?.get(id)
      patch = { x: px, y: py, seen: old ? [...old.seen] : [0, 0], land: old ? [...old.land] : [0, 0] }
      touched.set(id, patch)
    }
    const bit = (y - py * side) * side + x - px * side, word = bit >>> 5, mask = 1 << (bit & 31)
    patch.seen[word] = (patch.seen[word] | mask) >>> 0
    patch.land[word] = (cells[i] === terrainCell.open ? patch.land[word] | mask : patch.land[word] & ~mask) >>> 0
  }
  if (previous && [...touched].every(([id, patch]) => {
    const old = known?.get(id)
    return old && old.seen[0] === patch.seen[0] && old.seen[1] === patch.seen[1] &&
      old.land[0] === patch.land[0] && old.land[1] === patch.land[1]
  })) {
    observations.set(nav, previous)
    return previous
  }
  const older = previous?.filter(p => !touched.has(terrainKey(p.x, p.y))) ?? []
  const memory = [...older, ...touched.values()].slice(-limit)
  observations.set(nav, memory)
  return memory
}

export function recalledTerrain(memory: ExplorationMemory): RememberedTerrain {
  const known = index(memory)
  return (x, y) => {
    const px = Math.floor(x / side), py = Math.floor(y / side), patch = known.get(terrainKey(px, py))
    if (!patch) return terrainCell.unseen
    const bit = (y - py * side) * side + x - px * side, word = bit >>> 5, mask = 1 << (bit & 31)
    return patch.land[word] & mask ? terrainCell.open : patch.seen[word] & mask ? terrainCell.closed : terrainCell.unseen
  }
}

export function validExplorationMemory(value: unknown, width: number, height: number): value is ExplorationMemory {
  const word = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff
  const words = (a: unknown): a is [number, number] => Array.isArray(a) && a.length === 2 && word(a[0]) && word(a[1])
  const used = new Set<number | string>()
  if (!Array.isArray(value) || value.length > maxPatches) return false
  for (const p of value as unknown[]) {
    if (!p || typeof p !== 'object' || !('x' in p) || !('y' in p) || !('seen' in p) || !('land' in p) ||
        typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isInteger(p.x) || !Number.isInteger(p.y) ||
        p.x < -1 || p.y < -1 || p.x > Math.floor(width / side) || p.y > Math.floor(height / side) || !words(p.seen) || !words(p.land)) return false
    const id = terrainKey(p.x, p.y)
    if (used.has(id) || !(p.seen[0] || p.seen[1]) || (p.land[0] & ~p.seen[0]) || (p.land[1] & ~p.seen[1])) return false
    const left = p.x * side, top = p.y * side
    if (left < 0 || top < 0 || left + side > width || top + side > height) {
      for (let bit = 0; bit < 64; bit++) {
        const flag = 1 << (bit & 31), word = bit >>> 5
        if (!(p.seen[word] & flag)) continue
        const x = left + bit % side, y = top + Math.floor(bit / side)
        if (x < -1 || x > width || y < -1 || y > height ||
            ((x < 0 || x >= width || y < 0 || y >= height) && (p.land[word] & flag))) return false
      }
    }
    used.add(id)
  }
  return true
}
