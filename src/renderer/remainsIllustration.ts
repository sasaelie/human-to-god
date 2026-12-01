import type { Remains } from '../types/simulation'
import type { decayStage } from '../engine/remains'
import { dot, ink, strokeInk } from './atlasInk'

type Stage = ReturnType<typeof decayStage>
type Ink = CanvasRenderingContext2D

/** A small folded pelt, with a notched fur edge distinct from a loose bone. */
export function paintLooseHide(ctx: Ink): void {
  ink(ctx, 'M5.5 2.8 L7.8 1.6 Q9.5 2.7 11 1.5 L13.6 2.8 L12.4 3.9 L13.1 5.2 L10.8 4.8 L9.5 5.7 L8.8 4.7 L6.4 5 L6.9 3.8 Z',
    '#cdac78', '#67523e', 0.8)
  strokeInk(ctx, 'M7.6 3.4 Q9.1 2.8 11 3.5', '#f0d7a2', 0.72)
}

// Each silhouette is drawn lying on its side, about a common ground position.
interface BodyDrawing {
  width: number; color: string; light: string; accent: string
  body: string; patch: string; trim: string; folds: string; spine: string; skull: string; socket: string
}
const baseDrawings = {
  human: {
    width: 12, color: '#bd916a', light: '#e8d1a2', accent: '#655044',
    body: 'M-12 -2.6 Q-12.5 -5.3 -9.7 -5.8 Q-7.7 -6.3 -6.7 -3.8 L-4.1 -3.9 Q-2.6 -4.7 -.3 -3.6 L3.7 -1.5 L6.2 -1.1 L9.5 -2.6 Q10.7 -2.8 11 -1.7 L10.4 -.8 L6.7 1.1 L3.1 1 L7.8 2.2 L10.9 1.9 Q12 1.9 12.2 2.8 L11.4 3.3 L7.5 3.8 L1.7 2 L-2.6 1.6 Q-5.8 1.5 -6.7 -.9 L-7.8 -1.3 Q-9.9 .1 -11.2 -1.1 Z',
    patch: 'M-6.7 -3.4 Q-4.3 -5 -1.9 -4 L3.2 -2 L4.6 -.8 L3.7 1.7 L.9 2.1 L-3.1 1.4 Q-5.6 1.5 -6.7 -.8 Z',
    trim: 'M-12.1 -2.5 Q-12.8 -5.1 -10.6 -6 Q-8.5 -6.9 -7 -5.2 L-7 -4.2 Q-9 -5.3 -9.9 -4.3 L-11.1 -2.3 Z',
    folds: 'M-6 -2.5 Q-4.4 -1 -2.1 -1.7 L-.7 -2.4 M.4 -1.9 L-.5 .8 M-10.5 -2.8 L-9.5 -2.5',
    spine: 'M-6.6 -2.5 Q-2.7 -2.3 .8 -.5 M-5.6 -3.6 L-5.9 -1.1 L-3.7 .6 L-.9 .3 M-3.6 -3.2 Q-2.8 -1.1 -3.4 -.6 M-1.6 -2.5 Q-1 -1.3 -1.7 -.1 M1 -.9 L2.8 -1.3 L3.1 .7 L1.2 1.2 Z M3 -.4 L6 -.3 L9.7 -2 M3 .8 L7.1 2.8 L11.3 2.2',
    skull: 'M-12 -2.7 Q-12.6 -5.1 -10.3 -5.8 Q-8.1 -6.2 -7.3 -4.6 L-7.1 -3.1 L-6.4 -2.3 L-7.3 -2.1 L-7.6 -1.1 L-9.1 -1.3 Q-11 -.5 -12 -2.7 Z',
    socket: 'M-8.8 -3.7 L-8.5 -3.3',
  },
  rabbit: {
    width: 7.8, color: '#c4beb0', light: '#e2daa9', accent: '#887d73',
    body: 'M-7.3 -1.5 L-6.3 -2.6 Q-6.8 -3.1 -7.8 -4.3 L-9.2 -6 Q-9 -6.7 -8 -6.3 L-4.3 -3.5 Q-4.6 -4.5 -6 -6 L-7 -7.3 Q-6.6 -7.9 -5.8 -7.2 L-2.5 -4 Q.3 -5.2 3.4 -4 Q5.4 -3.4 5.7 -1.5 Q7.6 -2.7 8.3 -1 Q8.7 .2 6.5 .6 L5.3 .4 Q4.7 2 2.3 2.1 L-1.9 2.3 L-2.2 1.4 L.2 .7 Q-2.4 .8 -3.6 .1 Q-5.4 1 -7.2 -.1 Z',
    patch: 'M-1.9 -3 Q.7 -4.6 3.1 -3.6 Q4.9 -3 4.9 -1.7 Q4.2 -2.6 2.8 -2.4 Q.7 -3.5 -1.9 -3 Z M5.9 -1.3 Q7.2 -2.4 7.8 -1.1 Q8 -.2 6.3 .2 Z',
    trim: 'M-8.8 -5.9 L-4.9 -3.5 L-5.6 -3.5 Z',
    folds: 'M-6 -1.9 L-5.2 -1.7 M.4 .3 Q1.6 -1.1 3.7 -.6',
    spine: 'M-3.7 -.9 Q-.1 -2.7 3.7 -1 M-2.3 -1.6 Q-.7 -.7 -1.4 .3 M-.4 -1.9 Q1.1 -.9 .3 .2 M3.1 -1.1 L4.3 -.5 L3.6 .9 Z M3.7 .5 L.8 1.6 L4.9 1.8 M-2.6 -.4 L-3.5 1.2 L-1.8 1.5',
    skull: 'M-7.1 -.4 L-7.8 -1 L-6.4 -2 Q-6 -3.4 -4.3 -3.1 Q-3.1 -2.5 -3.3 -1.4 L-4.5 -.2 L-6 .1 Z',
    socket: 'M-5.1 -2.2 L-5.5 -1.8',
  },
  deer: {
    width: 12, color: '#b59a72', light: '#e5d6ad', accent: '#705b42',
    body: 'M-12.7 -.9 L-10.1 -2.4 L-9 -3.5 L-9.8 -5.1 Q-8.2 -5.3 -7.5 -3.8 L-5.7 -3.2 L-2.3 -4.2 Q1 -6 5.7 -4.7 Q8.5 -4.4 9.3 -2.9 L11 -3.2 Q11.1 -2.1 9.6 -1.7 L9.1 -.3 L7.3 1 L2.1 1.4 L6.7 2.7 L8.8 2.2 L9.2 3 L6.8 3.7 L-.4 1.9 L-3 1.4 L-5.3 2.2 L-7.8 1.4 L-7.3 .6 L-5.1 1 L-3.8 -.8 L-6.8 -.6 L-8.6 .1 L-11.6 .4 L-12.7 -.1 Z',
    patch: 'M-11.9 -.4 L-9.4 -1.2 L-7.6 -2.4 L-5.9 -2.7 Q-6.6 -1.4 -8.7 -.4 L-11.2 0 Z M5 -4.2 Q7.7 -4.2 8.7 -2.7 L7.7 -2.4 Q6.5 -3.7 5 -4.2 Z',
    trim: 'M-8.3 -2.9 L-9.6 -5.3 L-12.1 -6.6 L-13 -8 L-12.4 -8.2 L-11.3 -6.9 L-10.4 -6.7 L-11.1 -8.8 L-10.4 -8.8 L-9.4 -6.6 L-8.7 -5.9 L-8.9 -8.5 L-8.2 -8.4 L-7.9 -5.9 L-7.3 -7.1 L-6.7 -6.8 L-7.9 -4.8 L-7.6 -3.3 Z',
    folds: 'M-10.4 -1.9 L-9.5 -2 M-1.2 -.9 Q.7 -.4 1.8 .4 M4.8 -1.7 Q6.2 -2 6.9 -1',
    spine: 'M-6.3 -1.9 Q-3.6 -2.3 -1.2 -2.3 Q2.1 -3.2 5.7 -2.1 M-2.4 -2.6 Q-2.8 -.9 -.9 .1 M-.5 -2.9 Q-.7 -.7 1 .1 M1.5 -3 Q1 -.9 2.9 -.1 M5 -2.6 L7.2 -2.2 L6.7 -.1 L4.8 -.4 Z M5.7 0 L2.1 1.3 L7.3 2.8 L9.4 2.2 M-2.9 -1.5 L-5.5 1.7 L-8.2 .9',
    skull: 'M-12.5 -.7 L-10.1 -2.4 Q-9.3 -4 -7.5 -3.4 L-6.4 -2.3 Q-6.7 -1.5 -8.7 -.9 L-11.7 .1 Z',
    socket: 'M-8.9 -2.7 L-9.2 -2.2',
  },
  wolf: {
    width: 12.3, color: '#858a81', light: '#bbc2ae', accent: '#575f5b',
    body: 'M-13 1.4 Q-10.5 1.5 -9.3 -.9 Q-8.6 -3.1 -6.2 -3.4 Q-4.2 -5.1 -.9 -4.3 L2.1 -3.7 L4.1 -4.3 L6 -3.7 L6.3 -6.1 L7.8 -4 L9.1 -4.5 L9.6 -3.1 L12.4 -1.7 L11.8 -.8 L9.4 -.6 L8.2 .1 L5.4 .1 L6.8 1.4 L9.5 1.5 L9.4 2.5 L6 2.4 L2.3 .9 L-1.1 1.1 L-3.8 2.1 L-6.5 1.8 L-5.4 .2 Q-7.3 .1 -8.7 1.5 Q-11.4 3.6 -13 1.4 Z',
    patch: 'M-12 1.5 Q-10.1 1.7 -9.3 .9 L-9.7 1.8 Q-11.2 2.7 -12 1.5 Z M4.5 -2 L6.5 -2.6 L8.3 -1.8 L11.4 -1.4 L9.2 -.8 L7.8 -.3 L6.4 -.4 Z',
    trim: 'M-5.5 -3.4 Q-2.7 -4.7 .2 -3.7 L2.2 -3.5 L1.1 -2.8 L-1.3 -3.1 L-3.3 -2.8 Z',
    folds: 'M8.2 -2.8 L9 -2.5 M-5.4 .5 Q-4.7 -.9 -3.2 -.7',
    spine: 'M-9.4 1 Q-7.7 .7 -6.1 -1.3 Q-2.6 -3.2 .3 -2.4 L5.6 -1.9 M-.8 -2.5 Q-2.3 -.6 -.4 .2 M1 -2.5 Q-.4 -.5 1.6 .2 M3 -2.3 Q1.7 -.3 3.3 .3 M-6.4 -1.5 L-4.4 -2.1 L-4.1 -.4 L-5.2 .2 Z M-5.4 -.1 L-3.6 1.5 L-6.6 2.3 M3.9 -.9 L6.1 1.7 L9.2 1.7',
    skull: 'M5.2 -1.5 Q5 -3.5 6.8 -3.8 Q8.6 -4.1 9.3 -2.6 L11.9 -1.7 L12.2 -.9 L10.8 -.3 L8.9 -.7 L7 -.1 Z',
    socket: 'M8.6 -2.7 L8.9 -2.1',
  },
} satisfies Partial<Record<Remains['species'], BodyDrawing>>

const drawings = {
  ...baseDrawings,
  ibex: {
    ...baseDrawings.deer, color: '#a38b73', light: '#cfb99a',
    trim: 'M-8.6 -3.1 Q-10.4 -6.8 -7.8 -8.7 Q-4.9 -10.6 -2.7 -7.9 Q-5.3 -9.1 -7 -7.5 Q-8.1 -6 -6.9 -3.7Z',
  },
  fox: {
    ...baseDrawings.wolf, color: '#c27b50', light: '#e5cbaa', accent: '#815b47',
    body: 'M-14.4 1.8 Q-12.5 -1.2 -9.5 -2 Q-6.1 -3.8 -4.1 -3.3 Q-.7 -4.7 2.4 -3.5 L4 -3.9 L6.1 -3.6 L6.2 -5.9 L7.8 -4 L9 -4.6 L9.5 -3 12.8 -1.8 L12 -1 9.2 -.5 L8 .2 5 .3 7 1.5 9.3 1.7 9.2 2.5 6 2.4 2 .8 -.8 1.2 -3.8 2.1 -6.2 1.7 -5.6 .1 Q-8.1 .1 -10 1.2 Q-12.2 2.4 -14.4 1.8Z',
    patch: 'M-14 1.6 Q-12.4 -.8 -10.8 -1.2 L-11 .2 -9.9 .1 -10.3 .8 Q-12 2 -14 1.6Z M5 -2.3 L6.5 -2.6 8.3 -1.8 11.6 -1.5 9.2 -.8 7.6 -.2 6.3 -.5Z',
  },
  beaver: {
    ...baseDrawings.rabbit, width: 10, color: '#8f6d4a', light: '#b79566', accent: '#715b45',
    body: 'M-8.3 -1.4 Q-8.5 -3.4 -6.2 -4.3 L-6 -5.5 Q-4.7 -5.6 -4.3 -4.8 Q-2.9 -6.2 .1 -6 Q4.7 -5.9 6.2 -3.8 Q6.9 -2.5 6.2 -.8 L8.6 .1 Q12.4 -.2 13.2 1.5 Q13.6 2.7 11 2.5 Q7.2 2.4 5 1 Q2.5 2.4 .3 1.2 L-2.3 2 -3.5 1.1 -1.5 .2 Q-4 .3 -5.5 -.2 L-7.5 -.2Z',
    trim: 'M5.2 .4 L8.9 .7 Q11.6 .1 12.6 1.5 Q12.9 2.3 10.6 2 Q7.7 1.8 5.2 .4Z',
    patch: 'M-6.9 -2.8 Q-5.3 -4 -4.2 -3.1 Q-5.1 -2.5 -6.9 -2.8Z M-.9 -4.8 Q2.5 -5.9 5 -3.4 Q2.4 -4.2 -.9 -4.8Z',
  },
} satisfies Record<Remains['species'], BodyDrawing>

export function paintRemains(ctx: Ink, species: Remains['species'], stage: Stage): void {
  const drawing = drawings[species]
  dot(ctx, 0, 0.9, drawing.width, stage === 'bones' ? 1.35 : 2.05, 'rgba(49,52,37,.24)')
  if (stage === 'bones') {
    if (species === 'deer' || species === 'ibex') ink(ctx, drawing.trim, '#a99572', '#655c4a', 0.58)
    strokeInk(ctx, drawing.spine, '#645f4d', 2)
    strokeInk(ctx, drawing.spine, '#e3d8b8', 1.12)
    ink(ctx, drawing.skull, '#ded5b7', '#655f4c', 0.75)
    strokeInk(ctx, drawing.socket, '#79705a', 0.95)
    return
  }
  const weathered = stage === 'decaying'
  ctx.save()
  if (weathered) ctx.scale(1, 0.85)
  ink(ctx, drawing.body, weathered ? '#928571' : drawing.color, '#554b3c', 0.82)
  ink(ctx, drawing.patch, weathered ? '#aa9e82' : drawing.light)
  ink(ctx, drawing.trim, weathered ? '#706b57' : drawing.accent)
  strokeInk(ctx, drawing.folds, weathered ? '#6d6654' : '#655746', 0.76)
  if (weathered) {
    strokeInk(ctx, 'M-2 -2.7 L-.6 -1.8 M.4 -2.5 L1.6 -1.65 M2.3 -2.5 L3.3 -1.9', '#c5b99b', 0.59)
  }
  ctx.restore()
}

const looseBones = [
  [0, 0, -.2], [-3.6, -1.6, .7], [4.1, -2.2, -.8], [-1.4, -3.1, 1.1],
  [6.8, .2, -.4], [-7.1, .6, .55], [2.4, 1.5, .15], [-5.8, -3.9, -.8],
  [5.4, -4.5, 1.2], [-3.5, 2.4, .1], [.8, -5.2, -.35], [7, 2.6, -.2],
] as const

export function paintRemainingBones(ctx: Ink, count: number) {
  for (const [x, y, angle] of looseBones.slice(0, count)) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ink(ctx, 'M-2.8 -.1 Q-3.1 -1.5 -1.9 -1.4 L-1.3 -.8 1.5 -.8 Q2.5 -1.8 2.9 -.8 Q3.3 .4 2.4 .9 L1.5 .4 -1.4 .4 Q-2.6 1.3 -2.8 -.1 Z', '#e4d7b6', '#726955', .42)
    ctx.restore()
  }
}
