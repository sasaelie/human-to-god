import type { AnimalSpecies, Position } from '../types/simulation'
import { angle, type AnimalPose, type Frame } from './actorMotion'
import { dot, ink, strokeInk } from './atlasInk'
import { eye, limb, shadow, type Ink, type Joint } from './figureInk'

export interface AnimalSprite extends Frame<AnimalPose>, Position {
  species: AnimalSpecies
  juvenile: boolean
}

type Walker = Exclude<AnimalSpecies, 'rabbit' | 'beaver'>
const coats = {
  wolf: { back: '#4b5c67', coat: '#889291', belly: '#e5dfc9', leg: '#555b59', edge: '#273036', light: '#b5baad' },
  fox: { back: '#ac4924', coat: '#e37a32', belly: '#fff2d6', leg: '#482f2b', edge: '#542e22', light: '#ffa64a' },
  deer: { back: '#995035', coat: '#c9884a', belly: '#ffe6bc', leg: '#794530', edge: '#513122', light: '#e9b46b' },
  ibex: { back: '#645045', coat: '#ac8561', belly: '#f1d9ac', leg: '#5e493e', edge: '#413128', light: '#d9ac78' },
}
type Coat = typeof coats[Walker]

function legs(ctx: Ink, s: AnimalSprite, c: Coat, phase: number, height: number, near: boolean, hoof: boolean) {
  const running = s.pose === 'run' || s.pose === 'chase', moving = running || s.pose === 'walk' || s.pose === 'graze'
  const rest = s.pose === 'rest'
  for (const front of [false, true]) {
    const sign = front ? 1 : -1
    const t = phase + (near ? 0 : running ? 1.16 : Math.PI) + (front ? 0 : Math.PI)
    const stride = moving ? Math.sin(t) : 0
    const lift = moving ? Math.max(0, Math.cos(t)) : 0
    const shoulder = front ? 3.08 : -4.93
    const x = shoulder + (near ? -.61 : .61)
    const footX = rest ? x + sign * (near ? 2.67 : 4.65) :
      x + sign * (front ? .1 : .54) + (near ? -.9 : .9) + (running ? 4.43 : s.pose === 'graze' ? 1.08 : 2.43) * stride
    const y = -.63 - lift * (running ? 2.61 : 1.25)
    const kneeX = rest ? x - 1.51 : x + .36 * stride + (front ? -.28 - lift : .79)
    const hockX = rest ? x + sign * .73 : x + (footX - x) * .81 + (front ? .13 + lift * 1.9 : -.69 - lift)
    const top: Joint = [x, -height + .31], knee: Joint = [kneeX, rest ? -1.19 : -height * .62 - lift * .67]
    const ankle: Joint = [hockX, rest ? -.74 : -height * .36 - lift * 1.39]
    const toe: Joint = [footX, y]
    const color = near ? c.coat : c.leg
    limb(ctx, top, knee, ankle, [front ? 1.36 : 1.8, front ? .66 : .88, .47], color, c.edge, near ? c.light : undefined)
    limb(ctx, ankle, [(footX + hockX) / 2, (ankle[1] + y) / 2], toe, [.45, .35, .39],
      near && s.species !== 'fox' ? (hoof ? c.coat : c.belly) : c.leg, c.edge)
    if (hoof) {
      ctx.save()
      ctx.translate(footX, y)
      ink(ctx, 'M-.58 -.14 L.38 -.31 1.11 .5 -.59 .51Z', '#332827')
      ctx.restore()
    } else {
      dot(ctx, footX + .26, y + .09, 1.01, .55, c.edge)
      dot(ctx, footX + .31, y - .12, .81, .34, near ? color : c.leg)
    }
  }
}

function tail(ctx: Ink, s: AnimalSprite, c: Coat, phase: number, hoof: boolean) {
  ctx.save()
  ctx.translate(-6.19, -.58)
  const swish = Math.sin(phase) * (s.pose === 'run' || s.pose === 'chase' ? .19 : .1)
  if (hoof) {
    ctx.rotate(swish)
    ink(ctx, 'M.65 .91 Q-1.6 .1 -2.37 -2.68 Q-.42 -2.85 1.25 -.75Z', c.belly, c.edge, .46)
    ink(ctx, 'M-2.23 -2.38 -.15 -1.81 .28 -.45Z', c.back)
  } else {
    ctx.rotate((s.pose === 'rest' ? .51 : s.pose === 'chase' ? .48 : s.pose === 'run' ? .35 : 0) + swish)
    if (s.species === 'fox') {
      ink(ctx, 'M1 -.44 Q-4.1 -3.08 -7.51 1.33 L-10.36 4.42 Q-7.9 3.97 -5.69 4.31 Q-1.94 4.3 1.39 1.16Z', c.coat, c.edge, .53)
      ink(ctx, 'M-10.1 4.21 L-7.57 1.74 -6.05 1.25 -6.48 2.26 -4.74 2.49 -5.43 3.99Z', c.belly)
      strokeInk(ctx, 'M-6.02 .69 Q-3.78 -1.13 -1.18 -.51', c.light, .55)
    } else {
      ink(ctx, 'M.3 -.97 Q-2.12 -1.07 -4.6 1.42 Q-6.4 3.1 -8.7 2.89 L-7.53 3.87 -8.1 4.23 Q-4.75 5.41 -1.48 2.64 L.62 1.3Z', c.back, c.edge, .51)
      ink(ctx, 'M-7.92 3.25 Q-4.52 3.16 -1.6 .37 L-.49 1.06 Q-4.67 4.67 -7.92 3.25Z', c.light)
    }
  }
  ctx.restore()
}

function antlers(ctx: Ink, ibex: boolean) {
  if (ibex) {
    strokeInk(ctx, 'M.68 -1.43 Q-1.82 -8.34 -6.1 -6.12 M-.3 -1.01 C-2.11 -8.25 -9.32 -7.82 -8 -4.08', '#392d25', 1.54)
    strokeInk(ctx, 'M-.56 -1.49 C-2.84 -8.32 -8.35 -7.11 -8 -4.48', '#baa080', .72)
    strokeInk(ctx, 'M-1.37 -2.53 -.53 -2.95 M-2.07 -3.85 -1.37 -4.36 M-3.18 -5.05 -2.64 -5.75 M-4.42 -5.74 -4.12 -6.52', '#604335', .41)
    return
  }
  strokeInk(ctx, 'M-.44 -1.54 Q-3.49 -3.66 -4.45 -6.95 M-3.62 -5.02 -6.2 -6.2 M-2.07 -3.06 -2.25 -6 M.03 -1.72 Q2.37 -4.7 2.03 -7.38 M1.97 -5.23 3.82 -6.45 M1.36 -3.87 .14 -6.03', '#4b3426', .87)
  strokeInk(ctx, 'M-.13 -2.07 Q-3.38 -4.15 -4.49 -6.89 M.02 -2 Q2.41 -5.06 2.03 -7.29', '#daa86a', .32)
}

function head(ctx: Ink, s: AnimalSprite, c: Coat, hoof: boolean) {
  const fox = s.species === 'fox', goat = s.species === 'ibex'
  const asleep = s.pose === 'rest'
  if (hoof) {
    if (!s.juvenile) antlers(ctx, goat)
    ink(ctx, 'M-.72 -1.01 Q-3.91 -.93 -4.13 -3.31 Q-1.61 -3.38 -.08 -1.65 L1.69 -3.11 1.34 -1.36Z', c.coat, c.edge, .43)
    strokeInk(ctx, 'M-3.56 -2.85 -1.78 -1.84', '#eab9a0', .56)
    ink(ctx, 'M-1.47 .52 Q-1.27 -2.3 .61 -1.94 L1.77 -1.1 Q2.86 -.22 4.12 .32 Q4.76 .94 3.67 1.8 L1.54 1.65 Q-1.29 1.38 -1.47 .52Z', c.coat, c.edge, .46)
    ink(ctx, 'M-.58 -.1 L1.25 .81 4.2 .88 3.59 1.57 1.09 1.41Z', c.belly)
    if (goat) ink(ctx, 'M.8 1.36 1.49 3.12 2.18 1.34Z', c.edge)
    strokeInk(ctx, 'M.38 -1.44 1.82 -.79', c.light, .41)
    dot(ctx, 3.95, .63, .53, .42, '#302321')
    eye(ctx, .95, -.5, .42, asleep)
  } else {
    ink(ctx, 'M-2.16 -1.1 L-1.34 -4.05 .16 -2.37 1.52 -4.32 1.97 -1.19 2.85 -.29 5.02 .54 Q5.41 1.54 3.9 1.86 L1.38 2.1 -.64 2.88 -.47 1.94 -2.65 1.31Z', c.coat, c.edge, .55)
    ink(ctx, 'M-2.35 -1.23 -1.31 -3.69 -.29 -2.12 .78 -1.78 -.88 .38 -2.61 .76 -2.01 -.05Z', c.back)
    ink(ctx, 'M-1.37 -2.99 -.41 -2.01 -1.59 -1.66Z M1.21 -2.33 1.4 -3.37 1.62 -2Z', '#d99980')
    ink(ctx, 'M-2.21 .57 -.58 .42 .65 -.26 2.18 .71 4.78 1 4.11 1.64 1.29 1.98 -.41 2.55 -.21 1.55Z', c.belly)
    strokeInk(ctx, 'M1.04 -.98 1.92 -.94', fox ? '#ffe4a8' : '#f3e5c4', .49)
    strokeInk(ctx, 'M2.76 1.16 4.59 1.32', c.edge, .22)
    eye(ctx, 1.64, -.41, .42, asleep)
    dot(ctx, 4.83, .67, .62, .43, '#271d21')
  }
}

function quadruped(ctx: Ink, s: AnimalSprite, phase: number) {
  const species = s.species
  if (species === 'rabbit' || species === 'beaver') return
  const c = coats[species]
  const hoof = species === 'deer' || species === 'ibex'
  const low = s.pose === 'drink' || s.pose === 'feed' || s.pose === 'graze'
  const rest = s.pose === 'rest', run = s.pose === 'run' || s.pose === 'chase'
  const bob = Math.sin(phase * 2) * (run ? .47 : s.pose === 'walk' ? .21 : .08)
  const height = rest ? 3.26 : (hoof ? 9.91 : 8.44) + bob
  const nod = Math.sin(phase) * (low ? .34 : .2)
  const neckX = low ? 8.12 : rest ? 5.84 : run ? 7.29 : 6.26
  const neckY = low ? height - 4.12 + nod : s.pose === 'chase' ? -.21 + nod : rest ? (hoof ? -3.64 : .21) :
    (run ? -.65 : 1) * (hoof ? -1.86 : -.82) + (hoof ? -3.83 : -2.37) + nod
  if (species === 'fox') ctx.scale(.91, .86)
  shadow(ctx, rest ? 9.13 : 9.82)
  legs(ctx, s, c, phase, height, false, hoof)
  ctx.save()
  ctx.translate(0, -height)
  tail(ctx, s, c, phase, hoof)
  ink(ctx, 'M-7.37 .33 Q-7.8 -3.23 -4.11 -3.07 L.38 -2.61 Q4.01 -3.96 5.54 -1.12 Q6.61 2.67 3.21 3.12 Q.24 3.82 -3.35 2.18 Q-7.65 3.84 -7.37 .33Z', c.coat, c.edge, .55)
  ink(ctx, 'M-7.03 -.52 Q-6.57 -3.31 -3.58 -2.83 L1.71 -2.56 4.33 -2.09 2.13 -.48 1.14 -1.07 -1.94 -.64 -1.13 -1.38 -4.17 -1.07Z', c.back)
  ink(ctx, 'M-4.16 1.34 Q-.37 2.31 3.92 1.35 L4.16 2.47 Q1.7 4.13 -4.16 1.34Z', c.belly)
  strokeInk(ctx, 'M-6.77 -.76 Q-5.86 -2.24 -4.43 -2.18 L-.72 -1.88', c.light, .47)
  if (hoof) {
    ink(ctx, 'M-7.07 -.83 Q-5.86 -.54 -5.81 1.56 L-6.93 .84Z', c.belly)
    if (s.juvenile && species === 'deer') {
      for (const [x, y] of [[-5,-.87],[-3.6,-1.47],[-2,-.89],[-3.83,.21],[-.47,-1.24],[-1.28,.32]]) dot(ctx, x, y, .43, .32, c.belly)
    }
  }
  limb(ctx, [2.78, -.55], [4.67, neckY * .38], [neckX, neckY], [2.42, 1.98, 1.22], c.coat, c.edge, c.light)
  ctx.restore()
  legs(ctx, s, c, phase, height, true, hoof)
  ctx.save()
  ctx.translate(0, -height)
  // Haunches overlap the upper joints even at full extension.
  ink(ctx, 'M-6.95 -1.46 Q-4.8 -2.3 -3.11 -.22 L-3.49 2.42 Q-4.7 3.21 -6.81 2.21Z', c.coat)
  strokeInk(ctx, 'M-6.5 -.46 Q-5.41 -1.48 -4.11 -.73 M-3.94 -.36 -3.45 .38', c.light, .48)
  ink(ctx, 'M.28 -.63 Q2.75 -3.85 5.03 -1.54 L4.98 1.91 3.9 1.06 3.62 2.13 1.06 1.59 1.63 .42Z', c.coat)
  if (!hoof) {
    ink(ctx, 'M.66 -1.57 2.51 -3.07 2.36 -2.28 4.68 -3.05 3.68 -.93 2.67 -.24 2.79 -1.09 .12 -.16Z', c.back)
    ink(ctx, 'M4.12 .49 5.97 -.3 5.06 1.78 3.69 2.82 3.97 1.54 3.19 2.02Z', c.belly)
  }
  ctx.translate(neckX, neckY)
  ctx.rotate(low ? .6 + .055 * nod : s.pose === 'chase' ? .06 : run ? -.14 : rest ? .17 : -.04)
  if (s.juvenile) ctx.scale(1.09, 1.09)
  head(ctx, s, c, hoof)
  ctx.restore()
}

function rabbit(ctx: Ink, s: AnimalSprite, phase: number) {
  const rest = s.pose === 'rest', low = s.pose === 'drink' || s.pose === 'feed' || s.pose === 'graze'
  const spring = s.pose === 'walk' || s.pose === 'run' || s.pose === 'graze' ? Math.max(0, Math.sin(phase)) : 0
  const leap = spring * (s.pose === 'run' ? 1 : low ? .21 : .57)
  const edge = '#524336', cream = '#fff3da', coat = s.juvenile ? '#cfb99f' : '#cbbca6'
  shadow(ctx, 5.2)
  ctx.save()
  ctx.translate(0, -2.03 * leap)
  dot(ctx, -4.87, -3.31, 1.73, 1.59, edge)
  dot(ctx, -4.94, -3.39, 1.47, 1.37, cream)
  limb(ctx, [-2.49,-3.45], [-4.26 - leap,-1.44], [-1.57 - leap * 5.15,-.56], [1.32,.81,.56], coat, edge)
  limb(ctx, [1.61,-4.31], [1.73 + leap,-1.55], [3.74 + leap * 2.12,-.63], [.98,.58,.49], cream, edge)
  ink(ctx, 'M-4.96 -2.47 Q-5.48 -6.39 -2.77 -7.1 Q-.01 -7.84 1.48 -6.59 Q3.86 -5.59 3.2 -3.48 Q2.79 -1.11 .1 -1.2 L-2.87 -1.13Z', coat, edge, .56)
  ink(ctx, 'M-3.94 -5.84 Q-1.11 -7.98 1.83 -5.71 L.43 -5.83 .95 -5.11 Q-1.17 -6.39 -3.94 -5.84Z', '#efdfc3')
  ink(ctx, 'M-3.82 -4.72 Q-.86 -6.29 -.34 -3.53 Q.18 -1.77 -2.35 -1.63 L-.93 -1.17 Q-4.84 -.46 -4.67 -2.13Z', '#a28c78')
  ink(ctx, 'M1.04 -5.76 L3.7 -5.83 Q3.17 -1.86 .28 -1.62 L1.5 -3.07Z', cream)
  ctx.translate(2.11 + leap * 1.14, low ? -2.84 + .26 * Math.sin(phase) : rest ? -4.14 : -7.27 + leap)
  ctx.rotate(low ? .55 : -.09)
  for (const near of [false, true]) {
    ctx.save()
    ctx.translate(near ? -.76 : .8, -.89)
    ctx.rotate((near ? -.38 : .14) - (rest || leap ? .91 : low ? .69 : .08 * Math.cos(phase)))
    ink(ctx, 'M-.58 .18 Q-1.89 -4.61 -.12 -7.45 Q1.84 -6.18 .52 .33Z', near ? coat : '#ac917b', edge, .49)
    ink(ctx, 'M-.36 -.93 Q-1 -3.73 -.12 -6.04 Q.67 -4.08 -.36 -.93Z', '#bd7864')
    ctx.restore()
  }
  ink(ctx, 'M-2.07 -.38 Q-1.72 -3.19 1.07 -2.17 Q2.33 -1.89 2.98 -.31 L4.01 .6 Q3.58 2.02 1.09 2.2 Q-1.98 2.21 -2.07 -.38Z', coat, edge, .53)
  ink(ctx, 'M-.94 .36 Q1.46 1.21 3.78 .35 Q3.3 2.09 1.18 1.93Z', cream)
  eye(ctx, 1.87, -.57, .51, rest)
  dot(ctx, 3.77, .39, .36, .29, '#6d403d')
  strokeInk(ctx, 'M3.08 1.02 4.81 .99 M2.91 1.39 4.47 1.88', '#644d3e', .17)
  ctx.restore()
}

function beaver(ctx: Ink, s: AnimalSprite, phase: number) {
  const edge = '#40291f', low = s.pose === 'feed' || s.pose === 'drink' || s.pose === 'graze'
  const resting = s.pose === 'rest'
  const step = s.pose === 'run' || s.pose === 'walk' || s.pose === 'graze' ? Math.sin(phase) : 0
  shadow(ctx, 8)
  ctx.save()
  ctx.translate(-5.18, -2.43)
  ctx.rotate(.1 * Math.sin(phase))
  ink(ctx, 'M1 -1.47 Q-3.85 -1.35 -8.97 .74 Q-10.69 2.93 -7.74 3.21 Q-3.21 3.33 1.69 1.04Z', '#695142', edge, .46)
  strokeInk(ctx, 'M-8.8 2.13 -6.9 .31 M-6.58 2.79 -3.37 -.68 M-4.02 2.4 -1.52 -.72 M-7.98 .74 -5.59 2.65 M-5.6 .1 -3.96 1.98 M-3.3 -.43 -1.93 1.06', '#ae8b68', .33)
  ctx.restore()
  for (const sign of [-1, 1]) {
    const lift = Math.max(0, sign * Math.cos(phase)) * (s.pose === 'run' ? 1.3 : s.pose === 'walk' || s.pose === 'graze' ? .67 : 0)
    limb(ctx, [sign * 3.22,-4.26], [sign * 3.24,-2.14 - lift], [sign * (4 + 1.61 * step),-.66 - lift], [1.54,.87,.58], '#6b3e29', edge)
  }
  if (resting) ctx.translate(0, 1.27)
  ink(ctx, 'M-7.37 -3.01 Q-7.62 -9.74 -1.41 -9.64 Q3.52 -9.71 5.23 -5.29 Q6.07 -1.27 .09 -1.58 Q-6.16 -.85 -7.37 -3.01Z', '#965435', edge, .62)
  ink(ctx, 'M-6.46 -5.55 Q-4.43 -10.73 1.79 -8.02 L.12 -7.82 1.26 -7.1 Q-2.26 -8.07 -6.46 -5.55Z', '#c68549')
  ink(ctx, 'M-6.56 -2.68 Q-3.1 -3.84 -1.83 -5.61 L-2.14 -4.34 2.85 -5.55 1.88 -2.16Z', '#793d27')
  ctx.save()
  ctx.translate(5.1, low ? -3.34 + .22 * Math.sin(phase) : resting ? -3.43 : -6.01 - .22 * step)
  ctx.rotate(low ? .31 : 0)
  ink(ctx, 'M-2.37 -1.87 Q-.72 -4.31 1.66 -2.51 L3.47 -.63 Q5.98 2.39 1.57 2.87 L-1.52 2.53Z', '#ad6839', edge, .51)
  dot(ctx, -.91, -2.63, 1.16, 1.1, edge)
  dot(ctx, -.9, -2.71, .76, .68, '#ce9057')
  dot(ctx, 2.1, 1.18, 1.98, 1.11, '#eab675')
  dot(ctx, 3.87, .36, .82, .54, '#2e211d')
  eye(ctx, 1.7, -.94, .46, s.pose === 'rest')
  strokeInk(ctx, 'M2.21 .95 5.05 1.32 M2.17 1.4 4.76 2.21', '#65432c', .2)
  ctx.restore()
}

export function paintAnimal(ctx: Ink, sprite: AnimalSprite): void {
  ctx.save()
  const phase = angle(sprite.frame)
  if (sprite.species === 'rabbit') rabbit(ctx, sprite, phase)
  else if (sprite.species === 'beaver') beaver(ctx, sprite, phase)
  else quadruped(ctx, sprite, phase)
  ctx.restore()
}

export function paintAnimalSwatch(ctx: Ink, species: AnimalSpecies, juvenile = false): void {
  ctx.save()
  ctx.lineJoin = ctx.lineCap = 'round'
  paintAnimal(ctx, { species, juvenile, frame: 0, pose: 'stand', x: 0, y: 0, left: false })
  ctx.restore()
}
