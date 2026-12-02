import { paintHearthBed } from './landmarkIllustration'
import type { World } from '../types/simulation'
import { rootedTreesAt } from '../engine/forest'
import type { MapBounds } from './camera'

type Ink = CanvasRenderingContext2D

/** Overlapping washes share a single fill, so a burnt clearing has no seams between tiles. */
export class BurnedGround {
  readonly cells = new Set<number>()
  private rim = new Path2D()
  private charcoal = new Path2D()
  private ash = new Path2D()
  private count = 0

  update(world: World): MapBounds | undefined {
    const scars = world.burnScars ?? []
    let dirty: MapBounds | undefined
    if (scars.length < this.count) {
      this.cells.clear()
      this.rim = new Path2D()
      this.charcoal = new Path2D()
      this.ash = new Path2D()
      this.count = 0
      dirty = { left: 0, top: 0, right: world.width, bottom: world.height }
    }
    for (let i = this.count; i < scars.length; i++) {
      const cell = scars[i]
      if (this.cells.has(cell)) continue
      this.cells.add(cell)
      const hash = Math.imul(cell ^ world.seed, 0x9e3779b1) >>> 0
      const x = cell % world.width + 0.5
      const y = Math.floor(cell / world.width) + 0.5
      const r = 0.77 + (hash & 15) / 75
      const angle = ((hash >>> 12) & 31) / 20
      this.rim.moveTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r)
      this.rim.ellipse(x, y, r, r * 0.79, angle, 0, Math.PI * 2)
      this.charcoal.moveTo(x + Math.cos(angle) * r * 0.77, y + Math.sin(angle) * r * 0.77)
      this.charcoal.ellipse(x, y, r * 0.77, r * 0.57, angle, 0, Math.PI * 2)
      if ((hash >>> 10) % 4 === 0) {
        this.ash.moveTo(x - 0.27, y + 0.15)
        this.ash.quadraticCurveTo(x + 0.03, y + 0.08, x + 0.32, y - 0.12)
      }
      // Include each actual crown, even if a very tall pine stood on the charred tile.
      const trees = rootedTreesAt(world, cell)
      const radius = Math.max(5, ...trees.map(tree => tree.width * .55 + 1))
      const height = Math.max(6, ...trees.map(tree => tree.height + 1))
      if (!dirty) dirty = { left: x - radius, top: y - height, right: x + radius, bottom: y + 2 }
      else {
        dirty.left = Math.min(dirty.left, x - radius)
        dirty.right = Math.max(dirty.right, x + radius)
        dirty.top = Math.min(dirty.top, y - height)
        dirty.bottom = Math.max(dirty.bottom, y + 2)
      }
    }
    this.count = scars.length
    return dirty
  }

  draw(ctx: Ink): void {
    if (!this.count) return
    ctx.fillStyle = '#846c51'
    ctx.fill(this.rim)
    ctx.fillStyle = '#575348'
    ctx.fill(this.charcoal)
    ctx.lineWidth = 0.11
    ctx.strokeStyle = '#b3a28a'
    ctx.stroke(this.ash)
  }
}

/** Flame movement uses simulation time; stopping the clock also stops the fire drawing. */
export function drawFire(ctx: Ink, world: World, scale: number, reducedMotion: boolean, bounds: MapBounds): void {
  if (!world.fires?.length) return
  const outer = new Path2D(), warm = new Path2D(), core = new Path2D()
  const time = reducedMotion ? 0 : world.elapsedSeconds
  for (const { cell, intensity, hearth } of world.fires) {
    const x = cell % world.width + 0.5, y = Math.floor(cell / world.width) + 0.6
    if (x < bounds.left - 4 || x > bounds.right + 4 || y < bounds.top - 2 || y > bounds.bottom + 8) continue
    const seed = Math.imul(cell ^ world.seed, 0x9e3779b1) >>> 0
    const phase = ((seed >>> 4) % 628) / 100
    const flicker = Math.sin(time * 4.2 + phase) * 0.08 + Math.sin(time * 2.7 + 2 * phase) * 0.04
    const heat = Math.max(0, Math.min(1, intensity))
    if (hearth) {
      const unit = Math.max(.095, .85 / scale)
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(unit, unit)
      paintHearthBed(ctx)
      ctx.restore()
    }
    const size = hearth ? 1.15 : world.tiles[cell]?.biome === 'forest' ? 3.2 : 1.9
    const h = Math.max(8 / scale, size) * (0.56 + 0.44 * heat) * (1 + flicker)
    const w = h * 0.34
    const lean = w * (0.16 + 0.28 * Math.sin(time * 3.6 + phase))
    // Three ink separations for every visible flame, independent of the number of cells.
    outer.moveTo(x, y)
    outer.bezierCurveTo(x - w * 1.4, y, x - w * 1.2, y - h * 0.38, x - w * 0.64, y - h * 0.68)
    outer.quadraticCurveTo(x - w * 0.62, y - h * 0.4, x - w * 0.28, y - h * 0.39)
    outer.bezierCurveTo(x - w * 0.33, y - h * 0.62, x + lean + w * 0.64, y - h * 0.71, x + lean, y - h)
    outer.bezierCurveTo(x + w * 1.39, y - h * 0.73, x + w * 0.56, y - h * 0.45, x + w * 0.72, y - h * 0.35)
    outer.quadraticCurveTo(x + w * 0.99, y - h * 0.46, x + w * 0.96, y - h * 0.52)
    outer.bezierCurveTo(x + w * 1.42, y - h * 0.19, x + w * 0.8, y, x, y)
    outer.closePath()
    warm.moveTo(x, y - h * 0.025)
    warm.quadraticCurveTo(x - w * 0.84, y - h * 0.07, x - w * 0.55, y - h * 0.42)
    warm.quadraticCurveTo(x - w * 0.3, y - h * 0.25, x + lean, y - h * 0.64)
    warm.bezierCurveTo(x + w * 0.15, y - h * 0.42, x + w * 1.32, y - h * 0.12, x, y - h * 0.025)
    warm.closePath()
    core.moveTo(x, y - h * 0.04)
    core.quadraticCurveTo(x - w * 0.45, y - h * 0.12, x + w * 0.10, y - h * 0.30)
    core.quadraticCurveTo(x + w * 0.65, y - h * 0.09, x, y - h * 0.04)
    core.closePath()
  }
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#873f2f'
  ctx.lineWidth = Math.max(0.10, 0.8 / scale)
  ctx.stroke(outer)
  ctx.fillStyle = '#dc5d2e'
  ctx.fill(outer)
  ctx.fillStyle = '#ffae44'
  ctx.fill(warm)
  ctx.fillStyle = '#ffedaf'
  ctx.fill(core)
  ctx.restore()
}
