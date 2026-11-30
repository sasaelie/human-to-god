import type { Animal, Human, Position, Remains, Resource, World } from '../types/simulation'
import { BONES_DECAY_START, decayStage, FRESH_DECAY_LIMIT } from '../engine/remains'
import { dot, ink } from './atlasInk'
import { paintRemains } from './remainsIllustration'

type Ink = CanvasRenderingContext2D

const people = [
  { skin: '#d79b6c', hair: '#49372c', hide: '#ead5a1' },
  { skin: '#b87b52', hair: '#342e28', hide: '#f3dfb0' },
  { skin: '#d5a275', hair: '#594639', hide: '#e8c487' },
] as const

function person(ctx: Ink, human: Human): void {
  const variant = human.id.charCodeAt(human.id.length - 1) % people.length
  const { skin, hair, hide } = people[variant]
  const outline = '#514336'
  dot(ctx, 0, 0, 5.3, 1.35, 'rgba(42,49,41,.32)')
  // Bent legs and bare feet support an asymmetric, weight-bearing stance.
  ink(ctx, 'M-3.8-6.4 Q-3.7-3.5-3.5-1.7 L-4.8-.8 Q-5.2.1-3.3.1 L-1.9-.3-1-5.7 Z', skin, outline)
  ink(ctx, 'M.3-5.8 Q.8-3 1.5-1 L1.6-.2 Q3.1.6 4.5.1 Q4.9-.6 3.1-1.2 L2.8-5.9 Z', skin, outline)
  // The rear arm sits behind the shoulder. The exposed arm swings forward.
  ink(ctx, 'M-3.6-14 Q-5.3-13.9-5.8-10.8 L-6.7-8.4 Q-6.9-7-5.7-7.2 L-4-9.2-2.8-12.7 Z', skin, outline)
  ink(ctx, 'M1.8-14 Q3.8-14.1 4.4-11.7 L4.9-9.5 6-8.5 Q6.6-7 5.2-7.2 L3.4-8.6 1.8-11.2 Z', skin, outline)
  // A hide wraps across one shoulder; the broken hem, cord, and folds stay legible when enlarged.
  ink(ctx, 'M-3.7-14.5 Q-2.6-15.5-1.7-15.2 L-.2-13.9 2.3-14.3 Q3.7-12.9 2.7-10.6 L4.1-5.7 2.2-5 1.4-5.6-.9-4.5-1.4-5.4-4.7-5.5 Q-4.1-8-3.4-10.4 Z', hide, outline)
  ink(ctx, 'M-3.3-14.5 Q-1.5-14.5-.7-13.4 L1.7-13.6 Q.6-12.6-1.2-12.3 Z', '#fef3c7')
  ink(ctx, 'M-3.4-10.4 Q-.3-9.4 2.8-10.6 L3-9.6 Q.1-8.8-3.7-9.5 Z', '#805f43')
  ink(ctx, 'M1.3-9.6 Q1.3-7.9 2-6.5 L.7-7.1 Z', '#bb965e')
  ink(ctx, 'M-2.4-15.3 L-2-17 1-17.3 1.6-14.1 Q.1-12.9-2.4-15.3 Z', skin, outline, .6)
  if (variant === 2) {
    ink(ctx, 'M-2.5-21 Q-6-21.7-6-18.7 Q-5.7-17.1-6.2-15.8 Q-6.7-14-5.6-12.8 Q-6-14.5-4.7-15.6 Q-3.2-17-3.2-18.2 Z', hair, outline, .58)
  }
  ink(ctx, 'M-3.9-19.5 Q-3.3-22.3-.3-21.8 Q2.9-21.6 3.1-19.1 L3.2-18.4 3.9-17.6 3-17.3 Q2.6-15.3 1.2-15.2 Q-1.5-15.3-2.8-17.7 Q-4.5-17.2-4.1-18.8 Z', skin, outline)
  ink(ctx, 'M-4.1-18 Q-5.3-20.6-3.8-22 Q-3.2-23.3-1.5-22.9 Q1.3-24 3-21.7 Q3.7-20.6 3.2-19.7 Q1.6-19.3.7-20 Q.3-19-1.6-18.6 L-2.4-17-3.1-17.6-3.5-16.6 Z', hair, outline, .65)
  ink(ctx, 'M-3.8-20.5 Q-2.6-22.9-.8-22.1 Q-2.7-21.9-3.8-20.5 Z', '#786049')
  if (variant === 1 && human.age >= 18) {
    ink(ctx, 'M-2.9-18.6 Q-2.2-18.2-1.8-17.8 Q-.3-16.7.7-16.8 Q1.8-17.1 2.7-16.8 Q2.5-15 1.8-14.6 L1-14.8.4-14.2 Q-1.7-15-2.8-17.2 Z', hair)
  }
  dot(ctx, 1.9, -18.7, .38, .42, '#3c312b')
}

function deer(ctx: Ink): void {
  const outline = '#51483e'
  dot(ctx, -.2, 0, 8.8, 1.5, 'rgba(42,49,41,.30)')
  ink(ctx, 'M-6.8-9.1 Q-5.8-7.1-6.5-5.2 L-8-1.1-6.5-.8-4.2-5.4-3-8.6 Z M2.2-7.8 Q3.9-4.4 3-1.2 L4.5-1 5.7-5.8 4.9-9 Z', '#9e8b76', outline)
  ink(ctx, 'M-7.4-8.8 Q-5.5-6.3-5.1-4.8 L-4.6-.7-3-.4-3.1-5.7-4-9 Z M.4-8.4 Q.6-5.8.8-4.4 L.2-.6 1.7-.5 2.7-4.5 3.2-8.9 Z', '#dbc7a5', outline)
  ink(ctx, 'M-8.2-10.9 Q-8.8-12.9-10.5-13.1 Q-10.5-11.1-8.6-9.4 Q-8.5-7.3-6.1-7.3 L-5.1-8.8 Q-1.4-6.6 2.2-7.6 Q5.6-8.1 6.3-11.8 L6.9-14.6 8.4-14.1 10.3-14.6 Q11.1-15.4 9.8-15.9 L8.3-16.7 Q7.8-17.7 6.5-17.7 L4.5-19.2 Q3.8-18.6 4.9-16.8 L1.8-12 Q.8-11.1-1.6-11.4 Q-6.3-13.4-8.2-10.9 Z', '#ccb899', outline)
  ink(ctx, 'M6.7-16.2 Q5.7-14.6 5.1-12 Q4.6-9.8 2.3-8.4 Q5.4-8.6 6.2-12.3 L6.9-14.8 8.3-14.5 10-15 Q8.7-15.1 6.7-16.2 Z', '#eee2c7')
  ink(ctx, 'M5.3-17.6 Q4-19.1 3-21.8 L3.8-21.6 5.2-19.8 5.1-22.7 5.8-22.8 6.1-19.3 6.8-18.3 7.9-20.6 7.9-22.5 8.5-22 8.6-20.2 9.7-21.4 10.1-20.9 8.3-18.6 7.6-17.1 Z', '#625447')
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

function animal(ctx: Ink, individual: Animal): void {
  if (individual.motion && Math.cos(individual.motion.heading) < 0) ctx.scale(-1, 1)
  if (individual.species === 'rabbit') rabbit(ctx)
  else if (individual.species === 'deer') deer(ctx)
  else wolf(ctx)
}

const berries = [[-3.9, -3.7], [-.6, -5.1], [2.7, -3.5], [.1, -2.1]] as const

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

/** A drawing unit in world coordinates. Small on-screen illustrations retain a legible size. */
export function humanUnit(human: Human, scale: number): number {
  return Math.max(.14, .68 / scale) * (.78 + .22 * Math.min(1, human.age / 18))
}

const animalUnit = (scale: number) => Math.max(.15, .63 / scale)
const plantUnit = (scale: number) => Math.max(.105, .54 / scale)

export interface MapHit {
  humanId?: string
  entityId?: string
  /** Ground contact of the tree whose illustrated crown or trunk was touched. */
  treePoint?: Position
}

/** Walk the painted silhouettes front to back. Their world positions are at their feet. */
export function pickIllustration(world: World, point: Position, scale: number): MapHit {
  const margin = 2 / scale
  function covers(feet: Position, halfWidth: number, height: number): boolean {
    return Math.abs(point.x - feet.x) <= halfWidth + margin &&
      point.y >= feet.y - height - margin && point.y <= feet.y + margin
  }
  for (let i = world.humans.length - 1; i >= 0; i--) {
    const human = world.humans[i]
    const unit = humanUnit(human, scale)
    if (human.health > 0 && covers(human, 6.8 * unit, 23.5 * unit)) {
      return { humanId: human.id, entityId: human.id }
    }
  }
  for (let i = world.animals.length - 1; i >= 0; i--) {
    const animal = world.animals[i]
    const unit = animalUnit(scale)
    const width = animal.species === 'rabbit' ? 6.5 : animal.species === 'wolf' ? 14 : 11
    const height = animal.species === 'deer' ? 23 : 16
    if (covers(animal, width * unit, height * unit)) return { entityId: animal.id }
  }
  for (let i = world.resources.length - 1; i >= 0; i--) {
    const plant = world.resources[i]
    const unit = plantUnit(scale)
    if (covers(plant, 7.5 * unit, 8.5 * unit)) return { entityId: plant.id }
  }
  return {}
}

// Bounds include the full painted silhouette, stroke and cast shadow in drawing units.
interface SpriteBox { left: number; top: number; width: number; height: number }
const personBox: SpriteBox = { left: -8, top: -25, width: 16, height: 28 }
const animalBox: SpriteBox = { left: -16, top: -25, width: 32, height: 29 }
const plantBox: SpriteBox = { left: -9, top: -10, width: 18, height: 13 }
const remainsBox: SpriteBox = { left: -15, top: -10, width: 30, height: 16 }
const paintPlant = (ctx: Ink, plant: Resource) =>
  shrub(ctx, plant.regrowthRemaining <= 0, plant.kind === 'berry_safe')
const remainsPaint = {
  fresh: (ctx: Ink, body: Remains) => paintRemains(ctx, body.species, 'fresh'),
  decaying: (ctx: Ink, body: Remains) => paintRemains(ctx, body.species, 'decaying'),
  bones: (ctx: Ink, body: Remains) => paintRemains(ctx, body.species, 'bones'),
}

/** Share an illustration between actors with the same appearance, independent of position and DNA. */
export class EntityIllustrations {
  private readonly sprites = new Map<string, HTMLCanvasElement>()
  private density = 0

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

  private drawRemains(ctx: Ink, body: Remains, unit: number): void {
    const { decay, species } = body
    const originalAlpha = ctx.globalAlpha
    const opacity = originalAlpha * Math.max(0, Math.min(1, (1 - decay) / 0.1))
    const draw = (stage: ReturnType<typeof decayStage>, alpha: number) => {
      ctx.globalAlpha = opacity * alpha
      this.stamp(ctx, body, unit, remainsBox, `remains-${species}-${stage}`, remainsPaint[stage])
    }
    // Blend adjacent originals near the simulation's actual stage boundaries.
    const boundary = decay < (FRESH_DECAY_LIMIT + BONES_DECAY_START) / 2 ? FRESH_DECAY_LIMIT : BONES_DECAY_START
    const halfWidth = 0.045
    if (Math.abs(decay - boundary) < halfWidth) {
      const progress = (decay - boundary + halfWidth) / (2 * halfWidth)
      draw(decayStage(boundary - halfWidth), 1 - progress)
      draw(decayStage(boundary), progress)
    } else {
      draw(decayStage(decay), 1)
    }
    ctx.globalAlpha = originalAlpha
  }

  draw(ctx: Ink, world: World, scale: number): void {
    const animalSize = animalUnit(scale)
    const plantSize = plantUnit(scale)
    const remainsSize = Math.max(.15, .74 / scale)
    const largestUnit = Math.max(animalSize, plantSize, .14, .68 / scale, world.remains?.length ? remainsSize : 0)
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
    if (world.remains?.length) {
      const left = -transform.e / transform.a - 15 * remainsSize
      const right = (ctx.canvas.width - transform.e) / transform.a + 15 * remainsSize
      const top = -transform.f / transform.d - 6 * remainsSize
      const bottom = (ctx.canvas.height - transform.f) / transform.d + 10 * remainsSize
      for (const body of world.remains) {
        if (body.x >= left && body.x <= right && body.y >= top && body.y <= bottom) this.drawRemains(ctx, body, remainsSize)
      }
    }
    for (const plant of world.resources) {
      const key = plant.regrowthRemaining > 0 ? 'empty-shrub' : plant.kind
      this.stamp(ctx, plant, plantSize, plantBox, key, paintPlant)
    }
    for (const individual of world.animals) {
      const facesLeft = individual.motion && Math.cos(individual.motion.heading) < 0
      const key = facesLeft ? individual.species + '-left' : individual.species
      this.stamp(ctx, individual, animalSize, animalBox, key, animal)
    }
    for (const human of world.humans) {
      if (human.health <= 0) continue
      const variant = human.id.charCodeAt(human.id.length - 1) % people.length
      const key = 'person-' + variant + (variant === 1 && human.age >= 18 ? '-beard' : '')
      this.stamp(ctx, human, humanUnit(human, scale), personBox, key, person)
    }
    ctx.restore()
  }
}
