import type { Animal, World } from '../types/simulation'
import { terrainContour } from './terrainContours'

export interface MapLayers {
  relief: boolean
  entities: boolean
  labels: boolean
}

type Ink = CanvasRenderingContext2D

// Coordinate hashing keeps decorative marks stationary across pans, zoom levels and redraws.
function variation(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function line(ctx: Ink, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

function ellipse(ctx: Ink, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI)
  ctx.fill()
}

function polygon(ctx: Ink, points: number[], color: string, outline?: string): void {
  ctx.beginPath()
  ctx.moveTo(points[0]!, points[1]!)
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  if (outline) {
    ctx.strokeStyle = outline
    ctx.stroke()
  }
}

function conifer(ctx: Ink, x: number, y: number, height: number, tint: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(height, height)
  ellipse(ctx, 0.12, 0.025, 0.34, 0.075, 'rgba(31,53,39,.21)')
  ctx.lineWidth = 0.045
  ctx.strokeStyle = '#394c39'
  line(ctx, 0.025, -0.22, 0.025, 0.055)
  polygon(ctx, [
    0.015, -1, -0.16, -0.60, -0.10, -0.62, -0.25, -0.35, -0.16, -0.38,
    -0.305, -0.14, -0.1, -0.10, 0.075, -0.09, 0.30, -0.175, 0.16, -0.39,
    0.245, -0.36, 0.112, -0.62, 0.164, -0.62,
  ], tint > 0.55 ? '#406548' : '#3E5C45', '#395340')
  polygon(ctx, [0.015, -0.94, -0.13, -0.61, -0.065, -0.63, -0.21, -0.37, -0.085, -0.42,
    -0.245, -0.17, -0.10, -0.21, -0.018, -0.30, 0.02, -0.48, -0.052, -0.43, 0.009, -0.62,
  ], tint > 0.48 ? '#8b9c68' : '#739063')
  ctx.restore()
}

function peak(ctx: Ink, x: number, y: number, height: number, spread: number, tint: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(spread * height, height)
  const tip = (tint - 0.5) * 0.38
  const ridge = [tip, -1, tip + 0.08, -0.73, tip + 0.035, -0.62, 0.16, -0.41, 0.14, -0.34, 0.32, -0.12]
  polygon(ctx, [-0.89, 0, -0.58, -0.28, -0.51, -0.32, -0.39, -0.52, -0.31, -0.56,
    tip, -1, ...ridge.slice(2), 0.30, -0.065, 0.05, -0.14, -0.11, -0.13, -0.27, -0.02, -0.39, -0.06, -0.62, -0.01,
  ], tint > 0.5 ? '#c9c4a0' : '#b9b795')
  polygon(ctx, [...ridge, 0.46, -0.035, 0.50, -0.10, 0.80, 0.01, 0.70, -0.16, 0.58, -0.24, 0.43, -0.48,
    0.39, -0.49, 0.24, -0.67, 0.19, -0.68,
  ], tint > 0.5 ? '#788472' : '#697e6c')
  ctx.strokeStyle = '#4a5d50'
  ctx.lineWidth = 0.029
  ctx.beginPath()
  ctx.moveTo(-0.84, -0.025)
  ctx.lineTo(-0.53, -0.30)
  ctx.lineTo(-0.46, -0.34)
  ctx.lineTo(-0.35, -0.53)
  ctx.lineTo(-0.29, -0.56)
  ctx.lineTo(tip, -1)
  ctx.lineTo(0.20, -0.67)
  ctx.lineTo(0.25, -0.65)
  ctx.lineTo(0.41, -0.47)
  ctx.lineTo(0.46, -0.42)
  ctx.lineTo(0.74, -0.04)
  ctx.stroke()
  ctx.lineWidth = 0.018
  ctx.strokeStyle = 'rgba(51,66,56,.73)'
  for (let i = 1; i <= 8; i++) {
    const f = i / 11
    const sx = tip + 0.23 * f
    const sy = -0.94 + f * 0.95
    line(ctx, sx, sy, sx + 0.065 + 0.26 * f, sy + 0.11 + 0.16 * f)
  }
  ctx.strokeStyle = 'rgba(86,94,72,.52)'
  line(ctx, tip - 0.035, -0.85, -0.33, -0.38)
  line(ctx, -0.27, -0.44, -0.48, -0.21)
  line(ctx, -0.16, -0.40, -0.29, -0.20)
  ctx.restore()
}

function terrainTint(world: World): HTMLCanvasElement {
  const { width, height, tiles, seed } = world
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, height)
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i]!
    const x = i % width
    const y = Math.floor(i / width)
    const e = tile.elevation
    const nx = tiles[y * width + Math.max(0, x - 1)]!.elevation - tiles[y * width + Math.min(width - 1, x + 1)]!.elevation
    const ny = tiles[Math.max(0, y - 1) * width + x]!.elevation - tiles[Math.min(height - 1, y + 1) * width + x]!.elevation
    const light = Math.max(-20, Math.min(19, (nx * 0.75 + ny) * 145))
    const speck = (variation(x, y, seed) - 0.5) * 8
    const meadow = Math.sin(x * 0.17 + 2.4 * Math.sin(y * 0.19)) * 3.7 + Math.cos(y * 0.48 + x * 0.3) * 2.7
    const coast = 1 - Math.min(1, Math.max(0, (e - 0.032) / 0.098))
    // A translucent ochre wash warms the Atlas biome pigments under the hillshade.
    const pigment = tile.biome === 'rock' ? [100, 116, 139]
      : tile.biome === 'forest' ? [62, 92, 69] : [107, 142, 99]
    const wash = tile.biome === 'forest' ? 0.34 : 0.35
    const red = pigment[0] + (216 - pigment[0]) * wash
    const green = pigment[1] + (202 - pigment[1]) * wash
    const blue = pigment[2] + (155 - pigment[2]) * wash
    const r = red + (230 - red) * coast + meadow + light + speck
    const g = green + (213 - green) * coast + meadow * 0.72 + light + speck
    const b = blue + (184 - blue) * coast + light + speck * 0.8
    const j = i * 4
    image.data[j] = r
    image.data[j + 1] = g
    image.data[j + 2] = b
    image.data[j + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

function paintLandMarks(ctx: Ink, world: World, relief: boolean): void {
  const { width, height, tiles, seed } = world
  // A stippled plate, grass tufts and scree give the flat areas a distinct texture.
  ctx.lineWidth = 0.082
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const tile = tiles[y * width + x]!
      if (!tile.island) continue
      const a = variation(x, y, seed + 31)
      const b = variation(x, y, seed + 1277)
      const px = x + a
      const py = y + b
      ctx.fillStyle = a > 0.5 ? 'rgba(62,79,51,.24)' : 'rgba(243,232,183,.42)'
      ctx.fillRect(px, py, 0.09 + b * 0.10, 0.085)
      if (tile.biome === 'grass' && a > 0.68) {
        ctx.strokeStyle = 'rgba(75,97,64,.42)'
        line(ctx, px - 0.26, py - 0.14, px - 0.09, py)
        line(ctx, px + 0.06, py, px + 0.20, py - 0.24)
        if (a > 0.86) line(ctx, px + 0.29, py + 0.01, px + 0.44, py - 0.10)
      }
    }
  }
  if (!relief) return
  // Draw the base of each symbol in latitude order for natural occlusion.
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const a = variation(x, y, seed + 257)
      const b = variation(x, y, seed + 2331)
      const tile = tiles[y * width + x]!
      if (tile.biome === 'forest' && a > 0.54) {
        conifer(ctx, x + a, y + b, 1.08 + b * 1.45, variation(x, y, seed + 212))
      } else if (tile.biome === 'grass' && a > 0.989 && tile.elevation > 0.14) {
        conifer(ctx, x + a, y + b, 1.2 + b * 0.7, a)
      } else if (tile.biome === 'rock' && x % 3 === 0 && y % 3 === 0 && a > 0.30) {
        peak(ctx, x + a * 1.5, y + b, 2.1 + b * 2.55 + tile.elevation * 0.7, 0.68 + a * 0.35, b)
      }
    }
  }
}

function drawAnimal(ctx: Ink, animal: Animal, scale: number): void {
  ctx.translate(animal.x, animal.y)
  const size = Math.max(1, Math.min(2.5, 3.6 / scale))
  ctx.scale(size, size)
  const fur = animal.species === 'wolf' ? '#5d6561' : '#D6D3D1'
  const ink = animal.species === 'wolf' ? '#1E293B' : '#514d3b'
  ellipse(ctx, 0, 0.51, 0.94, 0.23, 'rgba(46,54,42,.30)')
  ctx.lineWidth = 0.14
  ctx.strokeStyle = ink
  ctx.lineCap = 'round'
  if (animal.species === 'rabbit') {
    ellipse(ctx, -0.16, 0.12, 0.47, 0.30, '#5d6655')
    ellipse(ctx, -0.17, 0.02, 0.43, 0.27, '#d6d3bd')
    ellipse(ctx, 0.23, -0.17, 0.22, 0.19, '#e1d7c0')
    ellipse(ctx, 0.11, -0.39, 0.067, 0.22, '#d8cdb3')
    ellipse(ctx, 0.26, -0.39, 0.06, 0.28, '#c6b99b')
    return
  }
  line(ctx, -0.58, 0.03, -0.70, 0.51)
  line(ctx, -0.41, 0.08, -0.33, 0.50)
  line(ctx, 0.31, 0.05, 0.28, 0.50)
  line(ctx, 0.43, 0.01, 0.54, 0.49)
  polygon(ctx, [-0.84, -0.15, -0.63, -0.39, -0.23, -0.35, 0.25, -0.33, 0.43, -0.63,
    0.68, -0.67, 0.94, -0.48, 0.83, -0.38, 0.62, -0.42, 0.50, -0.12, 0.40, 0.14,
  -0.30, 0.18, -0.68, 0.11,
  ], fur, ink)
  if (animal.species === 'deer') {
    ctx.lineWidth = 0.085
    line(ctx, 0.49, -0.61, 0.30, -1)
    line(ctx, 0.40, -0.78, 0.16, -0.85)
    line(ctx, 0.62, -0.65, 0.67, -1.10)
    line(ctx, 0.66, -0.88, 0.81, -1.02)
  } else {
    polygon(ctx, [-0.67, -0.30, -0.95, -0.21, -1.24, -0.34, -1.1, -0.05, -0.79, 0.06], fur, ink)
    polygon(ctx, [0.41, -0.62, 0.46, -0.91, 0.63, -0.64], ink)
  }
}

export class CanvasRenderer {
  private readonly contours = new Map<number, Path2D>()
  private landTint: HTMLCanvasElement | undefined
  private cachedPlate: HTMLCanvasElement | undefined
  private cachedRelief = true
  private cachedDensity = 0

  constructor(private readonly world: World) { }

  private contour(level: number): Path2D {
    let path = this.contours.get(level)
    if (!path) {
      path = terrainContour(this.world, level)
      this.contours.set(level, path)
    }
    return path
  }

  private makePlate(density: number, relief: boolean): HTMLCanvasElement {
    const { width, height } = this.world
    const plate = document.createElement('canvas')
    plate.width = width * density
    plate.height = height * density
    const ctx = plate.getContext('2d')!
    ctx.scale(density, density)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    // Transparent washes reveal the same ocean continuously on both sides of the plate.
    const depths = [-0.47, -0.37, -0.29, -0.225, -0.17, -0.125, -0.089, -0.057, -0.029]
    // Only closed offshore contours receive ink. This also keeps the cached plate
    // seamless when a seed places an islet close to the edge of the world.
    let highestEdge = -1
    for (let x = 0; x < width; x++) {
      highestEdge = Math.max(highestEdge, this.world.tiles[x]!.elevation,
        this.world.tiles[(height - 1) * width + x]!.elevation)
    }
    for (let y = 1; y < height - 1; y++) {
      highestEdge = Math.max(highestEdge, this.world.tiles[y * width]!.elevation,
        this.world.tiles[(y + 1) * width - 1]!.elevation)
    }
    for (const [index, depth] of depths.entries()) {
      if (depth <= highestEdge) continue
      const path = this.contour(depth)
      if (index === 5) {
        ctx.fillStyle = '#28536B'
        ctx.fill(path, 'evenodd')
      }
      ctx.fillStyle = index < 3 ? 'rgba(99,158,153,.024)' : 'rgba(103,173,160,.095)'
      ctx.fill(path, 'evenodd')
      ctx.strokeStyle = index < 3 ? 'rgba(137,177,168,.20)' : 'rgba(143,192,177,.43)'
      ctx.lineWidth = index === 6 ? 0.14 : 0.095
      ctx.stroke(path)
    }
    const land = this.contour(0)
    ctx.fillStyle = '#E6D5B8'
    ctx.fill(land, 'evenodd')
    ctx.save()
    ctx.clip(land, 'evenodd')
    this.landTint ??= terrainTint(this.world)
    ctx.drawImage(this.landTint, 0, 0, width, height)
    if (relief) {
      for (const level of [0.11, 0.18, 0.25, 0.32, 0.39, 0.46, 0.53, 0.60, 0.67, 0.74, 0.81, 0.88, 0.95]) {
        ctx.strokeStyle = level < 0.24 ? 'rgba(93,102,62,.27)' : 'rgba(72,85,61,.34)'
        ctx.lineWidth = 0.105
        ctx.stroke(this.contour(level))
      }
    }
    paintLandMarks(ctx, this.world, relief)
    ctx.restore()
    ctx.lineWidth = 0.45
    ctx.strokeStyle = '#d7c6a0'
    ctx.stroke(land)
    ctx.strokeStyle = '#f4e4bd'
    ctx.lineWidth = 0.19
    ctx.stroke(land)
    return plate
  }

  private ocean(ctx: Ink): void {
    const m = ctx.getTransform()
    const left = -m.e / m.a
    const top = -m.f / m.d
    const width = ctx.canvas.width / m.a
    const height = ctx.canvas.height / m.d
    ctx.fillStyle = '#1B3B4B'
    ctx.fillRect(left, top, width, height)
    const grid = 12
    ctx.strokeStyle = 'rgba(154,190,179,.075)'
    ctx.lineWidth = 0.08
    ctx.beginPath()
    for (let x = Math.floor(left / grid) * grid; x <= left + width; x += grid) {
      ctx.moveTo(x, top)
      ctx.lineTo(x, top + height)
    }
    for (let y = Math.floor(top / grid) * grid; y <= top + height; y += grid) {
      ctx.moveTo(left, y)
      ctx.lineTo(left + width, y)
    }
    ctx.stroke()
    const majorGrid = grid * 2
    ctx.strokeStyle = 'rgba(174,193,171,.27)'
    ctx.lineWidth = 0.12
    ctx.beginPath()
    for (let x = Math.floor(left / majorGrid) * majorGrid; x <= left + width; x += majorGrid) {
      for (let y = Math.floor(top / majorGrid) * majorGrid; y <= top + height; y += majorGrid) {
        ctx.moveTo(x - 0.55, y)
        ctx.lineTo(x + 0.55, y)
        ctx.moveTo(x, y - 0.55)
        ctx.lineTo(x, y + 0.55)
      }
    }
    ctx.stroke()
    // Short, irregular crest marks are tiled in world space to avoid a visible map border.
    ctx.strokeStyle = 'rgba(151,183,170,.27)'
    ctx.lineWidth = 0.10
    ctx.beginPath()
    for (let gy = Math.floor(top / 7) - 1; gy < Math.ceil((top + height) / 7) + 1; gy++) {
      for (let gx = Math.floor(left / 9) - 1; gx < Math.ceil((left + width) / 9) + 1; gx++) {
        const a = variation(gx, gy, this.world.seed + 47)
        if (a < 0.59) continue
        const b = variation(gx, gy, this.world.seed + 651)
        const x = gx * 9 + a * 7
        const y = gy * 7 + b * 6
        const length = 0.85 + 1.65 * b
        ctx.moveTo(x, y)
        ctx.quadraticCurveTo(x + length * 0.3, y + 0.15, x + length * 0.54, y - 0.045)
        ctx.quadraticCurveTo(x + length * 0.75, y + 0.075, x + length, y - 0.015)
        if (a > 0.86) {
          ctx.moveTo(x + 0.40, y + 0.42)
          ctx.quadraticCurveTo(x + 0.78, y + 0.50, x + 1.22, y + 0.38)
        }
      }
    }
    ctx.stroke()
  }

  private drawEntities(ctx: Ink, scale: number): void {
    for (const berry of this.world.resources) {
      if (berry.regrowthRemaining > 0) continue
      const color = berry.kind === 'berry_safe' ? '#F59E0B' : '#A855F7'
      const outline = berry.kind === 'berry_safe' ? '#745726' : '#684965'
      const radius = Math.max(0.27, Math.min(0.55, 1.9 / scale))
      for (const [dx, dy] of [[-0.34, 0.07], [0, -0.27], [0.32, 0.07]] as const) {
        ellipse(ctx, berry.x + dx, berry.y + dy, radius + 0.11, radius + 0.10, outline)
        ellipse(ctx, berry.x + dx, berry.y + dy - 0.035, radius * 0.81, radius * 0.77, color)
      }
    }
    for (const animal of this.world.animals) {
      ctx.save()
      drawAnimal(ctx, animal, scale)
      ctx.restore()
    }
    for (const person of this.world.humans) {
      const { x, y } = person
      const size = Math.max(0.92, Math.min(3.1, 5.9 / scale))
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(size, size)
      ellipse(ctx, 0.10, 0.48, 0.87, 0.22, 'rgba(47,52,38,.34)')
      ctx.lineWidth = 0.10
      polygon(ctx, [-0.25, -0.26, -0.50, 0.05, -0.58, 0.28, -0.28, 0.29, -0.19, 0.27, -0.19, 0.53,
      -0.03, 0.56, 0.08, 0.27, 0.17, 0.53, 0.32, 0.52, 0.27, 0.20, 0.57, 0.25, 0.53, 0.05, 0.23, -0.26],
        '#eee1ae', '#4f533e')
      ellipse(ctx, 0, -0.51, 0.33, 0.36, '#505642')
      ellipse(ctx, -0.015, -0.54, 0.255, 0.27, '#fef3c7')
      ctx.restore()
    }
  }

  /** Caller supplies world-to-canvas transform, including the backing store pixel ratio. */
  draw(ctx: Ink, layers: MapLayers, scale: number): void {
    const density = Math.min(11, Math.max(6, Math.ceil(ctx.getTransform().a / 3) * 3))
    if (!this.cachedPlate || this.cachedRelief !== layers.relief || density > this.cachedDensity * 1.45) {
      this.cachedPlate = this.makePlate(density, layers.relief)
      this.cachedRelief = layers.relief
      this.cachedDensity = density
    }
    ctx.save()
    this.ocean(ctx)
    ctx.drawImage(this.cachedPlate, 0, 0, this.world.width, this.world.height)
    if (layers.entities) this.drawEntities(ctx, scale)
    ctx.restore()
  }
}
