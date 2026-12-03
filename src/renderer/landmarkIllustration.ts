import type { SettlementHit } from './settlementIllustration'
import type { Position, World } from '../types/simulation'
import { worldCaves } from '../engine/caves'
import { dot, ink, strokeInk } from './atlasInk'

type Ink = CanvasRenderingContext2D
export type LandmarkHit = SettlementHit | { kind: 'cave'; id: string } | { kind: 'hearth'; cell: number } | { kind: 'track'; x: number; y: number; at: number }

// One unit of this illustration scales with the physical footprint of the cave.
export function paintCave(ctx: Ink): void {
  dot(ctx, 0, 1, 13, 3.8, 'rgba(42,44,37,.28)')
  ink(ctx, 'M-12 1 Q-12 -3 -9 -6 L-7 -10 Q-4 -14 0 -13 L4 -13 8 -10 10 -6 Q13 -3 13 1 L9 3 6 2 4 0 -5 1 -8 3Z', '#788178', '#3c4946', .8)
  ink(ctx, 'M-10 -5 -7 -10 -3 -12 0 -12 -3 -8 -6 -6 -7 -2Z', '#a8ac99')
  ink(ctx, 'M-1 -12 4 -12 8 -9 5 -8 2 -9 -3 -7Z', '#939c89')
  ink(ctx, 'M-6.5 1 Q-6 -3 -4 -5.2 Q-1 -7 2 -6.4 Q6 -5.7 7 1.6 Q1 3 -6.5 1Z', '#293735', '#4a554c', .9)
  ink(ctx, 'M-6.2 1 Q-2 -.8 2.8 0 L6.7 1.5 Q2 3.6 -3.4 2.7Z', '#84795f')
  strokeInk(ctx, 'M-8 -5.8 -6.7 -7 -5.1 -7.9 M3 -10.6 5.3 -9.8 M8.1 -3.8 9.8 -.8', '#bac0a9', .65)
}

export function paintHearthBed(ctx: Ink) {
  dot(ctx, 0, .6, 8, 3.4, 'rgba(75,48,31,.38)')
  ink(ctx, 'M-6.6 -1.7 L5.3 1.1 Q6.4 2.7 4.7 3.1 L-7.5 -.1Z M-5.3 2.7 -6.2 1.4 6.2 -1.9 7 -.7Z', '#895c3a', '#463c36', .75)
  dot(ctx, -5.7, 1.2, 1.7, 1.1, '#a29372')
  dot(ctx, 6, 1, 1.5, 1, '#a29372')
  dot(ctx, -.5, 2.8, 1.8, .9, '#b6a281')
}

export function paintTorchFlame(ctx: Ink): void {
  ink(ctx, 'M-.2 .7 Q-4.1 -.7 -2.7 -4.7 Q-1.6 -3.4 -1.6 -4.9 Q-.9 -6.4 -.8 -8.7 Q1.6 -7.1 1.8 -4.8 Q3.3 -5.7 3.1 -6.7 Q5.2 -2.6 2.2 -.1 Q1.1 .7 -.2 .7Z', '#ed8138', '#8e4834', .75)
  ink(ctx, 'M-.3 -.1 Q-2 -1.4 -.8 -3 Q.1 -3.9 .1 -5.2 Q2.6 -2.7 1.7 -1.1 Q1.1 -.1 -.3 -.1Z', '#ffe494')
}

const caveUnit = (radius: number, scale: number) => Math.max(radius / 10, .80 / scale)
export function drawCaves(ctx: Ink, world: World, scale: number): void {
  for (const cave of worldCaves(world)) {
    const unit = caveUnit(cave.radius, scale)
    ctx.save()
    ctx.translate(cave.x, cave.y)
    ctx.scale(unit, unit)
    paintCave(ctx)
    ctx.restore()
  }
}

export function pickCave(world: World, point: Position, scale: number): LandmarkHit | undefined {
  for (const cave of worldCaves(world)) {
    const unit = caveUnit(cave.radius, scale)
    const dx = (point.x - cave.x) / (13 * unit + 1 / scale)
    const dy = (point.y - cave.y + 4.5 * unit) / (9.5 * unit + 1 / scale)
    if (dx * dx + dy * dy <= 1) return { kind: 'cave', id: cave.id }
  }
}

export function pickHearth(world: World, point: Position, scale: number): LandmarkHit | undefined {
  for (const fire of world.fires ?? []) {
    if (!fire.hearth) continue
    const unit = Math.max(.095, .85 / scale)
    const dx = (point.x - (fire.cell % world.width + .5)) / (8 * unit)
    const dy = (point.y - (Math.floor(fire.cell / world.width) + .6) + 3 * unit) / (7.5 * unit)
    if (dx * dx + dy * dy <= 1) return { kind: 'hearth', cell: fire.cell }
  }
}
