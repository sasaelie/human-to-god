import type { Animal, Human, Position, Remains, Resource, World } from '../types/simulation'
import { BONES_DECAY_START, decayStage, FRESH_DECAY_LIMIT, hasAvailableHide, settledAnimalCount } from '../engine/remains'
import { drawSettlements } from './settlementIllustration'
import { maturityAge } from '../engine/animalSociety'
import { humanFigureHeight, humanSprite, humanSpriteKey, humanUnit, paintPerson } from './humanIllustration'
export { humanUnit } from './humanIllustration'
import { availableBones, skeletalRevision } from '../engine/materials'
import { plantGrowth, plantStage } from '../engine/systems/resourceSystem'
import { dot, ink, strokeInk } from './atlasInk'
import { paintLooseHide, paintRemainingBones, paintRemains } from './remainsIllustration'
import { pickHearth, type LandmarkHit } from './landmarkIllustration'
import type { MaterialObject } from '../types/materials'
import { materialBox, materialSprite, materialSpriteKey, materialUnit, paintBrinePool, paintMaterial } from './materialIllustration'
import type { MapBounds } from './camera'

type Ink = CanvasRenderingContext2D

function deer(ctx: Ink, juvenile: boolean): void {
  const outline = '#51483e'
  dot(ctx, -.2, 0, 8.8, 1.5, 'rgba(42,49,41,.30)')
  ink(ctx, 'M-6.8-9.1 Q-5.8-7.1-6.5-5.2 L-8-1.1-6.5-.8-4.2-5.4-3-8.6 Z M2.2-7.8 Q3.9-4.4 3-1.2 L4.5-1 5.7-5.8 4.9-9 Z', '#9e8b76', outline)
  ink(ctx, 'M-7.4-8.8 Q-5.5-6.3-5.1-4.8 L-4.6-.7-3-.4-3.1-5.7-4-9 Z M.4-8.4 Q.6-5.8.8-4.4 L.2-.6 1.7-.5 2.7-4.5 3.2-8.9 Z', '#dbc7a5', outline)
  ink(ctx, 'M-8.2-10.9 Q-8.8-12.9-10.5-13.1 Q-10.5-11.1-8.6-9.4 Q-8.5-7.3-6.1-7.3 L-5.1-8.8 Q-1.4-6.6 2.2-7.6 Q5.6-8.1 6.3-11.8 L6.9-14.6 8.4-14.1 10.3-14.6 Q11.1-15.4 9.8-15.9 L8.3-16.7 Q7.8-17.7 6.5-17.7 L4.5-19.2 Q3.8-18.6 4.9-16.8 L1.8-12 Q.8-11.1-1.6-11.4 Q-6.3-13.4-8.2-10.9 Z', '#ccb899', outline)
  ink(ctx, 'M6.7-16.2 Q5.7-14.6 5.1-12 Q4.6-9.8 2.3-8.4 Q5.4-8.6 6.2-12.3 L6.9-14.8 8.3-14.5 10-15 Q8.7-15.1 6.7-16.2 Z', '#eee2c7')
  if (!juvenile) {
    ink(ctx, 'M5.3-17.6 Q4-19.1 3-21.8 L3.8-21.6 5.2-19.8 5.1-22.7 5.8-22.8 6.1-19.3 6.8-18.3 7.9-20.6 7.9-22.5 8.5-22 8.6-20.2 9.7-21.4 10.1-20.9 8.3-18.6 7.6-17.1 Z', '#625447')
  }
  dot(ctx, -5.3, -10.8, .75, .4, '#e7d7b9')
  dot(ctx, -3.7, -10.4, .55, .35, '#e7d7b9')
  dot(ctx, -4.5, -9.6, .45, .3, '#e7d7b9')
  dot(ctx, 10, -15.3, .56, .35, '#51483e')
  dot(ctx, 7.4, -16.5, .45, .43, '#433c35')
}

function rabbit(ctx: Ink): void {
  const outline = '#585245'
  dot(ctx, .1, 0, 5.3, 1.2, 'rgba(42,49,41,.30)')
  ink(ctx, 'M.9-7.7 Q-.9-10.9-.4-14 Q-.1-15.4.8-14.4 Q2.1-12.7 2.4-8.5 Z', '#b3aaa0', outline)
  ink(ctx, 'M2.5-8 Q2.1-11.6 4.1-14.8 Q4.9-16 5.2-14.4 Q5.4-11.5 3.9-8.1 Z', '#d6d3d1', outline)
  ink(ctx, 'M3.6-9.8 Q3.8-12 4.7-13.5 Q4.6-11.5 4-10 Z', '#c19e96')
  dot(ctx, -4.5, -3.5, 1.8, 1.6, '#eee7d8')
  ink(ctx, 'M-4.9-3.1 Q-5-6.9-1.3-7.1 Q-.2-7.2.9-6.8 Q.6-9.1 2.8-9.4 Q4.9-9.7 5.5-7.5 L6.2-6.3 Q6.4-5.2 4.6-5 L3.4-4.5 Q3.1-3 3.3-1.8 L4.5-.9 Q4.9-.1 2.4-.2 L1.4-1 Q.2-.4-.7-.8 Q-2.7-.1-4.3-.5 Q-5.8-1.2-4.9-3.1 Z', '#d6d3d1', outline)
  ink(ctx, 'M-3.8-4.7 Q-1.4-6.4.3-4.4 Q1.1-2.6-.9-1.3 Q.7-2 2.4-1.3 L3.1-.9 Q1.3-.3-.8-.7 Q-3.6-.2-4.1-1.4 Q-1.1-1.9-1.6-3.6 Q-2.1-4.7-3.8-4.7 Z', '#afa69a')
  dot(ctx, 4.1, -7.7, .49, .55, '#423e39')
}

function wolf(ctx: Ink): void {
  const outline = '#28353d'
  dot(ctx, -.7, 0, 9.6, 1.6, 'rgba(42,49,41,.31)')
  ink(ctx, 'M-5.6-8.4 L-6.7-4.8-8.4-1.4-7-.9-4.9-3.7-3.2-7.4 Z M2.6-7.5 L4.9-3.7 5.6-.9 7.2-.8 6.5-4.4 5.8-7.8 Z', '#606b6a', outline)
  ink(ctx, 'M-6.9-8.5 Q-4.8-6.6-4.3-4.9 L-4.8-.7-3.2-.5-2.5-5.2-3.8-8.7 Z M1.7-8.2 L1.8-4.3.9-.8 2.6-.6 4.2-4.3 4.4-8 Z', '#8b9490', outline)
  ink(ctx, 'M-6.6-10.4 Q-8.6-10.2-10-8.6 Q-11.8-6.9-14-7.1 Q-12.8-4.9-9-6.1 Q-7.5-6.4-6.3-7.7 Q-3.5-6.9.4-7.4 L2.6-7.1 2.7-6.4 4-7.4 4.3-6.8 5.9-9.1 7.4-9.8 9.6-9.6 11.1-10.2 Q12.1-11.2 10.8-11.4 L8.6-12.1 7.2-13.5 6.9-16.1 Q5.2-15.3 4.8-13.8 L4.3-15.2 3.1-13 1.7-13.1 2-12.3 Q.5-12.1-.6-11.4 Q-3.7-12-6.6-10.4 Z', '#657475', outline)
  ink(ctx, 'M-12-6.6 Q-9.6-6.7-7.7-8.5 Q-6.8-9.1-5.4-9.7 Q-6.4-8.6-7.2-7.6 Q-9.6-5.9-12-6.6 Z M4.2-10.1 Q5.7-10.6 6.5-11.8 Q7.1-11.2 8.8-10.8 L10.5-10.5 9.6-9.9 7.3-10.1 6-9.4 5.1-8 4.8-8.8 3.5-7.8 Z', '#bbc0b3')
  ink(ctx, 'M-5.7-10.6 Q-2.7-12 .3-10.9 Q2.9-12.7 4.1-12.6 L2.8-11.4 3.2-11.4 Q1.3-10 0-9.7 L.6-10.4 Q-1.4-10-2.7-10.3 Z', '#85928d')
  ink(ctx, 'M5.5-13.8 6.5-15.2 6.5-13.6 Z', '#b87867')
  dot(ctx, 7.1, -12, .46, .34, '#251f21')
  dot(ctx, 11.1, -10.9, .69, .42, '#263239')
}

function ibex(ctx: Ink, juvenile: boolean) {
  const edge = '#5c4c40'
  dot(ctx, -.3, 0, 8, 1.2, 'rgba(42,49,41,.29)')
  ink(ctx, 'M-6 -9 L-7 -5 -7.6 -.6 -6.2 -.3 -4.7 -5 -3 -8 M1 -8 L2.4 -4 3.2 -.3 4.7 -.3 4.1 -5 5.2 -9Z', '#907b68', edge)
  ink(ctx, 'M-7 -8 L-4.1 -4.8 -4.6 -.5 -3.2 -.25 -2.4 -5.3 -3.2 -9 M2 -9 L1 -4.2 .1 -.8 1.8 -.5 3.2 -3.7 4.4 -9Z', '#b69f80', edge)
  ink(ctx, 'M-7.5 -11.2 L-9.7 -12.7 -9.1 -10 -7.8 -9.3 Q-7.3 -6.9 -4.8 -7.3 Q-.2 -6.7 2.8 -7.6 L4.7 -9 6.3 -11.2 7 -10.3 7.4 -11.4 9.2 -11.7 Q10.8 -12.8 9 -13.6 L7.8 -14.6 6.3 -14.7 3.9 -16.3 4.4 -14.3 1 -11.8 Q-1 -11.4 -3.2 -12 Q-6.7 -12.8 -7.5 -11.2Z', '#a78c72', edge)
  ink(ctx, 'M2.6 -9.4 Q4.8 -9.7 6.8 -13.8 L8.8 -12.5 7 -12.3 6.3 -10.5 4.7 -9 4.7 -11Z', '#d2bd97')
  if (!juvenile) {
    strokeInk(ctx, 'M6.5 -14.8 C6.4 -19 2 -21.9 -.8 -20.7 Q-2.7 -20 -2.2 -18.3', '#5d4d3e', 2.25)
    strokeInk(ctx, 'M5.9 -15.7 Q4.5 -20.6 .1 -20.4', '#d5ba89', .75)
  }
  dot(ctx, 7.7, -13.8, .38, .36, edge)
}

function beaver(ctx: Ink) {
  const edge = '#554a37'
  dot(ctx, -.4, 0, 8, 1.2, 'rgba(42,49,41,.29)')
  ink(ctx, 'M-4.7 -3 Q-8 -3 -11.4 -.8 Q-14.4 1 -12.8 2 Q-10.9 3 -6.5 .8 L-3.6 -1.3Z', '#77644c', edge)
  strokeInk(ctx, 'M-11.3 1.2 L-8.5 -.2 M-9.8 .2 L-9.1 1', '#a4906d', .55)
  ink(ctx, 'M-6.8 -3.4 Q-6.7 -8.7 -2.6 -10.1 Q.7 -11 3.2 -8.7 L4.3 -8.4 Q4.7 -9.9 5.7 -9.5 Q6.5 -9.3 6.2 -7.8 Q8.1 -7.2 8.9 -5.5 L9.5 -4.2 Q9.2 -3.1 7.3 -3 L5.3 -2.9 Q4.7 -1.5 3.4 -1.2 L4.8 -.6 5 -.1 2.4 -.1 .8 -.8 Q-1.6 -.2 -3.7 -.9 L-5 -.3 -6.7 -.3 -6.1 -1.4Z', '#946d49', edge)
  ink(ctx, 'M-5.3 -6.2 Q-3.8 -10.3 -.5 -9 Q1 -8.8 1.8 -7.9 Q-2 -8.5 -5.3 -6.2Z M6 -5.2 Q7.9 -5.2 9 -4.3 L7.5 -3.6 5.8 -4Z', '#bd9662')
  dot(ctx, 6.6, -6.5, .47, .44, '#332e28')
}

function fox(ctx: Ink) {
  const edge = '#5e493a'
  dot(ctx, -.5, 0, 8.2, 1.25, 'rgba(42,49,41,.29)')
  ink(ctx, 'M-5 -7.4 L-6 -3.8 -7.4 -.7 -6 -.4 -4.1 -3.4 -2.7 -7 M2 -7 L3.7 -3 4.1 -.4 5.5 -.4 5.4 -3.8 4.5 -7Z', '#715548', edge)
  ink(ctx, 'M-6.7 -8.3 Q-9.3 -9.4 -13 -6 Q-14.6 -4.4 -15.4 -2.5 Q-11.5 -3.5 -9.6 -3.3 Q-6.2 -3.7 -4.9 -6.4Z', '#c67b4e', edge)
  ink(ctx, 'M-12 -6.5 Q-14.2 -5 -15 -3 Q-12.6 -3.7 -11.7 -3.8 L-10.6 -5 -12 -4.8Z', '#f1ded0')
  ink(ctx, 'M-6.3 -8.7 Q-3.4 -10 0 -8.8 L3 -10.2 4.1 -14 5.9 -12.4 7.2 -14 7.8 -11.5 10.6 -9.7 12.7 -9 Q12.5 -8.3 10.8 -8 L8 -7.5 6 -5.9 3.6 -6 .3 -5.6 -3.7 -6.1 -4.2 -3.9 -3.7 -.6 -5.1 -.5 -5.9 -4.2Z', '#c47a50', edge)
  ink(ctx, 'M3.3 -8.9 Q5.6 -8.4 6.7 -10.2 Q8.8 -8.9 11.6 -8.7 L8 -7.8 6 -6.3 4.4 -6.4Z', '#e9d8bd')
  dot(ctx, 8.05, -10.2, .4, .34, '#352f2b')
  dot(ctx, 12.2, -8.95, .53, .32, '#352f2b')
}

export function paintAnimalSwatch(ctx: Ink, species: Animal['species'], juvenile = false): void {
  switch (species) {
    case 'rabbit': return rabbit(ctx)
    case 'deer': return deer(ctx, juvenile)
    case 'ibex': return ibex(ctx, juvenile)
    case 'beaver': return beaver(ctx)
    case 'wolf': return wolf(ctx)
    case 'fox': return fox(ctx)
  }
}

function drawAnimal(ctx: Ink, individual: Animal): void {
  if (individual.motion && Math.cos(individual.motion.heading) < 0) ctx.scale(-1, 1)
  paintAnimalSwatch(ctx, individual.species, growthOfAnimal(individual) < 1)
}

const berries = [[-3.9, -3.7], [-.6, -5.1], [2.7, -3.5], [.1, -2.1]] as const

function seed(ctx: Ink): void {
  // A germinating berry seed sits in a small earth furrow. Its fruit is still unknown.
  dot(ctx, 0, 0.1, 4.7, 1.1, 'rgba(61,57,38,.22)')
  ink(ctx, 'M-5 -.3 Q-3.4 -1.6 -1.3 -1.4 Q1.6 -2.1 4.9 -.4 Q2.9 .5 .4 .4 Q-2.2 .9 -5 -.3 Z', '#977c58', '#594f3c', .66)
  ink(ctx, 'M-2.8 -1.3 Q-3.4 -3.4 -.8 -4.3 Q1.4 -4.7 2.8 -4.8 Q2.6 -2.5 .8 -1.4 Q-.9 -.4 -2.8 -1.3 Z', '#c19c60', '#645238', .70)
  strokeInk(ctx, 'M-1.6 -1.9 Q-.6 -3.1 1 -3.6', '#e7ca8e', .62)
}

function sapling(ctx: Ink): void {
  dot(ctx, 0, .2, 4.5, .95, 'rgba(41,51,40,.22)')
  strokeInk(ctx, 'M-.7 .4 Q.1 -3.5 .2 -6.3', '#5a6342', .99)
  ink(ctx, 'M-.1 -4.2 Q-4.1 -3.7 -5.3 -7.5 Q-2.1 -8.1 -.4 -6.1 Z', '#8ba06e', '#455d47', .76)
  ink(ctx, 'M.1 -4.9 Q.7 -8.6 5.7 -8.5 Q4.6 -5.3 .1 -4.9 Z', '#a8b97c', '#455d47', .76)
  strokeInk(ctx, 'M1.3 -6.2 L3.8 -7.4', '#d2d49a', .63)
}

function shrub(ctx: Ink, ripe: boolean, amber: boolean): void {
  dot(ctx, 0, .2, 5.7, 1, 'rgba(41,51,40,.24)')
  ink(ctx, 'M-.3.1 Q-.3-2.1-1-3.3 Q-4.5-1.7-6.3-4.1 Q-6.9-5-7.3-5.3 Q-4.1-6.7-2-5.5 Q-4-7-3.4-8.3 Q-.9-8.1.2-5.5 Q1.1-8.4 3.8-8.4 Q4.2-6.9 2.8-5.4 Q5.2-6.3 7-5.4 Q6.4-3 4.2-2.4 Q2.4-1.9 1.1-2.3 L.7.1 Z', '#4c6342', '#354c3a', .65)
  ink(ctx, 'M-6-4.8 Q-4.2-5.7-2.1-4.5 L-.8-3.5 Q-3.4-4.5-6-4.8 Z M.7-4.5 Q1.5-6.6 3-7.3 Q2.2-5.6.7-4.5 Z M2.6-3.5 Q4.4-4.9 6-4.9 Q4.5-3.9 2.6-3.5 Z', '#96a475')
  if (!ripe) return
  const edge = amber ? '#95621e' : '#633d78'
  const fill = amber ? '#f59e0b' : '#a855f7'
  const light = amber ? '#ffe1a0' : '#dab7f7'
  for (const [x, y] of berries) {
    dot(ctx, x, y, 1.95, 1.82, edge)
    dot(ctx, x-.03, y-.15, 1.55, 1.45, fill)
    dot(ctx, x-.52, y-.64, .48, .36, light)
  }
}

/** A direct revelation is part of the person, so its steady halo follows the sprite. */
export function drawRevelationHalo(ctx: Pick<Ink, 'beginPath' | 'ellipse' | 'lineWidth' | 'stroke' | 'strokeStyle'>,
  human: Human, unit: number, scale: number, seated = false): void {
  if (human.health <= 0 || (human.illuminatedAtAge === undefined && human.belief?.source !== 'revelation' && !human.language?.taughtByPlayer)) return
  ctx.beginPath()
  const height = humanFigureHeight(human, seated)
  ctx.ellipse(human.x, human.y - (height / 2 - .7) * unit, 12 * unit, (height / 2 + 5) * unit, 0, 0, Math.PI * 2)
  ctx.strokeStyle = '#79531f'
  ctx.lineWidth = 3.2 / scale
  ctx.stroke()
  ctx.strokeStyle = '#fbbf49'
  ctx.lineWidth = 1.7 / scale
  ctx.stroke()
}

function growthOfAnimal(animal: Animal): number {
  const age = animal.age
  return age === undefined ? 1 : Math.max(0, Math.min(1, age / maturityAge(animal.species)))
}

const animalUnit = (scale: number, growth = 1) => Math.max(.15, .63 / scale) * (.58 + .42 * growth)
const saplingUnit = (unit: number, growth: number) => unit * (.73 + .27 * growth)
const plantUnit = (scale: number) => Math.max(.105, .54 / scale)
const remainsUnit = (scale: number) => Math.max(.15, .74 / scale)

export interface MapHit {
  landmark?: LandmarkHit
  apparitionId?: string
  humanId?: string
  entityId?: string
  animalId?: string
  plantId?: string
  remainsId?: string
  objectId?: string
  poolId?: string
  /** Ground contact of the tree whose illustrated crown or trunk was touched. */
  treePoint?: Position & { id: string }
  treeId?: string
}

type Marked = (feet: Position, unit: number, draw: (ctx: Ink) => void) => boolean

function illustrationMarks(point: Position, requireInk: boolean): Marked {
  let probe: Ink | null | undefined
  // Only for overlapping objects, on input. Reuse the artwork to distinguish an actual foreground mark from the touch margin.
  return (feet, unit, draw) => {
    if (!requireInk || typeof document === 'undefined') return true
    if (probe === undefined) {
      const sample = document.createElement('canvas')
      sample.width = sample.height = 1
      probe = sample.getContext('2d', { willReadFrequently: true })
    }
    if (!probe) return true
    probe.resetTransform()
    probe.clearRect(0, 0, 1, 1)
    probe.save()
    probe.setTransform(3, 0, 0, 3, .5 - 3 * (point.x - feet.x) / unit, .5 - 3 * (point.y - feet.y) / unit)
    draw(probe)
    probe.restore()
    return probe.getImageData(0, 0, 1, 1).data[3] > 90
  }
}

function groundMaterialAt(world: World, point: Position, scale: number, marked: Marked, exceptId?: string): MaterialObject | undefined {
  const margin = 2 / scale
  const objects = world.objects ?? []
  const objectUnit = materialUnit(scale)
  for (let i = objects.length - 1; i >= 0; i--) {
    const object = objects[i], pointOnGround = object.location
    if (pointOnGround.kind !== 'ground' || object.id === exceptId) continue
    if (Math.abs(point.x - pointOnGround.x) <= 10 * objectUnit + margin &&
        point.y >= pointOnGround.y - (object.parts.some(part => part.lit) ? 17 : object.implement ? 12 : 10) * objectUnit - margin && point.y <= pointOnGround.y + 4 * objectUnit + margin &&
        marked(pointOnGround, objectUnit, ctx => paintMaterial(ctx, materialSprite(object, pointOnGround)))) {
      return object
    }
  }
}

export function pickGroundMaterial(world: World, point: Position, scale: number, marked: Marked = () => true): string | undefined {
  return groundMaterialAt(world, point, scale, marked)?.id
}

/** A flame or an object's raised silhouette can be drawn several tiles above its physical position at overview scale. */
export function groundDropPoint(world: World, point: Position, scale: number, sourceId: string): Position {
  const fire = pickHearth(world, point, scale)
  if (fire?.kind === 'hearth') return { x: fire.cell % world.width + .5, y: Math.floor(fire.cell / world.width) + .5 }
  const object = groundMaterialAt(world, point, scale, illustrationMarks(point, true), sourceId)
  const target = object?.location
  return target?.kind === 'ground' ? { x: target.x, y: target.y } : point
}

export function pickBody(world: World, point: Position, scale: number, accept: (body: Remains) => boolean = () => true,
  marked: (feet: Position, unit: number, draw: (ctx: Ink) => void) => boolean = () => true): string | undefined {
  const margin = 2 / scale
  const unit = remainsUnit(scale)
  const bodies = world.remains ?? []
  for (let i = bodies.length - 1; i >= 0; i--) {
    const body = bodies[i]
    if (!accept(body) || (body.bonesTaken && !availableBones(body))) continue
    const halfWidth = body.species === 'rabbit' && !hasAvailableHide(body) ? 9 : 14
    if (Math.abs(body.x - point.x) <= halfWidth * unit + margin &&
        point.y >= body.y - 9 * unit - margin && point.y <= body.y + 6 * unit + margin && marked(body, unit, ctx => {
          if (body.bonesTaken) paintRemainingBones(ctx, availableBones(body))
          else paintRemains(ctx, body.species, decayStage(body.decay))
          if (hasAvailableHide(body)) paintLooseHide(ctx)
        })) {
      return body.sourceId
    }
  }
}

/** Walk the painted silhouettes front to back. Their world positions are at their feet. */
export function pickIllustration(world: World, point: Position, scale: number, requireInk = false): MapHit {
  const margin = 2 / scale
  const marked = illustrationMarks(point, requireInk)
  function covers(feet: Position, halfWidth: number, height: number): boolean {
    return Math.abs(point.x - feet.x) <= halfWidth + margin &&
      point.y >= feet.y - height - margin && point.y <= feet.y + margin
  }
  for (let i = world.humans.length - 1; i >= 0; i--) {
    const human = world.humans[i]
    const unit = humanUnit(human, scale)
    const seated = world.canoes?.some(boat => boat.pilotId === human.id) ?? false
    if (human.health > 0 && covers(human, 7 * unit, humanFigureHeight(human, seated) * unit) &&
      (Math.hypot(point.x - human.x, point.y - human.y) <= unit || marked(human, unit, ctx => paintPerson(ctx, humanSprite(human, seated))))) {
      return { humanId: human.id, entityId: human.id }
    }
  }
  for (let i = world.animals.length - 1; i >= 0; i--) {
    const animal = world.animals[i]
    const growth = growthOfAnimal(animal)
    const unit = animalUnit(scale, growth)
    const width = { rabbit: 6.5, deer: 11, ibex: 10, beaver: 14, wolf: 14, fox: 16 }[animal.species]
    const height = animal.species === 'deer' || animal.species === 'ibex' ? (growth < 1 ? 19.5 : 23) : animal.species === 'beaver' ? 10.5 : 16
    if (covers(animal, width * unit, height * unit) && marked(animal, unit, ctx => drawAnimal(ctx, animal))) {
      return { entityId: animal.id, animalId: animal.id }
    }
  }
  for (let i = world.resources.length - 1; i >= 0; i--) {
    const plant = world.resources[i]
    const stage = plantStage(plant, world.elapsedSeconds)
    const unit = stage === 'sapling' ? saplingUnit(plantUnit(scale), plantGrowth(plant, world.elapsedSeconds)) : plantUnit(scale)
    const width = stage === 'seed' ? 5.2 : 7.5
    const height = stage === 'seed' ? 5.0 : 8.8
    if (covers(plant, width * unit, height * unit) && marked(plant, unit, ctx => {
      if (stage === 'seed') seed(ctx)
      else if (stage === 'sapling') sapling(ctx)
      else shrub(ctx, stage === 'ripe', plant.kind === 'berry_safe')
    })) return { entityId: plant.id, plantId: plant.id }
  }
  const objectId = pickGroundMaterial(world, point, scale, marked)
  if (objectId) return { objectId }
  const objectUnit = materialUnit(scale)
  const remainsId = pickBody(world, point, scale, undefined, marked)
  if (remainsId) return { remainsId }
  for (const pool of world.brinePools ?? []) {
    const dx = (point.x - pool.x) / (11 * objectUnit + margin)
    const dy = (point.y - pool.y) / (5 * objectUnit + margin)
    if (dx * dx + dy * dy <= 1 && marked(pool, objectUnit, ctx => paintBrinePool(ctx, pool))) return { poolId: pool.id }
  }
  return {}
}

// Bounds include the full painted silhouette, stroke and cast shadow in drawing units.
interface SpriteBox { left: number; top: number; width: number; height: number }
const personBox: SpriteBox = { left: -8, top: -25, width: 16, height: 28 }
const animalBox: SpriteBox = { left: -16, top: -25, width: 32, height: 29 }
const plantBox: SpriteBox = { left: -9, top: -10, width: 18, height: 13 }
const remainsBox: SpriteBox = { left: -15, top: -10, width: 30, height: 16 }
const paintBerries = (ctx: Ink, plant: Resource) => shrub(ctx, true, plant.kind === 'berry_safe')
const paintLeaves = (ctx: Ink) => shrub(ctx, false, false)
const remainsPaint = {
  fresh: (ctx: Ink, body: Remains) => paintRemains(ctx, body.species, 'fresh'),
  decaying: (ctx: Ink, body: Remains) => paintRemains(ctx, body.species, 'decaying'),
  bones: (ctx: Ink, body: Remains) => paintRemains(ctx, body.species, 'bones'),
}

/** Share an illustration between actors with the same appearance, independent of position and DNA. */
export class EntityIllustrations {
  private readonly sprites = new Map<string, HTMLCanvasElement>()
  private density = 0
  private bonesLayer?: { image: HTMLCanvasElement; source: Remains[]; painted: number; viewKey: string }

  private stamp<T extends Position>(
    ctx: Ink, entity: T, unit: number, box: SpriteBox, key: string, paint: (ink: Ink, entity: T) => void,
  ): void {
    let image = this.sprites.get(key)
    if (!image && this.density <= 16) {
      const sprite = document.createElement('canvas')
      sprite.width = box.width * this.density
      sprite.height = box.height * this.density
      const ink = sprite.getContext('2d')
      if (ink) {
        ink.lineCap = 'round'
        ink.lineJoin = 'round'
        ink.setTransform(this.density, 0, 0, this.density, -box.left * this.density, -box.top * this.density)
        paint(ink, entity)
        this.sprites.set(key, sprite)
        image = sprite
      }
    }
    if (image) {
      ctx.drawImage(image, entity.x + unit * box.left, entity.y + unit * box.top, box.width * unit, box.height * unit)
    } else {
      // Very large output scales are rare; keep their full vector detail without a large allocation.
      ctx.save()
      ctx.translate(entity.x, entity.y)
      ctx.scale(unit, unit)
      paint(ctx, entity)
      ctx.restore()
    }
  }

  private drawPlant(ctx: Ink, plant: Resource, unit: number, time: number): void {
    const stage = plantStage(plant, time)
    if (stage === 'seed') {
      this.stamp(ctx, plant, unit, plantBox, 'berry-seed', seed)
      return
    }
    if (stage === 'sapling') {
      const growth = plantGrowth(plant, time)
      const size = saplingUnit(unit, growth)
      const shrubWeight = Math.max(0, Math.min(1, (growth - .38) / .32))
      const alpha = ctx.globalAlpha
      if (shrubWeight < 1) {
        ctx.globalAlpha = alpha * (1 - shrubWeight)
        this.stamp(ctx, plant, size, plantBox, 'berry-sapling', sapling)
      }
      if (shrubWeight > 0) {
        ctx.globalAlpha = alpha * shrubWeight
        this.stamp(ctx, plant, size, plantBox, 'empty-shrub', paintLeaves)
      }
      ctx.globalAlpha = alpha
      return
    }
    if (stage === 'ripe') this.stamp(ctx, plant, unit, plantBox, plant.kind, paintBerries)
    else this.stamp(ctx, plant, unit, plantBox, 'empty-shrub', paintLeaves)
  }

  private drawRemains(ctx: Ink, body: Remains, unit: number): void {
    const { decay, species } = body
    if (body.bonesTaken) {
      const count = availableBones(body)
      if (count) this.stamp(ctx, body, unit, remainsBox, `picked-bones-${count}`, (ink, item) => paintRemainingBones(ink, availableBones(item)))
      return
    }
    const halfWidth = 0.045
    if (species !== 'human' && decay >= BONES_DECAY_START + halfWidth) {
      this.stamp(ctx, body, unit, remainsBox, `remains-${species}-bones`, remainsPaint.bones)
      return
    }
    const originalAlpha = ctx.globalAlpha
    const opacity = originalAlpha * Math.max(0, Math.min(1, (1 - decay) / 0.1))
    const draw = (stage: ReturnType<typeof decayStage>, alpha: number) => {
      ctx.globalAlpha = opacity * alpha
      this.stamp(ctx, body, unit, remainsBox, `remains-${species}-${stage}`, remainsPaint[stage])
    }
    // Blend adjacent originals near the simulation's actual stage boundaries.
    const boundary = decay < (FRESH_DECAY_LIMIT + BONES_DECAY_START) / 2 ? FRESH_DECAY_LIMIT : BONES_DECAY_START
    if (Math.abs(decay - boundary) < halfWidth) {
      const progress = (decay - boundary + halfWidth) / (2 * halfWidth)
      draw(decayStage(boundary - halfWidth), 1 - progress)
      draw(decayStage(boundary), progress)
    } else {
      draw(decayStage(decay), 1)
    }
    ctx.globalAlpha = originalAlpha
    if (hasAvailableHide(body)) this.stamp(ctx, body, unit, remainsBox, 'available-hide', paintLooseHide)
  }

  /** A long-lived world can have thousands of skeletons. Cache the settled group
   * only beyond that ordinary sprite workload. Cap its backing store at 8 MiB. */
  private drawSettled(ctx: Ink, bodies: Remains[], count: number, unit: number, revision: number,
    visible: (body: Remains) => boolean): number {
    if (count < 512) return 0
    const { width, height } = ctx.canvas
    const m = ctx.getTransform()
    const viewKey = [width, height, m.a, m.d, m.e, m.f, unit, revision].join('/')
    let cache = this.bonesLayer
    if (!cache) {
      cache = this.bonesLayer = { image: document.createElement('canvas'), source: bodies, painted: 0, viewKey: '' }
    }
    const ink = cache.image.getContext('2d')
    if (!ink) return 0
    if (cache.source !== bodies || cache.viewKey !== viewKey || count < cache.painted) {
      const ratio = Math.min(1, Math.sqrt(2 * 1024 * 1024 / (width * height)))
      const w = Math.max(1, Math.floor(width * ratio)), h = Math.max(1, Math.floor(height * ratio))
      if (cache.image.width !== w) cache.image.width = w
      if (cache.image.height !== h) cache.image.height = h
      ink.resetTransform()
      ink.clearRect(0, 0, w, h)
      const sx = cache.image.width / width, sy = cache.image.height / height
      ink.setTransform(sx * m.a, 0, 0, sy * m.d, sx * m.e, sy * m.f)
      cache.source = bodies
      cache.painted = 0
      cache.viewKey = viewKey
    }
    for (let i = cache.painted; i < count; i++) {
      if (visible(bodies[i])) this.drawRemains(ink, bodies[i], unit)
    }
    cache.painted = count
    ctx.save()
    ctx.resetTransform()
    ctx.drawImage(cache.image, 0, 0, width, height)
    ctx.restore()
    return count
  }

  draw(ctx: Ink, world: World, scale: number, bounds: MapBounds): void {
    const animalSize = animalUnit(scale)
    const plantSize = plantUnit(scale)
    const remainsSize = remainsUnit(scale)
    const humanSize = Math.max(.14, .68 / scale)
    const largestUnit = Math.max(animalSize, plantSize, humanSize, world.remains?.length ? remainsSize : 0)
    const withinFrame = (point: Position, pad: number) => point.x + pad >= bounds.left && point.x - pad <= bounds.right &&
      point.y + pad >= bounds.top && point.y - pad <= bounds.bottom
    const transform = ctx.getTransform()
    const physicalSize = largestUnit * Math.max(transform.a, transform.d)
    const density = Math.max(2, 2 ** Math.ceil(Math.log2(physicalSize)))
    if (density !== this.density) {
      this.sprites.clear()
      this.density = density
    }
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    const objectSize = materialUnit(scale)
    for (const pool of world.brinePools ?? []) {
      if (!withinFrame(pool, 18 * objectSize)) continue
      this.stamp(ctx, pool, objectSize, materialBox, pool.waterKg > 0 ? 'pool-wet' : 'pool-dry', paintBrinePool)
    }
    if (world.remains?.length) {
      const left = -transform.e / transform.a - 15 * remainsSize
      const right = (ctx.canvas.width - transform.e) / transform.a + 15 * remainsSize
      const top = -transform.f / transform.d - 6 * remainsSize
      const bottom = (ctx.canvas.height - transform.f) / transform.d + 10 * remainsSize
      const visible = (body: Remains) => body.x >= left && body.x <= right && body.y >= top && body.y <= bottom
      const settled = this.drawSettled(ctx, world.remains, settledAnimalCount(world.remains), remainsSize, skeletalRevision(world), visible)
      for (let i = settled; i < world.remains.length; i++) {
        const body = world.remains[i]
        if (visible(body)) this.drawRemains(ctx, body, remainsSize)
      }
    }
    const pad = 13 * objectSize
    const left = -transform.e / transform.a - pad, right = (ctx.canvas.width - transform.e) / transform.a + pad
    const top = -transform.f / transform.d - pad, bottom = (ctx.canvas.height - transform.f) / transform.d + pad
    const inHand = new Map<string, MaterialObject[]>()
    for (const object of world.objects ?? []) {
      const location = object.location
      if (!object.parts.length) continue
      if (location.kind === 'carried') {
        if (!location.worn) {
          const held = inHand.get(location.humanId)
          if (held) held.push(object)
          else inHand.set(location.humanId, [object])
        }
        continue
      }
      if (location.x < left || location.x > right ||
          location.y < top || location.y > bottom) continue
      const shape = materialSprite(object, location)
      this.stamp(ctx, shape, objectSize, materialBox, materialSpriteKey(shape), paintMaterial)
    }
    for (const plant of world.resources) {
      if (withinFrame(plant, 11 * plantSize)) this.drawPlant(ctx, plant, plantSize, world.elapsedSeconds)
    }
    drawSettlements(ctx, world, scale)
    for (const individual of world.animals) {
      if (!withinFrame(individual, 26 * animalSize)) continue
      const facesLeft = individual.motion && Math.cos(individual.motion.heading) < 0
      const growth = growthOfAnimal(individual)
      const juvenileHorns = (individual.species === 'deer' || individual.species === 'ibex') && growth < 1
      const key = individual.species + (facesLeft ? '-left' : '') + (juvenileHorns ? '-young' : '')
      this.stamp(ctx, individual, animalUnit(scale, growth), animalBox, key, drawAnimal)
    }
    const pilots = new Set((world.canoes ?? []).map(boat => boat.pilotId))
    // Include a standing figure, its halo stroke and anything carried at its sides.
    const humanPadding = 30 * humanSize + 2 / scale
    for (const human of world.humans) {
      if (human.health <= 0 || !withinFrame(human, humanPadding)) continue
      const seated = pilots.has(human.id)
      const figure = humanSprite(human, seated)
      const unit = humanUnit(human, scale)
      drawRevelationHalo(ctx, human, unit, scale, seated)
      this.stamp(ctx, figure, unit, personBox, humanSpriteKey(figure), paintPerson)
      const held = inHand.get(human.id)
      if (held) for (const [index, item] of held.entries()) {
        const point = { x: human.x + (index ? -5.4 : 5.4) * unit, y: human.y - (figure.stage === 'infant' ? 3.8 : seated ? 1.8 : 7.2) * unit }
        const shape = materialSprite(item, point)
        this.stamp(ctx, shape, unit * .55, materialBox, materialSpriteKey(shape), paintMaterial)
      }
    }
    ctx.restore()
  }
}
