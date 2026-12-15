import type { Human, Position, Resource, World } from '../../types/simulation'
import { indexReliefSight } from '../sight'

export const SIGHT_RADIUS = 12

/** Water bodies and deep ocean change only when the terrain is generated or its hydrology is revised. */
const terrain = new WeakMap<World, {
  tiles: World['tiles']; version: World['hydrologyVersion']; blocked: Uint32Array
}>()

function blockedAreas(world: World): Uint32Array {
  const cached = terrain.get(world)
  if (cached?.tiles === world.tiles && cached.version === world.hydrologyVersion) return cached.blocked
  const stride = world.width + 1
  const blocked = new Uint32Array(stride * (world.height + 1))
  for (let y = 0; y < world.height; y++) {
    let count = 0
    for (let x = 0; x < world.width; x++) {
      const tile = world.tiles[y * world.width + x]
      if (tile.biome === 'deep_water' || tile.freshwater === 'lake') count++
      const i = y * stride + x + 1
      blocked[i + stride] = blocked[i] + count
    }
  }
  terrain.set(world, { tiles: world.tiles, version: world.hydrologyVersion, blocked })
  return blocked
}

interface Entry {
  entity: Human | Resource
  order: number
}

/** Valid only for one decision phase. Humans move and vegetation grows outside this phase. */
export class PerceptionIndex {
  private readonly bins = new Map<number, Entry[]>()
  private readonly columns: number
  private readonly blocked: Uint32Array
  readonly canSee: (witness: Position, actor: Position) => boolean

  constructor(private readonly world: World) {
    this.columns = Math.ceil(world.width / SIGHT_RADIUS)
    this.blocked = blockedAreas(world)
    this.canSee = indexReliefSight(world)
    let order = 0
    for (const resource of world.resources) this.insert(resource, order++)
    // Fauna is scanned live: an earlier decision in the same tick can remove prey.
    order += world.animals.length
    for (const human of world.humans) this.insert(human, order++)
  }

  private insert(entity: Human | Resource, order: number): void {
    const key = Math.floor(entity.y / SIGHT_RADIUS) * this.columns + Math.floor(entity.x / SIGHT_RADIUS)
    let bin = this.bins.get(key)
    if (!bin) this.bins.set(key, bin = [])
    bin.push({ entity, order })
  }

  nearby(position: Position, visit: (entity: Human | Resource, order: number) => void): void {
    const cx = Math.floor(position.x / SIGHT_RADIUS)
    const cy = Math.floor(position.y / SIGHT_RADIUS)
    for (let y = Math.max(0, cy - 1); y <= cy + 1; y++) {
      for (let x = Math.max(0, cx - 1); x <= Math.min(this.columns - 1, cx + 1); x++) {
        const bin = this.bins.get(y * this.columns + x)
        if (!bin) continue
        // Only the central bin fits entirely in the sight rectangle. Keep the
        // traversal order for equal-distance neighbours in the surrounding bins.
        for (const { entity, order } of bin) {
          if (x !== cx && Math.abs(entity.x - position.x) > SIGHT_RADIUS ||
              y !== cy && Math.abs(entity.y - position.y) > SIGHT_RADIUS) continue
          visit(entity, order)
        }
      }
    }
  }

  /** When the whole rectangle is walkable, the approach needs no further movement test. */
  walkableRectangle(a: Position, b: Position): boolean {
    const left = Math.floor(Math.min(a.x, b.x)), right = Math.floor(Math.max(a.x, b.x)) + 1
    const top = Math.floor(Math.min(a.y, b.y)), bottom = Math.floor(Math.max(a.y, b.y)) + 1
    if (left < 0 || top < 0 || right > this.world.width || bottom > this.world.height) return false
    const stride = this.world.width + 1
    return this.blocked[bottom * stride + right] - this.blocked[top * stride + right] ===
      this.blocked[bottom * stride + left] - this.blocked[top * stride + left]
  }
}
