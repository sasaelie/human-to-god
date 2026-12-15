import { biologicalAge } from '../engine/humanLife'
import { humanSex } from '../engine/humanSex'
import type { Human, Position } from '../types/simulation'
import { dot, ink, strokeInk } from './atlasInk'
import { angle, type Frame, type HumanPose } from './actorMotion'
import { eye, limb, shadow, type Ink, type Joint } from './figureInk'

const complexions = [
  { skin: '#d7925d', shade: '#9e5337', highlight: '#f9c587', hair: '#49332b' },
  { skin: '#ac6745', shade: '#784133', highlight: '#e5a56a', hair: '#312829' },
  { skin: '#db9e6d', shade: '#ae6247', highlight: '#ffcf96', hair: '#67412d' },
  { skin: '#8f5036', shade: '#62332c', highlight: '#c98257', hair: '#2b2327' },
] as const

const fur = { rabbit: '#bfbbb0', deer: '#b99263', ibex: '#a38b73', beaver: '#876446', wolf: '#8b9490', fox: '#ca7950' }

type Stage = 'infant' | 'child' | 'adolescent' | 'adult' | 'greying' | 'elder'
interface HumanSprite extends Position, Frame<HumanPose> {
  variant: number
  hairstyle: number
  stage: Stage
  broad: boolean
  hide?: Human['hide']
  hands: number
}

const outline = '#442e29'
const shadowEdge = '#51372e'

export function humanSprite(human: Human, seated = false, motion?: Frame<HumanPose>, hands = 0): HumanSprite {
  const age = biologicalAge(human)
  const stage = age < 2 ? 'infant' : age < 12 ? 'child' : age < 18 ? 'adolescent' :
    age >= 70 ? 'elder' : age >= 50 ? 'greying' : 'adult'
  const male = humanSex(human) === 'male'
  let hash = 17
  for (let i = 0; i < human.id.length; i++) hash = Math.imul(hash ^ human.id.charCodeAt(i), 16777619)
  const pose = seated ? 'seated' : human.activity === 'sleeping' ? 'sleep' : motion?.pose ?? 'stand'
  return { x: human.x, y: human.y, stage, variant: (hash >>> 8) % complexions.length,
    hairstyle: (hash >>> 24) % 4, broad: male && age >= 18, hide: human.hide, hands: Math.min(2, hands),
    left: motion?.left ?? false, pose, frame: stage === 'infant' ? 0 : motion?.frame ?? 0 }
}

export function humanUnit(human: Human, scale: number): number {
  const age = biologicalAge(human)
  const growth = Math.min(1, age / 18)
  const lateLife = Math.min(1, Math.max(0, (age - 50) / 35))
  return Math.max(.14, .68 / scale) * (.66 + .34 * growth - .06 * lateLife)
}

export function humanFigureHeight(human: Human, seated = false): number {
  return human.activity === 'sleeping' && !seated ? 9 : biologicalAge(human) < 2 ? 16 : seated ? 17 : 24
}

export function humanSpriteKey(s: HumanSprite): string {
  return ['person', s.variant, s.hairstyle, +s.broad, s.stage, s.hide ?? 'bare', s.hands, s.pose, s.frame].join('/')
}

function face(ctx: Ink, shape: HumanSprite, shut = false) {
  const { skin, shade, highlight, hair: original } = complexions[shape.variant]
  const older = shape.stage === 'elder', grey = shape.stage === 'greying'
  const hair = older ? '#dddcd3' : grey ? '#87837b' : original
  const glint = grey || older ? '#fff5dd' : '#ffffff36'
  const style = shape.hairstyle
  // Back locks, brow, cheek plane and the rim of the ear are separate layers.
  if (!shut && (style === 2 || style === 3)) {
    ink(ctx, 'M-1 -2 Q-4 -1 -3 2 Q-3 3 -4 5 Q-2 4 -1.6 3 L-.8 4 0 2Z', hair, outline, .42)
    strokeInk(ctx, 'M-2.6 -.7 Q-2 1 -2.9 3.2', glint, .36)
  }
  ink(ctx, 'M-2.1 -1.1 Q-.7 -3.1 1.65 -1.9 Q2.45 -1.3 2.35 -.05 L2.97 .95 2.32 1.08 2.07 2.16 Q1.8 2.87 .4 2.6 Q-1 2.4 -1.7 1.1 Q-2.7 .72 -2.1 -1.1Z', skin, outline, .48)
  ink(ctx, 'M-1.6 -.4 Q-.1 .9 .3 1.5 L2.2 1.8 1.94 2.32 Q.2 3.27 -1.8 1Z', shade)
  ink(ctx, 'M1.25 -1.2 L2.18 -1.05 2.1 -.46 1.3 -.5Z M1.18 .52 2 .41 1.72 .97Z', highlight)
  if (shape.broad && style !== 0) {
    ink(ctx, 'M-.95 .5 Q-.04 1.88 1.23 1.4 L2.47 1.52 2.11 2.88 1.56 2.7 1.03 3.44 Q-.95 3.1 -1.24 .83Z', hair, outline, .22)
    strokeInk(ctx, 'M.32 2.1 .84 2.73 M1.45 2.15 1.55 2.47', glint, .24)
  }
  strokeInk(ctx, 'M1.48 1.63 2.16 1.59 M.89 -.52 1.87 -.59', outline, .26)
  eye(ctx, 1.67, -.02, .285, shut)
  ink(ctx, 'M-2.1 1.65 Q-3.52 .41 -2.77 -1.8 L-3.07 -2 Q-1.97 -3.79 -.37 -3.15 Q1.8 -3.74 2.72 -1.67 L2 -1.6 2.21 -.98 Q.36 -1.09 -.31 -1.65 L-.97 -.31 -1.4 .79Z', hair, outline, .44)
  if (style === 2 && !shut) {
    ink(ctx, 'M-2.27 -2.13 Q-4.42 -3.32 -4.74 -.94 Q-4.94 .55 -5.72 1.21 Q-3.78 1.34 -3.06 .15Z', hair, outline, .34)
    strokeInk(ctx, 'M-3.03 -2.06 -3.44 -.63', '#c49759', .52)
  } else if (style === 1) {
    dot(ctx, -1.46, -3.35, 1.38, 1.04, outline)
    dot(ctx, -1.48, -3.4, 1.14, .81, hair)
    strokeInk(ctx, 'M-2.4 -2.53 -1 -2.66', '#e7aa65', .36)
  } else if (style === 3) {
    for (const [x, y] of [[-2.53,-1.7],[-2,-2.61],[-.83,-2.89],[.24,-2.78],[1.37,-2.27]]) {
      dot(ctx, x, y, .87, .83, hair)
      dot(ctx, x - .15, y - .42, .38, .2, glint)
    }
  }
  strokeInk(ctx, 'M-2.31 -1.82 Q-1.71 -2.89 -.51 -2.56 M-.12 -2.64 Q.89 -2.74 1.64 -2.08', glint, .42)
  dot(ctx, -1.45, .32, .56, .74, skin)
  dot(ctx, -1.47, .36, .28, .4, shade)
}

function mantle(ctx: Ink, hide: NonNullable<Human['hide']>) {
  ink(ctx, 'M-3.65 -6.58 Q-2.2 -8.67 -.92 -7.61 Q.04 -6.53 1.82 -7.63 L3.37 -5.85 2.46 -4.25 1.99 -4.8 2.11 .3 2.85 2.1 1.68 1.71 1.2 2.6 -.35 1.79 -1.75 2.7 -2.16 1.7 -3.32 2.15 -2.52 -.72 -2.53 -4.35 -3.51 -3.86Z', fur[hide], outline, .5)
  ink(ctx, 'M-2.6 -6.3 Q-.26 -4.56 2.62 -5.3 L1.45 -3.95 -.53 -4.3 .27 -3.54 -1.84 -3.64 -1.67 1.6 -2.79 1.94 -2.53 -.5Z', '#301a1655')
  ink(ctx, 'M-3.26 -6.32 -2 -7.74 Q-.48 -6.27 1.9 -7.28 L2.85 -6.03 1.35 -6.27 1.73 -5.67 -.5 -6 -.4 -5.34Z', '#fff4d888')
  strokeInk(ctx, 'M-2.34 -1.81 Q.1 -.82 2.05 -1.81', '#5b3e31', .73)
  strokeInk(ctx, 'M1.5 -1.56 1.22 .49 M1.5 -1.56 2.07 -.56', '#e5c694', .32)
}

function sleep(ctx: Ink, s: HumanSprite) {
  const { skin, shade, highlight } = complexions[s.variant]
  shadow(ctx, 11)
  limb(ctx, [2,-3.3], [6.9,-2.8], [9,-.85], [1.32, .94, .58], shade, outline)
  limb(ctx, [2.4,-3.1], [4.1,-5.27], [7.6,-1], [1.67, 1.08, .73], skin, outline, highlight)
  ink(ctx, 'M-5 -3 Q-3 -7.88 2.5 -5.74 Q5.77 -4.62 3.6 -1.66 Q.4 .68 -5 -1.79Z', s.hide ? fur[s.hide] : skin, outline, .55)
  ink(ctx, 'M-4 -2.65 Q-1 -1.9 3.61 -2.95 Q2.18 .41 -4.46 -1.84Z', '#4523174d')
  limb(ctx, [-3,-3.8], [-3.6,-1.11], [-8.84,-.9], [1, .77, .61], skin, outline, highlight)
  ctx.save()
  ctx.translate(-7,-4.25)
  ctx.rotate(-.64)
  face(ctx, s, true)
  ctx.restore()
}

/** Coordinates in figure units, relative to ground contact, facing right. */
function stance(s: HumanSprite) {
  const phase = angle(s.frame)
  const run = s.pose === 'run', moving = run || s.pose === 'walk'
  const stride = moving ? Math.sin(phase) : 0
  const task = Math.sin(s.frame * Math.PI / 12)
  const kneel = s.pose === 'drink' ? .92 : s.pose === 'reach' ? .35 + .62 * task : 0
  const lean = s.pose === 'work' ? .22 + .22 * task : kneel ? .25 + .58 * kneel :
    s.pose === 'eat' ? .12 * task : (run ? .25 : moving ? .1 : .01) + (s.stage === 'elder' ? .21 : 0)
  const hip = -8.78 + 4.69 * kneel - (moving ? Math.abs(stride) * (run ? .86 : .43) : 0)
  return { hip, lean, kneel, stride, lift: moving ? Math.cos(phase) : 0, task, run, moving }
}

type Stance = ReturnType<typeof stance>
function hand(s: HumanSprite, pose: Stance, near: boolean): Joint {
  const { task, hip, stride, run, moving } = pose
  const sign = near ? 1 : -1
  if (s.pose === 'eat' && near) return [4.1 - task * .68, -11.2 - task * 5.34]
  if (s.pose === 'drink') return [7.6 + sign * .7, near ? -1.6 - 6.05 * task : -1.2]
  if (s.pose === 'reach') return near ? [6.9, -4.7 + 4.05 * task] : [4.38, -5.15]
  if (s.pose === 'work') return [5.26 + sign * .73, -10.19 - (near ? 2.8 * (1 - task) : 0)]
  if (s.pose === 'seated') return [3.7 + sign * .94, -9.93]
  if (s.hands >= (near ? 1 : 2)) return [near ? 4.68 : -4.33, hip - 1.65]
  if (moving) return [1.32 - stride * (run ? 4.74 : 3.74) * sign, hip - (run ? 3.37 : .22) - Math.abs(stride)]
  return [near ? -3.48 : 3.73, hip + .66]
}

function sizeOf(s: HumanSprite): Joint {
  return s.stage === 'child' ? [.84, .89] : s.stage === 'adolescent' ? [.93, .97] :
    s.stage === 'elder' ? [.93, .95] : [1, 1]
}

export function heldPoint(s: HumanSprite, index: number, unit: number): Position {
  const [sx, sy] = sizeOf(s)
  const [x, y] = s.pose === 'sleep' ? [index ? 5 : -1, -.65] :
    s.stage === 'infant' ? [index ? -4 : 4, -3.8] : hand(s, stance(s), index === 0)
  return { x: s.x + (s.left ? -x : x) * sx * unit, y: s.y + (y * sy + (s.pose === 'seated' ? 7 : 0)) * unit }
}

export function paintPerson(ctx: Ink, shape: HumanSprite): void {
  const { stage, variant } = shape
  const { skin, shade, highlight, hair } = complexions[variant]
  const [sx, sy] = sizeOf(shape)
  ctx.save()
  ctx.scale(sx, sy)
  if (shape.pose === 'sleep') {
    if (stage === 'infant') ctx.scale(.63, .73)
    sleep(ctx, shape)
    ctx.restore()
    return
  }
  if (shape.pose === 'seated' && stage !== 'infant') {
    ctx.beginPath()
    ctx.rect(-9, -24, 18, 24)
    ctx.clip()
    ctx.translate(0, 7 / sy)
  }
  shadow(ctx, stage === 'infant' ? 5 : 6)
  if (stage === 'infant') {
    // A seated infant has a rounded head, tucked legs and a small lock of hair.
    ink(ctx, 'M-2.6-8.5 Q-4.1-7.3-3.9-4.1 Q-5.1-2.4-3.9-.9 Q-2.5.4 0-.35 L2.1-.85 Q3.4-.2 4.7-.85 Q5-1.6 3.8-2.3 L2.1-2.7 Q2.5-4.7 1.6-6.5 L.4-8.8 Z', skin, outline)
    if (shape.hide) ink(ctx, 'M-3.4-8 Q-1.1-8.8 1.2-7.9 L2.3-5.2 1.5-4.5 .2-5.1-.6-4.3-2-5.1-4-4.7 Z', fur[shape.hide], outline)
    ink(ctx, 'M.8-6.8 Q2.1-7.7 2.7-5.8 L3.7-4.6 Q4.8-3.6 3.3-3.3 Q1.1-4.4.8-6.8 Z', skin, outline)
    ink(ctx, 'M-4.1-12.1 Q-3.9-15.6-.4-15.4 Q3.2-15.3 3.6-12.9 L3.5-11.6 4.1-10.9 3.5-10.5 Q3.3-8 .8-7.7 Q-1.7-7.6-3.3-9.6 Q-4.8-9.3-4.1-11.1 Z', skin, outline)
    ink(ctx, 'M-2.9-14.2 Q-2.4-15.5-.85-15 L-.35-15.9 Q-.1-14.9 1.3-15.2 Q.8-13.8-.65-14.1 Z', hair)
    dot(ctx, 2.15, -11.8, .36, .41, '#3c312b')
    ctx.restore()
    return
  }
  const p = stance(shape)
  const { hip, lean, kneel, stride, run, moving, lift } = p
  const shoulder = Math.sin(lean) * 6.1
  const breadth = shape.broad ? 1 : .86
  const arm = (near: boolean) => {
    const sign = near ? -1 : 1
    const a: Joint = [shoulder + sign * 1.94 * breadth, hip - Math.cos(lean) * 5.79]
    const b = hand(shape, p, near)
    const bent = shape.pose === 'eat' || shape.pose === 'drink' || shape.pose === 'work' || run
    const elbow: Joint = [(a[0] + b[0]) / 2 + (bent ? -1.02 : sign * .57),
      (a[1] + b[1]) / 2 + (bent ? 2 : .17)]
    limb(ctx, a, elbow, b, [1.01 * breadth, .74, .55], near ? skin : shade, shadowEdge, near ? highlight : undefined)
    dot(ctx, b[0], b[1], .64, .77, near ? skin : shade)
  }
  const leg = (near: boolean) => {
    const sign = near ? 1 : -1
    const step = sign * stride
    const x = moving ? step * (run ? 4.5 : 3.38) - .41 * sign : -2.05 * sign
    const foot: Joint = kneel ? [near ? -4.46 : 4.87, -.72] :
      [x, -.76 - Math.max(0, sign * lift) * (run ? 3.17 : 1.52)]
    const knee: Joint = kneel ? [near ? .07 : 4.53, near ? -1.31 : -5.05] :
      [(foot[0] - sign) * .5 + .32 + Math.max(0, sign * lift) * (run ? 2.71 : 1.35), (hip + foot[1]) * .5 - .14]
    const color = near ? skin : shade
    limb(ctx, [-sign * 1.01, hip + .42], knee, foot, [1.31, .87, .56], color, outline, near ? highlight : undefined)
    ctx.save()
    ctx.translate(...foot)
    if (sign * lift > .3) ctx.rotate(.48)
    ink(ctx, 'M-.55 -.36 L.47 -.56 Q.8 -.07 1.74 .02 Q2.21 .55 1.61 .7 L-.5 .66Z', color, outline, .35)
    ctx.restore()
  }

  arm(false)
  leg(false)
  leg(true)
  ctx.save()
  ctx.translate(0, hip)
  ctx.rotate(lean)
  ctx.scale(breadth, 1)
  ink(ctx, 'M-.99 -8.97 L1.12 -8.86 1.26 -7.01 Q3.86 -6.21 2.55 -4.24 Q1.81 -2.51 2.24 -.1 Q2.67 1.48 1.13 1.61 L-1.42 1.49 Q-2.95 1.16 -2.31 -.61 L-2.57 -3.72 Q-3.74 -6.24 -1.31 -6.88Z', skin, outline, .48)
  ink(ctx, 'M-1.32 -7 Q-.33 -5.91 1.74 -6.75 L-.25 -5.62 -1.08 -3.05 -.59 -.53 2.28 .59 Q1.5 2.53 -2.42 1.11 L-2.3 -2.7Z', shade)
  strokeInk(ctx, 'M-.41 -5.78 1.64 -6.02 M1.76 -4.32 1.41 -3.11', highlight, .39)
  if (shape.hide) mantle(ctx, shape.hide)
  ctx.restore()
  ctx.save()
  ctx.translate(Math.sin(lean) * 9.23 + .66, hip - Math.cos(lean) * 10.36)
  ctx.rotate(lean * .72)
  if (stage === 'child') ctx.scale(1.13, 1.08)
  face(ctx, shape)
  ctx.restore()
  arm(true)
  ctx.restore()
}
