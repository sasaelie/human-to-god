import type { CraftedImplementKind, MaterialKind, MaterialObject } from '../types/materials'
import type { Position } from '../types/simulation'
import { paintTorchFlame } from './landmarkIllustration'
import { dot, ink, strokeInk } from './atlasInk'

type Ink = CanvasRenderingContext2D
export const materialUnit = (scale: number) => Math.max(.105, .68 / scale)
export const materialBox = { left: -12, top: -18, width: 25, height: 25 }

export interface MaterialSprite extends Position {
  first: MaterialKind
  second?: MaterialKind
  wet: boolean
  fireStone?: boolean
  burning?: boolean
  cooking?: 'raw' | 'heating' | 'cooked'
  fragment?: boolean
  billet?: boolean
  tool?: MaterialObject['location']['tool']
  implement?: CraftedImplementKind
}

export function materialSprite(object: MaterialObject, point: Position): MaterialSprite {
  const first = object.parts[0].kind
  const second = object.parts.length > 1 ? object.parts.find(part => part.kind !== first)?.kind ?? first : undefined
  const meat = object.parts.find(part => part.kind === 'meat')
  const cooking = meat && ((meat.cooked ?? 0) >= 1 ? 'cooked' : meat.cooked ? 'heating' : 'raw')
  return { x: point.x, y: point.y, first, second, cooking, implement: object.implement?.kind, burning: object.parts.some(part => part.lit),
    billet: first === 'branch' && object.parts[0].woodForm === 'billet',
    fireStone: object.parts.some(part => part.fireStone), wet: object.wetness >= .6, fragment: !second && !!object.parts[0].fragmentOf, tool: object.location.tool }
}

export function materialSpriteKey(shape: MaterialSprite): string {
  return `material/${shape.first}/${shape.second ?? ''}/${shape.wet}/${!!shape.fragment}/${shape.tool ?? ''}/${!!shape.fireStone}/${!!shape.burning}/${shape.cooking ?? ''}/${shape.implement ?? ''}/${!!shape.billet}`
}

function drawPart(ctx: Ink, kind: MaterialKind) {
  switch (kind) {
    case 'hide':
      ink(ctx, 'M-8 -5.3 Q-5.8 -4.1 -3 -5.2 L-.9 -7.5 1 -6.2 Q3.8 -7.3 6.6 -6.1 L5.3 -3.4 8.6 -1.7 6.9 -.2 4.7 -.4 3.2 1.8 .7 .8 -1.5 3.1 -3 .8 -6.5 1.9 -5.8 -.8 -8.7 -2 Z', '#b4926f', '#685345')
      strokeInk(ctx, 'M-5.4 -3.3 Q-2.7 -4.2 -.9 -4 M1.2 -1.2 3.1 -2.4', '#d2b88e', .8)
      break
    case 'branch':
      ink(ctx, 'M-8 2 Q-6 .1 -3 -1.7 L.5 -4.5 .4 -8.7 1.8 -8.8 2.3 -5.3 7 -8.4 8.3 -7.6 3.8 -3.1 -6.8 3.2 Z', '#a97e52', '#584735')
      strokeInk(ctx, 'M-5 1 Q-.5 -2.6 3.6 -4.9', '#dab482', .7)
      break
    case 'fiber':
      strokeInk(ctx, 'M-7 1 Q-2 -5.6 5.8 -7.9 M-6.8 2.3 Q-.4 -1 8 -5.7 M-5.9 2.7 Q2 -2.1 7.8 -2.9', '#515332', 2)
      strokeInk(ctx, 'M-7 1 Q-2 -5.6 5.8 -7.9 M-6.8 2.3 Q-.4 -1 8 -5.7 M-5.9 2.7 Q2 -2.1 7.8 -2.9', '#dfc98b', 1)
      break
    case 'bone':
      ink(ctx, 'M-7.7 .3 Q-8.3 -2.6 -6.2 -2.7 Q-4.9 -2.7 -4.6 -1.9 L3.7 -6.5 Q3 -8.7 4.7 -9.1 Q6.2 -9.8 7.1 -8 Q9.5 -8.3 9.1 -6.2 Q8.8 -4.1 6.1 -4.7 L-3.5 .3 Q-3.2 2.7 -4.9 3.1 Q-6.6 3.5 -7 2 Q-9.2 2 -7.7 .3 Z', '#ecdfbd', '#766651')
      break
    case 'salt':
      ink(ctx, 'M-8 .3 -6.8 -4 -3.4 -4.8 -1.2 -2.4 -1.7 .8 -5.8 2.2 Z M-1.6 -.8 -.5 -7.2 3.1 -8.2 5.4 -5 4 -.6 .7 .8 Z M3.1 1 4.8 -3.1 7.8 -2.8 8.4 .3 6.2 2.1 Z', '#e7e5cd', '#979c8a', .8)
      strokeInk(ctx, 'M-.5 -7.2 2 -6 3.1 -8.2 M-6.8 -4 -4.7 -3.6', '#fff8dc', 1)
      break
    case 'clay':
      ink(ctx, 'M-8.2 .2 Q-8 -3.7 -5 -5 Q-2 -7.1 .6 -5.3 Q5 -6 7.1 -3.5 L8.2 -.3 Q6 2.1 1.3 2.1 Q-4 3.3 -8.2 .2 Z', '#bd835f', '#785740')
      strokeInk(ctx, 'M-5 -3 Q-2.7 -4.6 .8 -3.7', '#dca885', 1)
      break
    case 'mineral':
      ink(ctx, 'M-8 0 -6 -5.8 -.8 -8.1 4.5 -6.1 8 -1.3 4.7 2 -2.5 2.4 Z', '#805a48', '#514741')
      strokeInk(ctx, 'M-5 -3 -1.7 -5 1.3 -4.1 4.2 -5 M-.2 .7 3.1 -1.5 5.7 -1.3', '#ce8958', 1.3)
      break
    case 'charcoal':
      ink(ctx, 'M-8 .2 -7 -4.4 -3.1 -5 -1.4 -7.3 5.8 -6.6 8.1 -3 4.8 .8 -.7 2 Z', '#3e413b', '#2f312d')
      strokeInk(ctx, 'M-5.4 -.8 -.9 -3.1 -1.4 -5.2 M.1 .1 4.1 -2.4', '#818276', .9)
      break
    case 'meat':
      ink(ctx, 'M-8 -1.6 Q-9 -4.5 -5.3 -5.5 L-.6 -7.9 Q2.2 -9.1 5.2 -6.5 Q9.2 -3.2 7.2 -.5 Q4.7 2.2 .1 1.7 L-4.9 .8Z', '#cb8172', '#744d44', .9)
      strokeInk(ctx, 'M-5 -3.9 -2.7 -3.1 M-.4 -5.5 2.9 -6 M2.3 -.5 5.2 -2.4', '#eab9a0', .9)
      break
    case 'stone':
      ink(ctx, 'M-8.2 -.2 -5.8 -5.5 -.2 -7.2 5.4 -5 8 -1.3 5 1.7 -3.6 2.2 Z', '#919596', '#545c5c')
      ink(ctx, 'M-5.8 -5.5 -.2 -7.2 3 -5.3 .8 -3.7 -5.2 -2.9 Z', '#bdc1b6')
      break
  }
}

export function paintMaterial(ctx: Ink, shape: MaterialSprite) {
  ctx.save()
  if (shape.fragment) ctx.scale(.74, .74)
  dot(ctx, 0, 1, 8.8, 2.1, 'rgba(42,49,41,.25)')
  if (shape.second && !shape.implement) {
    ctx.save()
    ctx.translate(-1.6, -.8)
    ctx.rotate(.44)
    drawPart(ctx, shape.second)
    ctx.restore()
  }
  if (shape.implement === 'scraper') {
    const face = shape.first === 'bone' ? '#e5d6b3' : shape.first === 'mineral' ? '#ae8060' : '#bab9a6'
    ink(ctx, 'M-7.7 -.1 -6 -3.2 -1 -7.5 3.2 -8.7 6.7 -7 7.5 -4.7 4.5 -2.2 -4.2 2.4 -6.4 2.2Z', face, '#555448', .9)
    ink(ctx, 'M-5.8 -.5 -1.5 -5.3 2.2 -6.7 3.3 -5 -1.1 -2.8Z', 'rgba(255,244,204,.65)')
    strokeInk(ctx, 'M1 -5.1 3.5 -5.8 M-4.1 .6 -1.8 -.4', '#ada98d', .8)
  } else if (shape.implement === 'mallet') {
    const face = shape.first === 'branch' ? '#ad8052' : shape.first === 'mineral' ? '#a67051' : '#989887'
    ink(ctx, 'M-7.7 1.6 Q-7.2 .1 -6 -.4 L-.4 -4.9 -1.6 -6.3 Q-2.2 -7.4 -.8 -8.9 L1.5 -10 Q2.8 -10.3 4.8 -8.7 L7.7 -6.1 Q8.7 -4.9 7.2 -3.2 L5.3 -1.8 Q3.8 -.9 2 -3.2 L-5.5 2.9 Q-7.2 3.8 -7.7 1.6Z', face, '#594f3f', 1)
    strokeInk(ctx, 'M-.4 -7.7 1.7 -8.9 6.1 -5.1 M-5.9 1.2 -1.3 -2.6', 'rgba(245,224,182,.75)', .8)
  } else if (shape.implement === 'stoneAxe') {
    ink(ctx, 'M-8.7 .6 Q-9.2 -1.7 -7 -3.4 L-.4 -8.6 Q3.3 -11 6.3 -9.1 Q9.2 -6.9 8.3 -4.5 L4.8 -3.1 -.7 -.2 -5.6 2.4 Q-7.5 3 -8.7 .6Z', '#8e9a98', '#455152', .9)
    ink(ctx, 'M-5.3 -.5 -3.8 -3.8 2.6 -8.4 4.3 -6.7 2.4 -4.8Z', '#b6c0b9')
    strokeInk(ctx, 'M2.4 -8.8 Q6.5 -11.2 8.2 -6.9 L8.3 -4.9', '#e4dfc8', 1.15)
  } else if (shape.implement === 'huntingStaff') {
    ink(ctx, 'M-8.5 2.6 Q-8.7 1.9 -7.7 1.2 L2.1 -6.7 9.6 -11.8 4.1 -5.4 -7.3 3.1 Q-8.3 3.6 -8.5 2.6Z', '#ae8051', '#5b4530', .85)
    strokeInk(ctx, 'M-6.3 1.2 1.6 -5.2 M3.1 -6.5 7.4 -9.8', '#e3bd83', .65)
  } else if (shape.tool === 'basket') {
    strokeInk(ctx, 'M-4.9 -4 Q-4.5 -11.2 .1 -11 Q5.1 -11.2 5 -4', '#8e7849', 1.6)
    ink(ctx, 'M-8 -5.3 Q-.2 -7 8 -5.3 L5.3 1.2 Q.3 4 -5.6 1.2Z', '#c4a26c', '#62523a')
    strokeInk(ctx, 'M-6.7 -3 Q0 -.8 6.7 -3 M-6 -.7 Q0 1.2 6 -.8 M-4.6 -4.8 L-3.1 1.5 M-1.6 -5.2 L-1.1 2 M2 -5 L1.6 2 M5.4 -4.9 L4.2 1.3', '#806742', .65)
  } else if (shape.tool === 'barkGuard') {
    ink(ctx, 'M-7.8 -4.5 Q-7.7 -7 -3.2 -8.8 L4.6 -6.9 Q8.7 -5.6 7.7 -2 L6.9 1 Q6.5 3.8 2.4 3.4 L-5.8 -.1 Q-8 -.6 -7.8 -4.5Z', '#886344', '#5b4836')
    ink(ctx, 'M1.5 -3.2 Q1.6 -7.2 4.7 -6.5 Q7.2 -6 6.7 -2.6 L6.2 .7 Q5.8 2.2 3.9 1.8 Q.7 .6 1.5 -3.2Z', '#4b4439')
    strokeInk(ctx, 'M-4.3 -7.5 Q-6.1 -3.6 -5.3 -.5 M-1.7 -6.9 Q-3.8 -3 -2.7 .5', '#cab384', .95)
  } else if (shape.billet) {
    ink(ctx, 'M-7 1.3 Q-9 .1 -7.7 -2.7 L4.8 -8.2 Q7.3 -9.1 8.4 -6.9 L8.2 -4.4 -4.6 2.3Z', '#9c704a', '#5b4938', .9)
    strokeInk(ctx, 'M-4.1 -.6 5.9 -5.1 M-3.1 -2.3 4.9 -6', '#d2ab77', .7)
    ink(ctx, 'M-7.9 -2.8 Q-5.7 -3.7 -4.4 -.8 Q-3.6 1.3 -5.1 2.1 Q-7.7 2.7 -8.5 -.2Z', '#e3c18c', '#765a3e', .7)
  } else if (shape.first === 'meat' && (shape.cooking === 'heating' || shape.cooking === 'cooked')) {
    ink(ctx, 'M-8 -1.6 Q-9 -4.5 -5.3 -5.5 L-.6 -7.9 Q2.2 -9.1 5.2 -6.5 Q9.2 -3.2 7.2 -.5 Q4.7 2.2 .1 1.7 L-4.9 .8Z',
      shape.cooking === 'cooked' ? '#ae7343' : '#c98562', '#634a39', .9)
    strokeInk(ctx, 'M-4.7 -3.3 -2.9 -1.5 M-1.6 -5.3 1 -2.2 M2 -6.4 4.7 -3.4', '#74482f', 1.05)
  } else drawPart(ctx, shape.first)
  if (shape.fireStone) {
    strokeInk(ctx, 'M-5.3 -1.9 -2.2 -3 -.4 -5.2 M-2.2 -3 .4 -2.1 3.9 -4.2', '#eed49a', 1.1)
    dot(ctx, 3.5, -4.7, .8, .65, '#fff0bd')
  }
  if (shape.burning) {
    ctx.save()
    ctx.translate(6.7, -7)
    paintTorchFlame(ctx)
    ctx.restore()
  }
  if (shape.wet) strokeInk(ctx, 'M-3.5 -.9 Q-2.7 -1.8 -1.4 -1.7', '#bedbd7', .9)
  ctx.restore()
}

export function paintBrinePool(ctx: Ink, pool: Position & { waterKg: number }) {
  ink(ctx, 'M-10 -.4 Q-9 -4.8 -4.6 -4.2 Q.8 -6.5 4 -4.4 Q9.5 -4.8 10.1 -1.3 Q11 1.1 7.3 2.2 Q4.6 4.1 .1 3.1 Q-5.3 4.7 -8.8 2.3 Q-11.2 1.8 -10 -.4 Z',
    pool.waterKg > 0 ? '#729a9c' : '#aa9e86', '#d2c8a9', 1)
  if (pool.waterKg > 0) strokeInk(ctx, 'M-6.3 -.5 Q-4.1 -1.7 -1.9 -1.1 M1.8 .8 Q4.4 -.4 6.7 -.1', '#bbd7d0', .75)
}
