import type { Human, World, WorldEvent } from '../types/simulation'
import { humanUnit } from './entityIllustration'

type Ink = CanvasRenderingContext2D
const durationMs = 1500
const queueLimit = 48
const cyan = '#38bdf8'
const gold = '#fbbf49'

function ring(ctx: Ink, rx: number, ry: number): void {
  ctx.beginPath()
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
  ctx.stroke()
}

/** Draw at the moving person's feet; keep strokes legible at the overview scale. */
export function drawSelection(ctx: Ink, human: Human, scale: number): void {
  const radius = Math.max(8, humanUnit(human, scale) * scale * 9)
  ctx.save()
  ctx.translate(human.x, human.y)
  ctx.scale(1 / scale, 1 / scale)
  ctx.strokeStyle = '#144759'
  ctx.lineWidth = 3.3
  ring(ctx, radius, radius * .48)
  ctx.strokeStyle = cyan
  ctx.lineWidth = 1.6
  ring(ctx, radius, radius * .48)
  ctx.restore()
}

export function drawKeyboardTarget(ctx: Ink, x: number, y: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  ctx.moveTo(-10, 0); ctx.lineTo(-4, 0)
  ctx.moveTo(4, 0); ctx.lineTo(10, 0)
  ctx.moveTo(0, -10); ctx.lineTo(0, -4)
  ctx.moveTo(0, 4); ctx.lineTo(0, 10)
  ctx.strokeStyle = '#102329'
  ctx.lineWidth = 3.5
  ctx.stroke()
  ctx.strokeStyle = '#fff1d2'
  ctx.lineWidth = 1.3
  ctx.stroke()
  ctx.restore()
}

function badge(ctx: Ink, danger: boolean): void {
  ctx.fillStyle = '#142a34'
  ctx.strokeStyle = danger ? '#ff7670' : cyan
  ctx.beginPath()
  ctx.arc(0, 0, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = ctx.strokeStyle
  ctx.beginPath()
  if (danger) {
    ctx.fillRect(-.8, -4, 1.6, 5)
    ctx.arc(0, 3.3, 1, 0, Math.PI * 2)
  } else {
    ctx.moveTo(0, -4.8); ctx.lineTo(1.3, -1.2); ctx.lineTo(4.4, 0); ctx.lineTo(1.3, 1.2)
    ctx.lineTo(0, 4.8); ctx.lineTo(-1.3, 1.2); ctx.lineTo(-4.4, 0); ctx.lineTo(-1.3, -1.2)
    ctx.closePath()
  }
  ctx.fill()
}

function paintEvent(ctx: Ink, event: WorldEvent, world: World, scale: number, progress: number): void {
  const human = event.humanId && event.kind !== 'transmission'
    ? world.humans.find(person => person.id === event.humanId && person.health > 0)
    : undefined
  const point = human ?? event.from
  const bodyHeight = human ? 24 * humanUnit(human, scale) * scale : 16
  ctx.save()
  ctx.translate(point.x, point.y)
  ctx.scale(1 / scale, 1 / scale)
  ctx.lineWidth = 1.6
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.globalAlpha *= Math.min(1, (1 - progress) * 3)
  switch (event.kind) {
    case 'discovery':
    case 'danger': {
      const danger = event.kind === 'danger'
      ctx.translate(danger ? 6 : -6, -bodyHeight - 5 - 6 * progress)
      badge(ctx, danger)
      break
    }
    case 'transmission': {
      if (!event.to) break
      const dx = (event.to.x - point.x) * scale
      const dy = (event.to.y - point.y) * scale
      ctx.strokeStyle = '#7dd3fc'
      ctx.translate(0, -4)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(dx, dy)
      ctx.stroke()
      ctx.translate(dx * progress, dy * progress)
      ctx.fillStyle = '#b9eeff'
      ctx.beginPath()
      ctx.arc(0, 0, 2.1, 0, Math.PI * 2)
      ctx.fill()
      ring(ctx, 4 + progress * 6, 3 + progress * 4)
      break
    }
    case 'teaching': {
      ctx.translate(0, -bodyHeight * .45)
      ctx.strokeStyle = gold
      const radius = Math.max(9, bodyHeight * .65) + 5 * progress
      ring(ctx, radius * .8, radius)
      ctx.globalAlpha *= .4
      ring(ctx, radius * .8 + 3.5, radius + 3.5)
      break
    }
    case 'lightning': {
      ctx.strokeStyle = gold
      ring(ctx, 5 + 12 * progress, 2.5 + 5 * progress)
      ctx.beginPath()
      ctx.moveTo(9, -53); ctx.lineTo(-6, -27); ctx.lineTo(1, -29)
      ctx.lineTo(-6, -5); ctx.lineTo(10, -34); ctx.lineTo(3, -32)
      ctx.closePath()
      ctx.fillStyle = '#fff1b8'
      ctx.fill()
      ctx.stroke()
      break
    }
  }
  ctx.restore()
}

/** Visual time is independent of the simulation clock, including while paused. */
export class MapEffects {
  private entries: { event: WorldEvent; start: number }[] = []

  add(event: WorldEvent, now: number): void {
    if (this.entries.length >= queueLimit) this.entries.shift()
    this.entries.push({ event: {
      ...event, from: { x: event.from.x, y: event.from.y },
      to: event.to && { x: event.to.x, y: event.to.y },
    }, start: now })
  }

  draw(ctx: Ink, world: World, scale: number, now: number, showSignals: boolean): boolean {
    let kept = 0
    for (const entry of this.entries) {
      const progress = Math.max(0, now - entry.start) / durationMs
      if (progress >= 1 || (!showSignals && entry.event.kind !== 'lightning')) continue
      this.entries[kept++] = entry
      paintEvent(ctx, entry.event, world, scale, progress)
    }
    this.entries.length = kept
    return kept > 0
  }
}
