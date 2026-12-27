import type { Animal, Position, World } from '../types/simulation'
import { crossesLand, feedAnimal, islandAt, logAnimal, predatorSeeksGame, PREDATOR_FEEDING } from './animalSociety'
import type { WeatherConditions } from './climate'
import { CONTACT_LIMIT } from './constants'
import { canHarvestMeat, foodStage, meatServingKg, takeMeatServing, type MeatSource } from './cooking'
import { isExposedGround } from './hydrology'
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
  carrion: readonly MeatSource[]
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
  wind = windDirectionAt(world.seed, world.elapsedSeconds, world.calendar)): ScentField {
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
  const carrion: MeatSource[] = []
  if (world.animals.some(animal => animal.kind === 'predator' && predatorSeeksGame(animal))) {
    const bodies = world.remains ?? []
    for (let i = settledAnimalCount(bodies); i < bodies.length; i++) {
      const body = bodies[i]
      if (body.species !== 'human' && body.decay < FRESH_DECAY_LIMIT && isExposedGround(world, cellAt(world, body))) carrion.push(body)
    }
    for (const piece of world.objects ?? []) {
      if (piece.location.kind === 'ground' && foodStage(piece) && isExposedGround(world, cellAt(world, piece.location))) carrion.push(piece)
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

function retreatHeading(risk: LocalOdor, wind: Position): number {
  return risk.dx || risk.dy ? Math.atan2(-risk.dy, -risk.dx) : Math.atan2(wind.y, wind.x)
}

/** Called only after immediate threats and priority actions have been resolved. */
export function scentResponse(world: World, animal: Animal, field: ScentField, inReachOnly = false): ScentResponse | undefined {
  if (animal.species === 'deer') {
    const risk = wolfOdorAt(field, animal)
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
    return { heading: retreatHeading(risk, field.wind), step: 1 }
  }
  if (animal.kind !== 'predator' || !predatorSeeksGame(animal)) return
  const food = { strength: 0, dx: 0, dy: 0 }
  let accessible: MeatSource | undefined
  let nearest = CONTACT_LIMIT.wildlife ** 2
  const island = islandAt(world, animal)
  for (const source of field.carrion) {
    const piece = 'parts' in source
    const point = piece ? source.location : source
    if ('kind' in point && point.kind === 'carried') continue
    const dx = point.x - animal.x, dy = point.y - animal.y
    const d = dx * dx + dy * dy
    if (inReachOnly ? d > nearest : Math.abs(dx) > 18 || Math.abs(dy) > 18) continue
    // A previous scavenger may already have taken a loose portion during this tick.
    if (piece && (!world.objects?.includes(source) || !foodStage(source))) continue
    const decay = piece ? source.parts[0].decay ?? 0 : source.decay
    const flesh = piece ? Math.min(1, source.parts[0].mass / meatServingKg) : source.meatTaken ? 0.08 : 1
    sample(food, animal, point, flesh * (1 - 0.35 * decay / FRESH_DECAY_LIMIT), field)
    if (d > nearest || (!piece && !canHarvestMeat(source)) || !island || !crossesLand(world, animal, point, island)) continue
    const cell = cellAt(world, point)
    if (world.fires?.some(fire => fire.cell === cell && fire.intensity > 0)) continue
    nearest = d
    accessible = source
  }
  if (food.strength <= odorThreshold || (inReachOnly && !accessible)) return
  if (animal.species === 'fox') {
    const risk = wolfOdorAt(field, animal)
    if (risk.strength > 0.3) {
      if (inReachOnly) return
      note(animal, 'A interrompu sa recherche de charogne en sentant le loup.')
      return { heading: retreatHeading(risk, field.wind), step: 1 }
    }
  }
  if (accessible) {
    const servings = takeMeatServing(world, accessible) / meatServingKg
    if (!servings) return
    feedAnimal(animal, servings * PREDATOR_FEEDING.mealRelief.rabbit)
    note(animal, 'parts' in accessible ? 'A mangé une portion de viande au sol.' : 'A mangé une portion de viande sur la dépouille.')
    return { step: 0 }
  }
  note(animal, 'Remonte une odeur de viande fraîche.')
  return { heading: Math.atan2(food.dy, food.dx), step: 1 }
}
