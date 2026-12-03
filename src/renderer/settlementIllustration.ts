import { HUT_RADIUS, hutComplete } from '../engine/hutStructure'
import { canoeReady } from '../engine/illumination/canoes'
import type { Position, World } from '../types/simulation'
import { dot, ink, strokeInk } from './atlasInk'

type Ink = CanvasRenderingContext2D
export type SettlementHit = { kind: 'hut' | 'canoe'; id: string }
const hutUnit = (scale: number) => Math.max(HUT_RADIUS / 13, 1.15 / scale)
const canoeUnit = (scale: number) => Math.max(.19, .9 / scale)

export function paintHut(ctx: Ink, finished: boolean, hasCover = true): void {
  dot(ctx, 0, 1.7, 16, 5, 'rgba(42,43,35,.30)')
  if (!finished) {
    strokeInk(ctx, 'M-12 3 -8 -9 -2 1 M-3 3 2 -12 9 2 M5 1 11 -10 15 -.5 M-8 -9 11 -10 M-12 3 5.5 2 M-2 1 14 0', '#614a32', 1.8)
    strokeInk(ctx, 'M-11.7 2 -8.1 -8.8 M-2.7 2 2 -11.2 M-8 -9 10.7 -10', '#cda67a', .75)
    if (hasCover) ink(ctx, 'M-8 -9 -2 -9.5 -6 1 -11.8 2Z', '#c6a674', '#775b3d', .6)
    return
  }
  ink(ctx, 'M-12 -3 -12 2 Q-9 4.7 -3 5 L12 1.8 12 -5 3 -9Z', '#956e48', '#514633', 1)
  ink(ctx, 'M-10.4 3 Q-9.8 -4.7 -7 -5.3 Q-4.9 -5.1 -4.4 4.2Z', '#403f31')
  strokeInk(ctx, 'M-.7 -2.5 -.2 4 M3.1 -3.4 3.8 3.1 M7.5 -4.5 8.3 2.4', '#694f37', 1.15)
  ink(ctx, 'M-15.5 -.5 -7.6 -13.1 3 -3.5 -1.7 .6 -7.7 -8.6 -11.8 -.1Z', '#c6a172', '#60533c', .86)
  ink(ctx, 'M-7.7 -13.1 5 -15 Q6.2 -15.1 7 -13.7 L15.6 -4.3 15.1 -2.9 12 -2.8 10 -2 8.9 -2.7 6.1 -1.5 4.7 -2.1 2.1 -.9 -.9 .2Z', '#d2b380', '#695840', .95)
  ink(ctx, 'M-7.6 -12.9 4.9 -15 7.8 -13.4 -5.7 -11.4Z', '#e3ca97')
  strokeInk(ctx, 'M-4.4 -10.6 .8 -3.2 M-.9 -11.3 4.2 -4.3 M3.4 -11.9 8.7 -4.1 M7 -11.1 11.6 -5.3', '#a88a5e', .8)
  strokeInk(ctx, 'M-11.3 -.1 -7.7 -7.4 -3.2 .1 M-4 4.6 1.8 3.8', '#d2ac7a', .75)
}

/** The hull points along +x before rotation. Its painter is shared with the legend. */
export function paintCanoe(ctx: Ink, finished: boolean, occupied = false): void {
  if (!finished) {
    dot(ctx, -.5, .8, 14, 3.2, 'rgba(41,49,39,.33)')
    ink(ctx, 'M-14 .8 -11 -3.2 7 -3.4 12 -1.8 10 .8 -9 2.8Z', '#ab8257', '#655039', .9)
    strokeInk(ctx, 'M-8 -.6 7.7 -1.3 M-7 1.1 5 .4', '#d4b17e', .8)
    ink(ctx, 'M-10 3.1 4.4 2.2 7 3.4 -9.8 4.9Z', '#937052', '#594b3b', .8)
    return
  }
  strokeInk(ctx, 'M-16 -2.8 Q-9.5 -6.8 -.6 -5.8 M-14.5 4.1 Q-6.1 7 1.6 5.7', 'rgba(192,225,214,.66)', .8)
  ink(ctx, 'M-16 -.9 Q-13.8 3.3 -6.7 4.8 Q5.3 6.1 12.5 1.9 L16.7 -2.5 Q11.5 -2.6 6.8 -4.1 Q-6 -6.2 -12.6 -2.3Z', '#b99463', '#534c39', 1.1)
  ink(ctx, 'M-12.3 -.7 Q-4.8 -5.1 5.6 -3 Q9.3 -2 12.1 -1.5 Q4.7 3.8 -4.1 3 Q-8.5 2.6 -12.3 -.7Z', '#755b41', '#d9bc8b', .8)
  strokeInk(ctx, 'M-6.3 -2.6 -5.6 2 M4.5 -2.4 4.9 1.6', '#ba956c', 1.4)
  if (occupied) {
    strokeInk(ctx, 'M-1.6 -1.8 6.4 5.1', '#ead0a2', 1)
    ink(ctx, 'M5.2 3.8 Q7.1 3.4 9 5.7 Q10.6 7.4 9 7.8 Q6.9 7.3 5.2 3.8Z', '#dfbf86', '#745e42', .66)
  }
}

export function drawSettlements(ctx: Ink, world: World, scale: number): void {
  for (const hut of world.huts ?? []) {
    ctx.save()
    ctx.translate(hut.x, hut.y)
    const unit = hutUnit(scale)
    ctx.scale(unit, unit)
    paintHut(ctx, hutComplete(hut), hut.coverKg > 0)
    ctx.restore()
  }
  for (const boat of world.canoes ?? []) {
    ctx.save()
    ctx.translate(boat.x, boat.y)
    ctx.rotate(boat.heading)
    const unit = canoeUnit(scale)
    ctx.scale(unit, unit)
    paintCanoe(ctx, canoeReady(boat), !!boat.pilotId)
    ctx.restore()
  }
}

export function pickSettlement(world: World, point: Position, scale: number): SettlementHit | undefined {
  const unit = canoeUnit(scale)
  for (const boat of world.canoes ?? []) {
    const dx = (point.x - boat.x) / unit, dy = (point.y - boat.y) / unit
    const along = Math.cos(boat.heading) * dx + Math.sin(boat.heading) * dy
    const across = Math.cos(boat.heading) * dy - Math.sin(boat.heading) * dx
    if ((along / 18) ** 2 + (across / 7.5) ** 2 <= 1) return { kind: 'canoe', id: boat.id }
  }
  const size = hutUnit(scale)
  for (const hut of world.huts ?? []) {
    const x = (point.x - hut.x) / size, y = (point.y - hut.y) / size
    if (Math.abs(x) <= 16.8 && y >= -15.5 && y <= 5 && (y > -4 || Math.abs(x) < 16.8 + (y + 4) * .75)) return { kind: 'hut', id: hut.id }
  }
}
