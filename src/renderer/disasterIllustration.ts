import type { World } from '../types/simulation'
import type { MapBounds } from './camera'
import { ink } from './atlasInk'
import { ASTEROID_FALL_SECONDS } from '../engine/disasterTerrain'

type Ink = CanvasRenderingContext2D
const tau = Math.PI * 2
const rim = 'M-98 -9Q-95 -38 -70 -61Q-39 -83 -10 -79Q17 -87 40 -72Q69 -68 82 -45Q100 -25 95 -1Q103 22 77 40Q61 66 30 72Q0 88 -28 75Q-65 76 -80 50Q-102 28 -98 -9Z'

/** These scars belong to the cached ground, beneath vegetation and living individuals. */
export function drawCraters(ctx: Ink, world: World, bounds: MapBounds): void {
  if (!world.craters?.length) return
  for (const crater of world.craters) {
    const { x, y, radius } = crater
    if (x + radius < bounds.left || x - radius > bounds.right || y + radius < bounds.top || y - radius > bounds.bottom) continue
    const index = Math.floor(y) * world.width + Math.floor(x)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(((Math.imul(world.seed ^ index, 19081) >>> 0) % 17 - 8) * 0.02)
    ctx.scale(radius * 0.01, radius * 0.01)
    ink(ctx, rim, '#9b8261', '#665a49', 2.4)
    ink(ctx, 'M-85 -12Q-77 -51 -43 -58Q-16 -75 15 -65Q47 -68 67 -43Q90 -22 77 4Q68 35 33 46Q-5 60 -39 46Q-83 43 -85 -12Z',
      crater.depth > 0.23 ? '#504c42' : '#655e4c')
    ink(ctx, 'M-66 3Q-41 -17 -9 -18Q21 -22 42 -11Q61 -5 72 -17Q75 6 54 22Q29 43 -3 45Q-36 47 -55 32Z', '#776c54')
    ink(ctx, 'M-90 19Q-67 55 -38 58Q-1 75 29 62Q62 55 82 32Q63 64 32 70Q-5 84 -33 70Q-74 66 -90 19Z', '#c4ae85')
    ink(ctx, 'M-76 -34Q-57 -55 -32 -56M-9 -63Q8 -66 23 -60M34 56Q51 49 58 43M-31 18L-21 17M3 26L12 25',
      'transparent', '#a59471', 2.4)
    ctx.restore()
  }
}

type Wave = NonNullable<World['tsunamis']>[number]
interface Breakers {
  step: number
  front: number[]
  shore: Path2D
  swell: Path2D
  foam: Path2D
  ripples: Path2D
  bounds: MapBounds
}
const breakers = new WeakMap<Wave, Breakers>()
const forwardNeighbors = [[1, 0], [0, 1], [1, 1], [-1, 1]] as const

/** Only this step's wet cells are painted. A previous wave path is dry again. */
function wavePaths(world: World, wave: Wave): Breakers {
  const prior = breakers.get(wave)
  if (prior && prior.step === wave.step && prior.front === wave.front) return prior
  const shore = new Path2D(), swell = new Path2D(), foam = new Path2D(), ripples = new Path2D()
  const cells = new Set(wave.front)
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const cell of wave.front) {
    const col = cell % world.width, row = Math.floor(cell / world.width)
    bounds.left = Math.min(bounds.left, col)
    bounds.top = Math.min(bounds.top, row)
    bounds.right = Math.max(bounds.right, col + 1)
    bounds.bottom = Math.max(bounds.bottom, row + 1)
    shore.rect(col, row, 1, 1)
    const x = col + 0.5, y = row + 0.5
    const dx = x - wave.x, dy = y - wave.y
    const length = Math.hypot(dx, dy)
    const nx = length ? dx / length : 0, ny = length ? dy / length : -1
    // A tangent crest points away from the origin. Its small trough breaks up the tile contours.
    const tipX = x + nx * 0.19, tipY = y + ny * 0.19
    const grain = Math.imul(cell ^ world.seed, 0x9e3779b1) >>> 0
    for (const [ox, oy] of forwardNeighbors) {
      if (col + ox < 0 || col + ox >= world.width || !cells.has(cell + ox + oy * world.width)) continue
      if (ox && oy && (cells.has(cell + ox) || cells.has(cell + oy * world.width))) continue
      // Join adjacent wet cells into a water ridge. Never bridge separated sections across dry ground.
      swell.moveTo(x, y)
      swell.quadraticCurveTo(x + ox * 0.5 + nx * 0.13, y + oy * 0.5 + ny * 0.13, x + ox, y + oy)
      if (grain % 7 !== 0) {
        foam.moveTo(tipX, tipY)
        foam.quadraticCurveTo(tipX + ox * 0.48 + nx * 0.17, tipY + oy * 0.48 + ny * 0.17, tipX + ox, tipY + oy)
      }
    }
    if (wave.front.length < 3 || grain % 4 === 0) {
      foam.moveTo(tipX + ny * 0.31, tipY - nx * 0.31)
      foam.quadraticCurveTo(tipX + nx * 0.18, tipY + ny * 0.18, tipX - ny * 0.31, tipY + nx * 0.31)
      ripples.moveTo(x - nx * 0.17 + ny * 0.3, y - ny * 0.17 - nx * 0.3)
      ripples.quadraticCurveTo(x - nx * 0.04, y - ny * 0.04, x - nx * 0.17 - ny * 0.3, y - ny * 0.17 + nx * 0.3)
    }
  }
  const paths = { step: wave.step, front: wave.front, shore, swell, foam, ripples, bounds }
  breakers.set(wave, paths)
  return paths
}

export function drawTsunamis(ctx: Ink, world: World, bounds: MapBounds): void {
  if (!world.tsunamis?.length) return
  ctx.save()
  ctx.lineCap = 'round'
  for (const wave of world.tsunamis) {
    const paths = wavePaths(world, wave), area = paths.bounds
    if (area.left > bounds.right || area.right < bounds.left || area.top > bounds.bottom || area.bottom < bounds.top) continue
    ctx.fillStyle = `rgba(30,123,142,${0.26 + 0.14 * wave.charge})`
    ctx.fill(paths.shore)
    ctx.lineWidth = 0.58 + 0.22 * wave.charge
    ctx.strokeStyle = '#438f9b'
    ctx.stroke(paths.swell)
    ctx.lineWidth = 0.15 + 0.13 * wave.charge
    ctx.strokeStyle = '#d1f6e5'
    ctx.stroke(paths.foam)
    ctx.lineWidth = 0.1
    ctx.strokeStyle = '#88d5d0'
    ctx.stroke(paths.ripples)
  }
  ctx.restore()
}

export function drawFallingAsteroids(ctx: Ink, world: World, scale: number, reducedMotion: boolean, bounds: MapBounds): void {
  for (const body of world.fallingAsteroids ?? []) {
    const progress = Math.max(0, Math.min(1, (world.elapsedSeconds - body.startedAt) / ASTEROID_FALL_SECONDS))
    const height = reducedMotion ? 0.45 : 1 - progress * progress
    const descent = 7 + body.charge * 7
    const x = body.x - height * descent * 0.54, y = body.y - height * descent
    const radius = Math.max(2.8 / scale, 0.52 + body.charge * 0.83)
    const margin = 8 * radius + descent
    if (x < bounds.left - margin || x > bounds.right + margin || y < bounds.top - margin || y > bounds.bottom + margin) continue
    ctx.save()
    ctx.fillStyle = 'rgba(42,40,37,.34)'
    ctx.beginPath()
    ctx.ellipse(body.x, body.y, radius * (1.36 - height * 0.5), radius * (0.66 - height * 0.21), -0.07, 0, tau)
    ctx.fill()
    ctx.translate(x, y)
    ctx.rotate(-0.49)
    ctx.scale(radius, radius)
    if (!reducedMotion) {
      ink(ctx, 'M-0.8 -0.25Q-1.08 -2.05 -0.45 -3.4Q-0.72 -4.1 -0.16 -6.6Q-0.09 -4.85 0.35 -3.75Q0.92 -2.78 0.84 -1.32L0.9 -0.2Z', 'rgba(222,115,53,.81)')
      ink(ctx, 'M-.59 -.35Q-.68 -1.65 -.3 -2.6Q-.33 -3.4 -.12 -4.54Q.03 -3.27 .37 -2.54Q.63 -1.65 .55 -.36Z', '#ffd58c')
    }
    ink(ctx, 'M-.89 -.25L-.53 -.84L.16 -.99L.69 -.63L.94 .09L.64 .7L-.07 .94L-.79 .56Z', '#48392f', '#dfab6c', 0.14)
    ink(ctx, 'M-.72 -.24L-.45 -.71L.09 -.83L.39 -.57L-.08 -.35L-.27 .15L-.67 .22Z', '#a86744')
    ink(ctx, 'M.53 -.3L.71 .09L.46 .57L.06 .65L.35 .34Z', '#795141')
    ctx.restore()
  }
}
