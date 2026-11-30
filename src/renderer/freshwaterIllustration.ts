import type { Position, World } from '../types/simulation'
import { terrainContour } from './terrainContours'

/** Rebuild these vector paths only when the player changes the watershed. */
export function createFreshwaterIllustration(world: World) {
  const { tiles, width, height } = world
  const field = new Float32Array(tiles.length)
  const lakeField = new Float32Array(tiles.length)
  const springs: Position[] = []
  const ripples = new Path2D()
  const currents = new Path2D()
  let hasWater = false
  let hasLake = false
  const phase = ((world.seed >>> 4) % 625) / 100

  // Streams drain along a cell graph. Both banks follow the same gentle bend,
  // always within half a tile per axis, including at a diagonal confluence.
  function bend({ x, y }: Position): Position {
    return {
      x: x + 0.31 * Math.sin(y * 0.56 + x * 0.18 + phase) + 0.14 * Math.sin(y * 0.94 - x * 0.22),
      y: y + 0.31 * Math.sin(x * 0.61 + y * 0.15 - phase) + 0.14 * Math.sin(x * 1.07 - y * 0.16),
    }
  }

  // Overlapping kernels join single-tile diagonal streams and soften the lake's shoreline.
  function deposit(index: number, strength: number, isLake: boolean) {
    const cx = index % width
    const cy = Math.floor(index / width)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, y = cy + dy
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        const distance = Math.abs(dx) + Math.abs(dy)
        const weight = distance === 0 ? 0.42 : distance === 1 ? 0.10 : 0.045
        const i = y * width + x
        field[i] += strength * weight
        if (isLake) lakeField[i] += weight
      }
    }
  }

  tiles.forEach((tile, i) => {
    const kind = tile.freshwater
    if (!kind) return
    hasWater = true
    const x = i % width + 0.5, y = Math.floor(i / width) + 0.5
    const strength = kind === 'river'
      ? 1.06 - 0.15 * tile.elevation + 0.08 * Math.sin(x * 0.42 + y * 0.31 + phase)
      : 1
    deposit(i, strength, kind === 'lake')
    if (kind === 'spring') springs.push(bend({ x, y }))
    if (kind === 'lake') {
      hasLake = true
      const hash = Math.imul(i ^ world.seed, 0x9e3779b1) >>> 0
      if (hash % 7 === 0) {
        const length = 0.7 + (hash % 17) / 22
        ripples.moveTo(x - length, y)
        ripples.bezierCurveTo(x - length / 3, y + 0.19, x + length / 3, y - 0.12, x + length, y - 0.05)
      }
    }
    if (kind === 'river') {
      // Extend the outlet to the first saltwater cell so the beach ink cannot seal it off.
      let mouth: number | undefined
      let mouthDistance = Infinity
      let downhill = i
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= width) continue
          const n = i + dx + dy * width
          const neighbour = tiles[n]
          if (!neighbour) continue
          if (neighbour.freshwater && neighbour.elevation < tiles[downhill].elevation) downhill = n
          const distance = Math.abs(dx) + Math.abs(dy)
          if (!neighbour.island && (distance < mouthDistance ||
              (distance === mouthDistance && mouth !== undefined && neighbour.elevation > tiles[mouth].elevation))) {
            mouth = n
            mouthDistance = distance
          }
        }
      }
      if (mouth !== undefined) deposit(mouth, 0.8, false)
      if (downhill !== i && (Math.imul(i ^ world.seed, 0x9e3779b1) >>> 0) % 4 === 0) {
        const dx = downhill % width - i % width, dy = Math.floor(downhill / width) - Math.floor(i / width)
        const start = bend({ x: x - dx * 0.26, y: y - dy * 0.26 })
        const mid = bend({ x: x + dx * 0.31 + dy * 0.12, y: y + dy * 0.31 - dx * 0.12 })
        const end = bend({ x: x + dx * 0.86, y: y + dy * 0.86 })
        currents.moveTo(start.x, start.y)
        currents.quadraticCurveTo(mid.x, mid.y, end.x, end.y)
      }
    }
  })

  if (!hasWater) return () => {}
  const outline = terrainContour(world, 0.285, field, bend)
  const deep = hasLake ? terrainContour(world, 0.75, lakeField, bend) : undefined
  return (ctx: CanvasRenderingContext2D, scale: number) => {
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#597f72'
    ctx.lineWidth = 0.58
    ctx.stroke(outline)
    ctx.strokeStyle = '#d1d6ac'
    ctx.lineWidth = 0.26
    ctx.stroke(outline)
    ctx.fillStyle = '#68bfbd'
    ctx.fill(outline, 'evenodd')
    ctx.strokeStyle = '#a4d8c8'
    ctx.lineWidth = 0.11
    ctx.stroke(currents)
    if (deep) {
      ctx.fillStyle = '#519eaa'
      ctx.fill(deep, 'evenodd')
      ctx.save()
      ctx.clip(deep, 'evenodd')
      ctx.strokeStyle = '#b7ded1'
      ctx.lineWidth = 0.12
      ctx.stroke(ripples)
      ctx.restore()
    }
    // A spring is one physical tile. Keep its map symbol legible at archipelago scale.
    const radius = Math.max(1.05, 3.5 / scale)
    for (const { x, y } of springs) {
      ctx.beginPath()
      ctx.ellipse(x, y, radius, radius * 0.65, -0.15, 0, Math.PI * 2)
      ctx.fillStyle = '#337e84'
      ctx.fill()
      ctx.strokeStyle = '#dbedcb'
      ctx.lineWidth = radius * 0.18
      ctx.stroke()
      ctx.beginPath()
      ctx.ellipse(x, y, radius * 0.46, radius * 0.28, -0.15, 0, Math.PI * 2)
      ctx.fillStyle = '#e2f6d9'
      ctx.fill()
    }
    ctx.restore()
  }
}
