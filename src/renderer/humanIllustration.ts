import { biologicalAge } from '../engine/humanLife'
import type { Human, Position } from '../types/simulation'
import { dot, ink, strokeInk } from './atlasInk'

const complexions = [
  { skin: '#d79b6c', highlight: '#efba88', hair: '#49372c' },
  { skin: '#b87b52', highlight: '#d79d70', hair: '#342e28' },
  { skin: '#d5a275', highlight: '#eabe90', hair: '#594639' },
] as const

const fur = { rabbit: '#bfbbb0', deer: '#b99263', ibex: '#a38b73', beaver: '#876446', wolf: '#8b9490', fox: '#ca7950' }

type Stage = 'infant' | 'child' | 'adolescent' | 'adult' | 'greying' | 'elder'
interface HumanSprite extends Position {
  variant: number
  stage: Stage
  hide?: Human['hide']
  seated?: boolean
}

// Each stage has its own cached illustration. Stature varies continuously between birthdays.
export function humanSprite(human: Human, seated = false): HumanSprite {
  const age = biologicalAge(human)
  let stage: Stage = 'adult'
  if (age < 2) stage = 'infant'
  else if (age < 12) stage = 'child'
  else if (age < 18) stage = 'adolescent'
  else if (age >= 70) stage = 'elder'
  else if (age >= 50) stage = 'greying'
  return { x: human.x, y: human.y, variant: human.id.charCodeAt(human.id.length - 1) % complexions.length,
    stage, hide: human.hide, ...(seated && { seated }) }
}

export function humanUnit(human: Human, scale: number): number {
  const age = biologicalAge(human)
  const growth = Math.min(1, age / 18)
  const lateLife = Math.min(1, Math.max(0, (age - 50) / 35))
  return Math.max(.14, .68 / scale) * (.66 + .34 * growth - .06 * lateLife)
}

export function humanFigureHeight(human: Human, seated = false): number {
  return biologicalAge(human) < 2 ? 16 : seated ? 17 : 24
}

export function humanSpriteKey(shape: HumanSprite): string {
  return `person/${shape.variant}/${shape.stage}/${shape.hide ?? 'bare'}${shape.seated ? '/seated' : ''}`
}

export function paintPerson(ctx: CanvasRenderingContext2D, shape: HumanSprite): void {
  if (shape.seated && shape.stage !== 'infant') {
    // The lower body is inside the hull. Keep the rider's own face, age and clothing.
    ctx.save()
    ctx.beginPath()
    ctx.rect(-9, -23, 18, 24)
    ctx.clip()
    ctx.translate(0, 7)
    paintFigure(ctx, shape)
    ctx.restore()
  } else paintFigure(ctx, shape)
}

function paintFigure(ctx: CanvasRenderingContext2D, shape: HumanSprite): void {
  const { variant, stage } = shape
  const { skin, highlight, hair: naturalHair } = complexions[variant]
  const child = stage === 'child', adolescent = stage === 'adolescent', elder = stage === 'elder'
  const hair = elder ? '#eee8d8' : stage === 'greying' ? '#9a9689' : naturalHair
  const hairLight = elder ? '#fffaeb' : stage === 'greying' ? '#cec8b6' : '#806955'
  const outline = '#514336'
  dot(ctx, 0, 0, 5.3, 1.35, 'rgba(42,49,41,.32)')

  if (stage === 'infant') {
    // A seated infant has a rounded head, tucked legs and a small lock of hair.
    ink(ctx, 'M-2.6-8.5 Q-4.1-7.3-3.9-4.1 Q-5.1-2.4-3.9-.9 Q-2.5.4 0-.35 L2.1-.85 Q3.4-.2 4.7-.85 Q5-1.6 3.8-2.3 L2.1-2.7 Q2.5-4.7 1.6-6.5 L.4-8.8 Z', skin, outline)
    if (shape.hide) ink(ctx, 'M-3.4-8 Q-1.1-8.8 1.2-7.9 L2.3-5.2 1.5-4.5 .2-5.1-.6-4.3-2-5.1-4-4.7 Z', fur[shape.hide], outline)
    ink(ctx, 'M.8-6.8 Q2.1-7.7 2.7-5.8 L3.7-4.6 Q4.8-3.6 3.3-3.3 Q1.1-4.4.8-6.8 Z', skin, outline)
    ink(ctx, 'M-4.1-12.1 Q-3.9-15.6-.4-15.4 Q3.2-15.3 3.6-12.9 L3.5-11.6 4.1-10.9 3.5-10.5 Q3.3-8 .8-7.7 Q-1.7-7.6-3.3-9.6 Q-4.8-9.3-4.1-11.1 Z', skin, outline)
    ink(ctx, 'M-2.9-14.2 Q-2.4-15.5-.85-15 L-.35-15.9 Q-.1-14.9 1.3-15.2 Q.8-13.8-.65-14.1 Z', hair)
    dot(ctx, 2.15, -11.8, .36, .41, '#3c312b')
    return
  }

  ctx.save()
  // A younger figure has narrower shoulders. In old age the head comes forward over the feet.
  if (child) ctx.scale(.80, .89)
  else if (adolescent) ctx.scale(.91, .97)
  else if (elder) ctx.transform(.90, 0, -.07, .96, 0, 0)
  ink(ctx, 'M-3.1-14.6 Q-5.3-14.5-5.8-11 L-6.7-8.5 Q-7-7.1-5.8-7.2 Q-4.1-8-3.5-10.5 L-2.7-13.2 Z', skin, outline)
  // A single, unmarked body silhouette carries the figure down into its nearer leg.
  ink(ctx, 'M-1.6-15.5 Q-3.7-15.2-4-13.5 Q-4-11.9-3.2-10.1 Q-2.7-9-3.4-7.3 Q-4.2-5.9-3.6-3.4 L-3.5-1.5 L-4.6-.8 Q-5.1.1-3.6.1 L-2-.2 Q-1.8-2.6-.9-4.2 L.2-5.3 Q.7-3.6 1.5-1.3 L1.6-.2 Q3 .5 4.5.1 Q4.7-.6 3.2-1.3 Q3-3.1 3.1-5.6 Q3.3-7.1 2.4-8.8 Q1.8-10.2 2.7-11.9 Q3.6-14.4 1.4-15 L.6-16.7-1.2-16.9 Z', skin, outline)
  ink(ctx, 'M-3.25-13.8 Q-3-15-1.8-15 Q-2.6-14.3-2.6-13.4 Z', highlight)
  ink(ctx, 'M1.8-14 Q3.8-14.1 4.4-11.7 L4.9-9.5 6-8.5 Q6.6-7 5.2-7.2 L3.4-8.6 1.8-11.2 Q1.2-13 1.8-14 Z', skin, outline)

  if (shape.hide) {
    ink(ctx, 'M-4.9-13.6 Q-4.3-15.1-2.4-15.2 Q-.2-13.6 2.5-14.6 L4.9-12.8 4-10.2 3.2-10.9 2.7-6.8 1.4-7.2.2-6.3-1.2-7.3-2-7-3.3-8.4-3.6-10.7-4.6-10.9 Z', fur[shape.hide], outline)
    strokeInk(ctx, 'M-2.9-13.6 Q-.8-12.1 2.7-13.1 M2-10.7 1.5-9.3', '#715d47', .5)
  }
  ctx.restore()

  ctx.save()
  if (child) ctx.translate(0, 1.75)
  else if (adolescent) ctx.translate(0, .48)
  else if (elder) ctx.translate(1.05, .95)
  if (variant === 2) {
    ink(ctx, 'M-2.5-21 Q-6-21.7-6-18.7 Q-5.7-17.1-6.2-15.8 Q-6.7-14-5.6-12.8 Q-6-14.5-4.7-15.6 Q-3.2-17-3.2-18.2 Z', hair, outline, .58)
  }
  ink(ctx, 'M-3.9-19.5 Q-3.3-22.3-.3-21.8 Q2.9-21.6 3.1-19.1 L3.2-18.4 3.9-17.6 3-17.3 Q2.6-15.3 1.2-15.2 Q-1.5-15.3-2.8-17.7 Q-4.5-17.2-4.1-18.8 Z', skin, outline)
  ink(ctx, 'M-4.1-18 Q-5.3-20.6-3.8-22 Q-3.2-23.3-1.5-22.9 Q1.3-24 3-21.7 Q3.7-20.6 3.2-19.7 Q1.6-19.3.7-20 Q.3-19-1.6-18.6 L-2.4-17-3.1-17.6-3.5-16.6 Z', hair, outline, .65)
  ink(ctx, 'M-3.8-20.5 Q-2.6-22.9-.8-22.1 Q-2.7-21.9-3.8-20.5 Z', hairLight)
  if (variant === 1 && !child && !adolescent) {
    ink(ctx, 'M-2.9-18.6 Q-2.2-18.2-1.8-17.8 Q-.3-16.7.7-16.8 Q1.8-17.1 2.7-16.8 Q2.5-15 1.8-14.6 L1-14.8.4-14.2 Q-1.7-15-2.8-17.2 Z', hair)
  }
  dot(ctx, 1.9, -18.7, .38, .42, '#3c312b')
  ctx.restore()
}
