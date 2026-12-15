import type { Position, World } from '../types/simulation'
import { drawCaveSmoke, drawTracks } from './sensoryIllustration'
import { drawCaves } from './landmarkIllustration'
import { forestRevision } from '../engine/forest'
import type { MapBounds } from './camera'
import { EntityIllustrations } from './entityIllustration'
import { createFreshwaterIllustration } from './freshwaterIllustration'
import { BurnedGround, drawFire } from './fireIllustration'
import { drawCraters, drawFallingAsteroids, drawTsunamis } from './disasterIllustration'
import { GroundWeatherIllustration } from './groundWeatherIllustration'
import { createLandscapeSymbols } from './landscapeSymbols'
import { terrainContour } from './terrainContours'
import { createTerrainIllustration } from './terrainIllustration'

export interface MapLayers {
  relief: boolean
  entities: boolean
  labels: boolean
}

type Ink = CanvasRenderingContext2D

const shelf = [
  [-0.38, 'rgba(77,139,144,.12)'],
  [-0.25, 'rgba(75,152,155,.15)'],
  [-0.15, '#28536B'],
  [-0.105, '#32676F'],
  [-0.062, '#42827F'],
  [-0.029, '#619B91'],
] as const

function ocean(ctx: Ink, bounds: MapBounds, world: World): void {
  const { left, top, right, bottom } = bounds
  const water = ctx.createLinearGradient(0, 0, world.width, world.height)
  water.addColorStop(0, '#214853')
  water.addColorStop(0.55, '#1B3B4B')
  water.addColorStop(1, '#193946')
  ctx.fillStyle = water
  ctx.fillRect(left, top, right - left, bottom - top)

  // Sparse curved wavelets break up open water without outlining the simulation grid.
  ctx.beginPath()
  for (let row = Math.floor(top / 11) - 1; row <= Math.ceil(bottom / 11); row++) {
    for (let col = Math.floor(left / 16) - 1; col <= Math.ceil(right / 16); col++) {
      let hash = Math.imul(row, 668265263) ^ Math.imul(col, 374761393) ^ world.seed
      hash = Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0
      if (hash % 5 > 1) continue
      const x = col * 16 + (hash & 127) / 12
      const y = row * 11 + ((hash >>> 10) & 127) / 15
      const span = 1.8 + ((hash >>> 21) & 31) / 19
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + span * 0.36, y + 0.29, x + span * 0.61, y - 0.31, x + span, y - 0.08)
    }
  }
  ctx.lineWidth = 0.095
  ctx.strokeStyle = 'rgba(184,220,205,.25)'
  ctx.stroke()
}

export class CanvasRenderer {
  private readonly entities = new EntityIllustrations()
  get actorMotion() { return this.entities.motion }
  readonly groundWeather: GroundWeatherIllustration
  private readonly coast: Path2D
  private readonly depths: { path: Path2D; color: string }[]
  private readonly paintTerrain: (ctx: Ink) => void
  private readonly paintSymbols: ReturnType<typeof createLandscapeSymbols>
  private readonly ground = new BurnedGround()
  private paintWater?: ReturnType<typeof createFreshwaterIllustration>
  private waterVersion = -1
  private readonly surface = document.createElement('canvas')
  private cache?: {
    left: number
    top: number
    scaleX: number
    scaleY: number
    relief: boolean
    forest: number
    craters: World['craters']
  }

  constructor(private readonly world: World) {
    this.groundWeather = new GroundWeatherIllustration(world)
    const paths = new Map<number, Path2D>()
    const contour = (level: number): Path2D => {
      const previous = paths.get(level)
      if (previous) return previous
      const path = terrainContour(world, level)
      paths.set(level, path)
      return path
    }
    this.coast = contour(0)
    // A bathymetric fill must close around the islands before reaching the map edge.
    let edge = -1
    for (let x = 0; x < world.width; x++) {
      edge = Math.max(edge, world.tiles[x].elevation, world.tiles[(world.height - 1) * world.width + x].elevation)
    }
    for (let y = 1; y < world.height - 1; y++) {
      edge = Math.max(edge, world.tiles[y * world.width].elevation, world.tiles[(y + 1) * world.width - 1].elevation)
    }
    this.depths = shelf.filter(([level]) => level > edge).map(([level, color]) => ({ path: contour(level), color }))
    this.paintTerrain = createTerrainIllustration(world, contour)
    this.paintSymbols = createLandscapeSymbols(world)
  }

  pickTree(point: Position, relief = true, tolerance = 0): (Position & { id: string }) | undefined {
    const x = Math.floor(point.x), y = Math.floor(point.y)
    if (x < 0 || y < 0 || x >= this.world.width || y >= this.world.height) return
    const tile = this.world.tiles[y * this.world.width + x]
    if (!tile?.island || tile.freshwater) return
    const ctx = this.surface.getContext('2d')
    if (!ctx) return
    // The paths are expressed in the sprite's local units, independent of the cache transform.
    ctx.save()
    ctx.resetTransform()
    const tree = this.paintSymbols.pickTree(ctx, point, relief, tolerance)
    ctx.restore()
    return tree
  }

  private paintBackground(ctx: Ink, bounds: MapBounds, relief: boolean, scale: number): void {
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ocean(ctx, bounds, this.world)
    for (const { path, color } of this.depths) {
      ctx.fillStyle = color
      ctx.fill(path, 'evenodd')
      ctx.lineWidth = 0.085
      ctx.strokeStyle = 'rgba(172,211,191,.38)'
      ctx.stroke(path)
    }

    ctx.strokeStyle = '#bad4b8'
    ctx.lineWidth = 0.62
    ctx.stroke(this.coast)
    ctx.save()
    ctx.clip(this.coast, 'evenodd')
    this.paintTerrain(ctx)
    this.ground.draw(ctx)
    drawCraters(ctx, this.world, bounds)
    this.paintSymbols(ctx, relief, bounds, this.ground.cells)
    ctx.restore()
    ctx.strokeStyle = '#ebdbb3'
    ctx.lineWidth = 0.20
    ctx.stroke(this.coast)
    this.paintWater?.(ctx, scale)
  }

  /** Cache a screen-sized patch at the actual output resolution, including a small pan margin. */
  draw(ctx: Ink, layers: MapLayers, scale: number, reducedMotion = false, speed = 1): void {
    const { width, height } = ctx.canvas
    const { a: scaleX, d: scaleY, e, f } = ctx.getTransform()
    if (!width || !height || scaleX <= 0 || scaleY <= 0) return
    const dirty = this.ground.update(this.world)
    const version = this.world.hydrologyVersion ?? 0
    if (version !== this.waterVersion) {
      this.paintWater = createFreshwaterIllustration(this.world)
      this.waterVersion = version
      this.cache = undefined
    }
    const x = Math.round(-e)
    const y = Math.round(-f)
    const padX = Math.min(80, Math.floor(width * 0.06))
    const padY = Math.min(80, Math.floor(height * 0.06))
    const w = Math.max(width, Math.min(4096, width + 2 * padX))
    const h = Math.max(height, Math.min(4096, height + 2 * padY))
    let cache = this.cache
    const forest = forestRevision(this.world)
    if (!cache || cache.scaleX !== scaleX || cache.scaleY !== scaleY || cache.relief !== layers.relief || cache.forest !== forest ||
        cache.craters !== this.world.craters ||
        this.surface.width !== w || this.surface.height !== h || x < cache.left || y < cache.top ||
        x + width > cache.left + w || y + height > cache.top + h) {
      if (this.surface.width !== w) this.surface.width = w
      if (this.surface.height !== h) this.surface.height = h
      const background = this.surface.getContext('2d')
      if (!background) return
      const left = x - Math.floor((w - width) / 2)
      const top = y - Math.floor((h - height) / 2)
      background.setTransform(scaleX, 0, 0, scaleY, -left, -top)
      this.paintBackground(background, {
        left: left / scaleX, top: top / scaleY,
        right: (left + w) / scaleX, bottom: (top + h) / scaleY,
      }, layers.relief, scale)
      cache = this.cache = { left, top, scaleX, scaleY, relief: layers.relief, forest, craters: this.world.craters }
    } else if (dirty) {
      // Only repaint the cache pixels around new burn scars; a growing fire leaves
      // all other trees, contours and coastlines intact in the backing surface.
      const left = Math.max(0, Math.floor(dirty.left * scaleX - cache.left))
      const top = Math.max(0, Math.floor(dirty.top * scaleY - cache.top))
      const right = Math.min(w, Math.ceil(dirty.right * scaleX - cache.left))
      const bottom = Math.min(h, Math.ceil(dirty.bottom * scaleY - cache.top))
      const background = this.surface.getContext('2d')
      if (background && right > left && bottom > top) {
        background.save()
        background.resetTransform()
        background.beginPath()
        background.rect(left, top, right - left, bottom - top)
        background.clip()
        background.setTransform(scaleX, 0, 0, scaleY, -cache.left, -cache.top)
        this.paintBackground(background, {
          left: (left + cache.left) / scaleX, top: (top + cache.top) / scaleY,
          right: (right + cache.left) / scaleX, bottom: (bottom + cache.top) / scaleY,
        }, layers.relief, scale)
        background.restore()
      }
    }

    // One source pixel maps to exactly one output pixel. Actors use the precise camera transform.
    ctx.save()
    ctx.resetTransform()
    ctx.drawImage(this.surface, x - cache.left, y - cache.top, width, height, 0, 0, width, height)
    ctx.restore()
    this.groundWeather.draw(ctx)
    const bounds = { left: -e / scaleX, top: -f / scaleY, right: (width - e) / scaleX, bottom: (height - f) / scaleY }
    if (layers.entities) drawTracks(ctx, this.world, bounds, scale)
    if (layers.relief) drawCaves(ctx, this.world, scale)
    if (this.world.tsunamis?.length) drawTsunamis(ctx, this.world, bounds)
    if (layers.entities) this.entities.draw(ctx, this.world, scale, bounds, reducedMotion, speed)
    if (this.world.fires?.length) drawFire(ctx, this.world, scale, reducedMotion, bounds)
    if (layers.relief) drawCaveSmoke(ctx, this.world, bounds, scale, reducedMotion)
    if (this.world.fallingAsteroids?.length) drawFallingAsteroids(ctx, this.world, scale, reducedMotion, bounds)
  }
}
