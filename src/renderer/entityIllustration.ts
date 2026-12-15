import type { Animal, Human, Position, Remains, Resource, World } from '../types/simulation'
import { BONES_DECAY_START, decayStage, FRESH_DECAY_LIMIT, hasAvailableHide, settledAnimalCount } from '../engine/remains'
import { drawSettlements } from './settlementIllustration'
import { maturityAge } from '../engine/animalSociety'
import { ActorMotion } from './actorMotion'
import { paintAnimal, type AnimalSprite } from './animalIllustration'
export { paintAnimalSwatch } from './animalIllustration'
import { heldPoint, humanFigureHeight, humanSprite, humanSpriteKey, humanUnit, paintPerson } from './humanIllustration'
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

function animalSprite(a: Animal, growth: number, motion?: ActorMotion): AnimalSprite {
  const frame = motion?.animal(a) ?? { left: Math.cos(a.motion?.heading ?? 0) < 0, pose: 'stand' as const, frame: 0 }
  return { ...frame, x: a.x, y: a.y, species: a.species, juvenile: growth < 1 }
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
  ctx.ellipse(human.x, human.y - (height / 2 - .7) * unit, (height === 9 ? 14 : 12) * unit, (height / 2 + 5) * unit, 0, 0, Math.PI * 2)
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
export function pickIllustration(world: World, point: Position, scale: number, requireInk = false, motion?: ActorMotion): MapHit {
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
    if (human.health <= 0 || !covers(human, 12 * unit, humanFigureHeight(human, seated) * unit)) continue
    const pose = motion?.human(human, seated)
    const width = human.activity === 'sleeping' ? 11 : pose?.pose === 'drink' || pose?.pose === 'reach' ? 11 : 7
    if (covers(human, width * unit, humanFigureHeight(human, seated) * unit) &&
      (Math.hypot(point.x - human.x, point.y - human.y) <= unit || marked(human, unit, ctx => {
        const hands = world.objects?.filter(o => o.location.kind === 'carried' && !o.location.worn && o.location.humanId === human.id).length
        if (pose?.left) ctx.scale(-1, 1)
        paintPerson(ctx, humanSprite(human, seated, pose, hands))
      }))) {
      return { humanId: human.id, entityId: human.id }
    }
  }
  for (let i = world.animals.length - 1; i >= 0; i--) {
    const animal = world.animals[i]
    const growth = growthOfAnimal(animal)
    const unit = animalUnit(scale, growth)
    if (!covers(animal, 17 * unit, 25 * unit)) continue
    const figure = animalSprite(animal, growth, motion)
    const width = { rabbit: 8, deer: 13, ibex: 13, beaver: 15, wolf: 16, fox: 16 }[animal.species]
    const height = animal.species === 'deer' || animal.species === 'ibex' ? (growth < 1 ? 20 : 24) : animal.species === 'beaver' ? 11 : 17
    if (covers(animal, width * unit, height * unit) && marked(animal, unit, ctx => {
      if (figure.left) ctx.scale(-1, 1)
      paintAnimal(ctx, figure)
    })) {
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
const personBox: SpriteBox = { left: -12, top: -26, width: 24, height: 29 }
const animalBox: SpriteBox = { left: -18, top: -26, width: 36, height: 30 }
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
  readonly motion = new ActorMotion()
  private pixelCount = 0
  private readonly sprites = new Map<string, HTMLCanvasElement>()
  private density = 0
  private bonesLayer?: { image: HTMLCanvasElement; source: Remains[]; painted: number; viewKey: string }

  private stamp<T extends Position>(
    ctx: Ink, entity: T, unit: number, box: SpriteBox, key: string, paint: (ink: Ink, entity: T) => void, mirror = false,
  ): void {
    let image = this.sprites.get(key)
    if (mirror) {
      ctx.save()
      ctx.translate(entity.x * 2, 0)
      ctx.scale(-1, 1)
    }
    const animated = box === animalBox || box === personBox
    if (!image && this.density <= (animated ? 8 : 16)) {
      const sprite = document.createElement('canvas')
      sprite.width = box.width * this.density
      sprite.height = box.height * this.density
      const ink = sprite.getContext('2d')
      if (ink) {
        ink.lineCap = 'round'
        ink.lineJoin = 'round'
        ink.setTransform(this.density, 0, 0, this.density, -box.left * this.density, -box.top * this.density)
        paint(ink, entity)
        // Keep all sprite variants within 12 MiB of RGBA. Large close-ups use the paths directly.
        const pixels = sprite.width * sprite.height
        while (this.pixelCount + pixels > 3 * 1024 * 1024) {
          const first = this.sprites.entries().next()
          if (first.done) break
          const [name, old] = first.value
          this.pixelCount -= old.width * old.height
          this.sprites.delete(name)
        }
        this.pixelCount += pixels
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
    if (mirror) ctx.restore()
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

  draw(ctx: Ink, world: World, scale: number, bounds: MapBounds, reducedMotion = false, speed = 1): void {
    this.motion.advance(world.elapsedSeconds, speed, reducedMotion, scale)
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
      this.pixelCount = 0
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
      const growth = growthOfAnimal(individual)
      const figure = animalSprite(individual, growth, this.motion)
      const key = [figure.species, +figure.juvenile, figure.pose, figure.frame].join('/')
      this.stamp(ctx, figure, animalUnit(scale, growth), animalBox, key, paintAnimal, figure.left)
    }
    const pilots = new Set((world.canoes ?? []).map(boat => boat.pilotId))
    // Include a standing figure, its halo stroke and anything carried at its sides.
    const humanPadding = 30 * humanSize + 2 / scale
    for (const human of world.humans) {
      if (human.health <= 0 || !withinFrame(human, humanPadding)) continue
      const seated = pilots.has(human.id)
      const held = inHand.get(human.id)
      const figure = humanSprite(human, seated, this.motion.human(human, seated), held?.length)
      const unit = humanUnit(human, scale)
      drawRevelationHalo(ctx, human, unit, scale, seated)
      this.stamp(ctx, figure, unit, personBox, humanSpriteKey(figure), paintPerson, figure.left)
      if (held) for (const [index, item] of held.entries()) {
        const point = heldPoint(figure, index, unit)
        const shape = materialSprite(item, point)
        this.stamp(ctx, shape, unit * .55, materialBox, materialSpriteKey(shape), paintMaterial)
      }
    }
    ctx.restore()
  }
}
