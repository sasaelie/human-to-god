import type { DivineApparition, Position, World } from '../types/simulation'

type Ink = CanvasRenderingContext2D
const unitAt = (scale: number) => Math.max(.19, .8 / scale)

/** The wings and the pointed cloak remain recognisable at the island overview scale. */
export function paintApparition(ctx: Ink, kind: DivineApparition['kind']) {
  const angel = kind === 'angel'
  ctx.lineWidth = 1.15
  ctx.lineJoin = 'round'
  ctx.strokeStyle = angel ? '#675a4b' : '#312837'
  ctx.fillStyle = angel ? '#fff1cb' : '#51475e'
  ctx.beginPath()
  if (angel) {
    ctx.moveTo(-2, -11); ctx.bezierCurveTo(-6, -16, -11, -18, -14, -18)
    ctx.bezierCurveTo(-12, -9, -9, -5, -3, -6)
    ctx.lineTo(3, -6); ctx.bezierCurveTo(9, -5, 12, -9, 14, -18)
    ctx.bezierCurveTo(10, -18, 5, -15, 2, -11)
    ctx.closePath(); ctx.fill(); ctx.stroke()
    ctx.fillStyle = '#e5c586'
    ctx.beginPath(); ctx.arc(0, -13.1, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.strokeStyle = '#fff2ac'
    ctx.beginPath(); ctx.ellipse(0, -18.7, 3.2, 1, 0, 0, Math.PI * 2); ctx.stroke()
    ctx.fillStyle = '#f6e8bc'; ctx.strokeStyle = '#766650'
    ctx.beginPath(); ctx.moveTo(-2, -10.5); ctx.lineTo(-5, -.8)
    ctx.quadraticCurveTo(0, .8, 5, -.8); ctx.lineTo(2, -10.5)
  } else {
    ctx.moveTo(-8, -1); ctx.quadraticCurveTo(-7, -7, -6, -14)
    ctx.lineTo(-7, -22); ctx.lineTo(-1, -18); ctx.lineTo(5, -22)
    ctx.quadraticCurveTo(4, -10, 9, -.5); ctx.lineTo(4, -2.5)
    ctx.lineTo(1, .6); ctx.lineTo(-3, -2)
  }
  ctx.closePath(); ctx.fill(); ctx.stroke()
  if (!angel) {
    ctx.fillStyle = '#eebcc0'
    ctx.fillRect(-3.3, -14.3, 1.5, 1.2); ctx.fillRect(1.3, -14.3, 1.5, 1.2)
  }
}

export function drawApparitions(ctx: Ink, world: World, scale: number) {
  const unit = unitAt(scale)
  for (const sign of world.apparitions ?? []) {
    if (world.elapsedSeconds >= sign.expiresAt) continue
    ctx.save()
    ctx.translate(sign.x, sign.y)
    if (sign.kind === 'angel' && sign.destination) {
      const dx = sign.destination.x - sign.x, dy = sign.destination.y - sign.y
      const length = Math.hypot(dx, dy)
      if (length > 1e-5) {
        const x = dx / length, y = dy / length
        ctx.save()
        ctx.scale(1 / scale, 1 / scale)
        ctx.beginPath()
        ctx.moveTo(6 * x, 6 * y)
        ctx.lineTo(13 * x, 13 * y)
        ctx.lineTo(9 * x - 2.5 * y, 9 * y + 2.5 * x)
        ctx.moveTo(13 * x, 13 * y)
        ctx.lineTo(9 * x + 2.5 * y, 9 * y - 2.5 * x)
        ctx.lineWidth = 3; ctx.strokeStyle = '#695a42'; ctx.stroke()
        ctx.lineWidth = 1.4; ctx.strokeStyle = '#f9e3a9'; ctx.stroke()
        ctx.restore()
      }
    }
    ctx.scale(unit, unit)
    paintApparition(ctx, sign.kind)
    ctx.restore()
  }
}

export function pickApparition(world: World, point: Position, scale: number, tight: boolean): string | undefined {
  const unit = unitAt(scale)
  const signs = world.apparitions ?? []
  for (let i = signs.length - 1; i >= 0; i--) {
    const sign = signs[i]
    if (world.elapsedSeconds >= sign.expiresAt) continue
    const x = Math.abs(point.x - sign.x) / unit
    const height = (sign.y - point.y) / unit
    if (tight) {
      // The wings reach widest high above the feet; the ground remains selectable on either side.
      if (height >= 0 && height <= 19 && x <= (sign.kind === 'angel' && height >= 8 ? Math.min(height - 2, 12) : 4.5)) return sign.id
    } else if (height >= -3 && height <= 23 && x <= (sign.kind === 'angel' ? 14 : 9)) return sign.id
  }
}
