import type { Human, World, WorldEvent } from '../types/simulation'
import { humanFigureHeight, humanUnit } from './humanIllustration'

type Ink = Pick<CanvasRenderingContext2D,
  'arc' | 'beginPath' | 'closePath' | 'ellipse' | 'fill' | 'fillRect' | 'fillStyle' | 'globalAlpha' |
  'lineCap' | 'lineJoin' | 'lineTo' | 'lineWidth' | 'moveTo' | 'restore' | 'save' | 'scale' |
  'stroke' | 'strokeStyle' | 'translate'>
const durationMs = 1500
const queueLimit = 48
const cyan = '#38bdf8'
const gold = '#fbbf49'

export function isDivineEffect(kind: WorldEvent['kind']): boolean {
  return kind === 'teaching' || kind === 'lightning' || kind === 'impact' || kind === 'tsunami'
}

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
  const human = event.humanId && event.kind !== 'transmission' && event.kind !== 'lightning'
    ? world.humans.find(person => person.id === event.humanId && person.health > 0)
    : undefined
  const point = human ?? event.from
  const bodyHeight = human ? humanFigureHeight(human) * humanUnit(human, scale) * scale : 16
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
      const radius = Math.max(14, bodyHeight * .72) + 6 * progress
      ctx.strokeStyle = '#79531f'
      ctx.lineWidth = 3.8
      ring(ctx, radius * .85, radius)
      ctx.strokeStyle = gold
      ctx.lineWidth = 2.2
      ring(ctx, radius * .85, radius)
      ctx.fillStyle = '#fff0bd'
      ctx.beginPath()
      ctx.moveTo(0, -radius - 6); ctx.lineTo(2, -radius - 2)
      ctx.lineTo(5, -radius); ctx.lineTo(2, -radius + 2)
      ctx.lineTo(0, -radius + 5); ctx.lineTo(-2, -radius + 2)
      ctx.lineTo(-5, -radius); ctx.lineTo(-2, -radius - 2); ctx.closePath()
      ctx.fill()
      ctx.globalAlpha *= .5
      ctx.lineWidth = 1.2
      ring(ctx, radius * .85 + 4, radius + 4)
      break
    }
    case 'tsunami': {
      // On fast-forward the simulated front can pass between frames. This ripple marks its source.
      ctx.strokeStyle = '#a4f0e2'
      const radius = 8 + 14 * progress
      ring(ctx, radius, radius * .55)
      ctx.strokeStyle = '#c9f3ff'
      ring(ctx, radius + 5, (radius + 5) * .55)
      break
    }
    case 'impact': {
      const radius = 5 + 15 * progress
      ctx.strokeStyle = '#fbd594'
      ring(ctx, radius, radius * .45)
      ctx.fillStyle = '#805442'
      for (let i = 0; i < 5; i++) {
        const angle = Math.PI * (.17 + i * .16)
        ctx.beginPath()
        ctx.arc(radius * Math.cos(angle), -radius * Math.sin(angle), 1.7, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }
    case 'lightning': {
      const charge = event.charge ?? 0
      ctx.scale(1 + .65 * charge, 1 + .4 * charge)
      const radius = 4 + 11 * progress
      ctx.strokeStyle = '#ffdb84'
      ring(ctx, radius, radius * 0.53)
      // Both forks feed the stroke landing at local (0, 0), the actual map hit.
      ctx.beginPath()
      ctx.moveTo(11, -56); ctx.lineTo(-1, -38); ctx.lineTo(4, -38); ctx.lineTo(-5, -23)
      ctx.lineTo(1, -25); ctx.lineTo(-3, -12); ctx.lineTo(0, 0)
      ctx.moveTo(-14, -43); ctx.lineTo(-10, -34); ctx.lineTo(-5, -33); ctx.lineTo(-5, -23)
      ctx.strokeStyle = '#785c3c'
      ctx.lineWidth = 3.8
      ctx.stroke()
      ctx.strokeStyle = '#ffe49c'
      ctx.lineWidth = 2.5
      ctx.stroke()
      ctx.strokeStyle = '#fff8df'
      ctx.lineWidth = 1.1
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0, 0, 1.7, 0, Math.PI * 2)
      ctx.fillStyle = '#fff8df'
      ctx.fill()
      break
    }
  }
  ctx.restore()
}

/** Visual time is independent of the simulation clock, including while paused. */
export class MapEffects {
  private entries: { event: WorldEvent; start: number }[] = []

  get hasRevelation(): boolean {
    return this.entries.some(entry => entry.event.kind === 'teaching')
  }

  add(event: WorldEvent, now: number): void {
    if (this.entries.length >= queueLimit) {
      const passive = this.entries.findIndex(entry => !isDivineEffect(entry.event.kind))
      if (passive < 0 && !isDivineEffect(event.kind)) return
      this.entries.splice(Math.max(0, passive), 1)
    }
    this.entries.push({ event: {
      ...event, from: { x: event.from.x, y: event.from.y },
      to: event.to && { x: event.to.x, y: event.to.y },
    }, start: now })
  }

  draw(ctx: Ink, world: World, scale: number, now: number, showSignals: boolean, reducedMotion = false, showEntities = true): boolean {
    let kept = 0
    for (const entry of this.entries) {
      const progress = Math.max(0, now - entry.start) / durationMs
      if (progress >= 1 || (!showSignals && !isDivineEffect(entry.event.kind))) continue
      this.entries[kept++] = entry
      if (showEntities || entry.event.kind !== 'teaching') paintEvent(ctx, entry.event, world, scale, reducedMotion ? 0.25 : progress)
    }
    this.entries.length = kept
    return kept > 0
  }
}
