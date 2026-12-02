import type { Animal, Position, Remains, World } from '../types/simulation'
import { crossesLand, islandAt, logAnimal, predatorHunger, predatorSeeksFood, PREDATOR_FEEDING } from './animalSociety'
import type { WeatherConditions } from './climate'
import { WILDLIFE } from './constants'
import { canHarvestMeat } from './cooking'
import { cellAt, isFlooded } from './disasterTerrain'
import { FRESH_DECAY_LIMIT, settledAnimalCount } from './remains'
import { windDirectionAt } from './wind'

export interface WolfScent extends Position { at: number; strength: number }
export const MAX_WOLF_SCENTS = 64
const markInterval = 2
const odorThreshold = 0.13
const vigilanceSeconds = 1.5
const reappraiseSeconds = 9
const noticeableRise = 0.15

/** A packet describes air at the nose. The slope is a local direction, not a remembered source position. */
interface LocalOdor { strength: number; dx: number; dy: number }
export interface ScentField {
  wind: Position
  windKph: number
  marks: readonly WolfScent[]
  carrion: readonly Remains[]
}

export function validWolfScents(value: unknown, elapsed: number, inside: (point: Record<string, unknown>) => boolean): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value) || value.length > MAX_WOLF_SCENTS) return false
  for (const item of value as unknown[]) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false
    const mark = item as Record<string, unknown>
    if (!inside(mark) || typeof mark.at !== 'number' ||
        !Number.isFinite(mark.at) || mark.at < 0 || mark.at > elapsed || typeof mark.strength !== 'number' ||
        !Number.isFinite(mark.strength) || mark.strength <= 0 || mark.strength > 1) return false
  }
  return true
}

/** Prepare once per wildlife step. Completed skeletons form a cached prefix in the remains array. */
export function advanceScents(world: World, weather: WeatherConditions, seconds: number,
  wind = windDirectionAt(world.seed, world.elapsedSeconds)): ScentField {
  const marks = world.wolfScents ?? []
  const loss = seconds / (weather.weather === 'rain' ? 8 : weather.weather === 'snow' ? 17 : 35)
  let live = 0
  for (const mark of marks) {
    mark.strength -= loss
    if (mark.strength > 0 && !isFlooded(world, cellAt(world, mark))) marks[live++] = mark
  }
  marks.length = live
  const time = world.elapsedSeconds
  if (time === 0 || Math.floor((time + seconds) / markInterval) !== Math.floor(time / markInterval)) {
    for (const wolf of world.animals) {
      if (wolf.species !== 'wolf') continue
      const cell = cellAt(world, wolf)
      if (!world.tiles[cell]?.island || world.tiles[cell].freshwater || isFlooded(world, cell)) continue
      const recent = marks.find(mark => (mark.x - wolf.x) ** 2 + (mark.y - wolf.y) ** 2 < 1)
      if (recent) {
        recent.x = wolf.x
        recent.y = wolf.y
        recent.at = time
        recent.strength = 1
      } else {
        if (marks.length >= MAX_WOLF_SCENTS) {
          let oldest = 0
          for (let i = 1; i < marks.length; i++) if (marks[i].at < marks[oldest].at) oldest = i
          marks.splice(oldest, 1)
        }
        marks.push({ x: wolf.x, y: wolf.y, at: time, strength: 1 })
      }
    }
  }
  if (marks.length) world.wolfScents = marks
  else delete world.wolfScents
  const carrion: Remains[] = []
  const bodies = world.remains
  if (bodies && world.animals.some(animal => animal.species === 'fox' && predatorSeeksFood(animal))) {
    for (let i = settledAnimalCount(bodies); i < bodies.length; i++) {
      const body = bodies[i]
      if (body.species !== 'human' && body.decay < FRESH_DECAY_LIMIT && !isFlooded(world, cellAt(world, body))) carrion.push(body)
    }
  }
  return { marks, carrion, wind, windKph: Math.max(0, Math.min(36, weather.windKph ?? 0)) }
}

/** A short isotropic near field becomes an elongated downwind plume, continuously as the wind rises.
 * Return the local gradient of the strongest source. No telepathy or tracking a moving target by id. */
function sample(odor: LocalOdor, nose: Position, source: Position, amplitude: number, field: ScentField): void {
  if (amplitude <= odor.strength) return
  const dx = nose.x - source.x, dy = nose.y - source.y
  if (Math.abs(dx) > 18 || Math.abs(dy) > 18) return
  const { x, y } = field.wind
  const along = dx * x + dy * y, cross = -dx * y + dy * x
  const length = along < 0 ? 2.5 : 2.5 + 0.42 * field.windKph
  const width = 2.5 + field.windKph * 0.026
  const u = along / (length * length), v = cross / (width * width)
  const remaining = 1 - along * u - cross * v
  if (remaining <= 0) return
  const strength = amplitude * remaining * remaining
  if (strength <= odor.strength) return
  odor.strength = strength
  odor.dx = -(u * x - v * y)
  odor.dy = -(u * y + v * x)
}

export function wolfOdorAt(field: ScentField, nose: Position): LocalOdor {
  const odor = { strength: 0, dx: 0, dy: 0 }
  for (const mark of field.marks) sample(odor, nose, mark, mark.strength, field)
  return odor
}

function note(animal: Animal, observation: string): void {
  if (animal.logs?.at(-1) !== observation) logAnimal(animal, observation)
}

export interface ScentResponse { heading?: number; step: number }

/** Called only after immediate threats and priority actions have been resolved. */
export function scentResponse(world: World, animal: Animal, field: ScentField): ScentResponse | undefined {
  const risk = wolfOdorAt(field, animal)
  const retreat = risk.dx || risk.dy ? Math.atan2(-risk.dy, -risk.dx) : Math.atan2(field.wind.y, field.wind.x)
  if (animal.species === 'deer') {
    if (risk.strength <= odorThreshold) {
      delete animal.scentWatch
      return
    }
    const watch = animal.scentWatch
    // A passing scent interrupts a meal briefly. A stronger whiff renews vigilance;
    // a lingering trace with no visible predator leaves intervals for feeding.
    if (!watch || risk.strength > watch.strength + noticeableRise || world.elapsedSeconds - watch.at >= reappraiseSeconds) {
      animal.scentWatch = { at: world.elapsedSeconds, strength: risk.strength }
    } else if (world.elapsedSeconds - watch.at >= vigilanceSeconds) return
    note(animal, 'A interrompu son broutage en sentant une odeur de loup.')
    return { heading: retreat, step: 1 }
  }
  if (animal.species !== 'fox' || !predatorSeeksFood(animal)) return
  const food = { strength: 0, dx: 0, dy: 0 }
  let accessible: Remains | undefined
  let nearest = WILDLIFE.contactRange ** 2
  for (const body of field.carrion) {
    // Depleted fresh remains still have a faint odour; there is no second edible portion.
    const flesh = (body.meatTaken ? 0.08 : 1) * (1 - 0.35 * body.decay / FRESH_DECAY_LIMIT)
    sample(food, animal, body, flesh, field)
    const d = (body.x - animal.x) ** 2 + (body.y - animal.y) ** 2
    if (d > nearest || !canHarvestMeat(body)) continue
    const island = islandAt(world, animal)
    if (island && crossesLand(world, animal, body, island)) {
      nearest = d
      accessible = body
    }
  }
  if (food.strength <= odorThreshold) return
  if (risk.strength > 0.3) {
    note(animal, 'A interrompu sa recherche de charogne en sentant le loup.')
    return { heading: retreat, step: 1 }
  }
  if (accessible) {
    const cell = cellAt(world, accessible)
    if (world.fires?.some(fire => fire.cell === cell && fire.intensity > 0)) return
    accessible.meatTaken = true
    animal.hunger = Math.max(0, predatorHunger(animal) - PREDATOR_FEEDING.mealRelief.rabbit)
    animal.breedingReserve = Math.min(1, (animal.breedingReserve ?? 1) + 0.35)
    note(animal, 'A mangé une portion de viande sur la dépouille.')
    return { step: 0 }
  }
  note(animal, 'Remonte une odeur de viande fraîche.')
  return { heading: Math.atan2(food.dy, food.dx), step: 1 }
}
