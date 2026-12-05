import { functionalImplement, useImplement, workingImplement } from './implementUse'
import { canSeeAcrossRelief } from './sight'
import type { MaterialObject } from '../types/materials'
import type { Human, Knowledge, Position, Remains, World } from '../types/simulation'
import type { AgentDecision } from './brain/AgentBrain'
import { canEnterCave } from './caves'
import { PHYSIOLOGY } from './constants'
import { cellAt, isFlooded } from './disasterTerrain'
import { isExposedGround } from './hydrology'
import { canEnterHut } from './hutStructure'
import { logHuman, recordIslandEvent } from './islandJournal'
import { availableCarryMass, depositMaterial, materialProperties, materialReach, type MaterialVicinity } from './materials'
import { FRESH_DECAY_LIMIT, settledAnimalCount } from './remains'
import { traversableFraction } from './terrainMovement'

export type MealStage = 'raw' | 'cooked'
export type MealAction =
  | { type: 'cutMeat' | 'eatMeat'; targetId: string }
  | { type: 'placeByFire'; targetId: string; cell: number }

export interface MealPerception {
  bodyId?: string
  portions: { id: string; stage: MealStage; held: boolean; atFire: boolean }[]
  visiblePortions?: (Position & { id: string; stage: MealStage })[]
  fire?: Position & { cell: number; inReach: boolean }
  raw?: Knowledge
  cooked?: Knowledge
  sawCooking: boolean
}

/** Physical effort required for one cut, with the implement actually held. */
export function meatCutEnergy(hasScraper: boolean): number { return hasScraper ? 0.2 : 0.5 }

export const cookingExposure = 5
const handRangeSquared = materialReach ** 2
export const meatServingKg = materialProperties.meat.mass
const nourishment = { raw: { hunger: 32, energy: 4 }, cooked: { hunger: 54, energy: 9 } } as const
const distanceSquared = (a: Position, b: Position) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

export function foodStage(object: MaterialObject): MealStage | undefined {
  const part = object.parts[0]
  if (object.parts.length !== 1 || part.kind !== 'meat' || (part.decay ?? 0) >= FRESH_DECAY_LIMIT) return
  return (part.cooked ?? 0) >= 1 ? 'cooked' : 'raw'
}

function reachable(world: World, human: Human, point: Position): boolean {
  return distanceSquared(human, point) <= handRangeSquared && traversableFraction(world, human, point) === 1
}

export function visibleGroundMeal(world: World, human: Human, object: MaterialObject, sight: number) {
  const at = object.location
  const stage = foodStage(object)
  if (!stage || at.kind !== 'ground' || distanceSquared(human, at) > sight ** 2 ||
      !isExposedGround(world, cellAt(world, at)) || !canSeeAcrossRelief(world, human, at) ||
      traversableFraction(world, human, at) !== 1) return
  const dx = at.x - human.x, dy = at.y - human.y
  const range = Math.hypot(dx, dy)
  if (range <= materialReach) return
  const factor = (range - materialReach + 0.01) / range
  const contact = { x: human.x + dx * factor, y: human.y + dy * factor }
  if (!canEnterCave(world, human, contact) || !canEnterHut(world, human, contact)) return
  return { id: object.id, stage, x: at.x, y: at.y, contact }
}

export function canHarvestMeat(body: Remains): boolean {
  return body.species !== 'human' && !body.meatTaken && body.decay < FRESH_DECAY_LIMIT
}

export type MeatSource = Remains | MaterialObject

/** Both eaters debit the same physical supply. Stale decisions cannot consume it twice. */
export function takeMeatServing(world: World, source: MeatSource): number {
  if ('decay' in source) {
    if (!world.remains?.includes(source) || !canHarvestMeat(source) || !isExposedGround(world, cellAt(world, source))) return 0
    source.meatTaken = true
    return meatServingKg
  }
  const objects = world.objects
  if (!objects || !foodStage(source) ||
      (source.location.kind === 'ground' && !isExposedGround(world, cellAt(world, source.location)))) return 0
  const index = objects.indexOf(source)
  if (index < 0) return 0
  const part = source.parts[0]
  const mass = Math.min(part.mass, meatServingKg)
  if (part.mass <= meatServingKg) objects.splice(index, 1)
  else part.mass -= mass
  return mass
}

function nearbyBody(world: World, human: Human, targetId?: string): Remains | undefined {
  const bodies = world.remains
  if (!bodies) return
  let nearest: Remains | undefined
  let range = handRangeSquared
  for (let i = settledAnimalCount(bodies); i < bodies.length; i++) {
    const body = bodies[i]
    if (!canHarvestMeat(body) || !isExposedGround(world, cellAt(world, body)) ||
        (targetId !== undefined && body.sourceId !== targetId)) continue
    const d = distanceSquared(human, body)
    if (d <= range && traversableFraction(world, human, body) === 1) {
      nearest = body
      range = d
    }
  }
  return nearest
}

function firePosition(world: World, cell: number): Position {
  return { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
}

function heatsFood(world: World, fire: NonNullable<World['fires']>[number]): boolean {
  const tile = world.tiles[fire.cell]
  return fire.intensity > 0 && fire.fuel > 0 && !!tile && !tile.freshwater &&
    tile.biome !== 'deep_water' && tile.biome !== 'shallow_water' && !isFlooded(world, fire.cell)
}

export function visibleCookingFire(world: World, human: Human, sight: number, target?: number): MealPerception['fire'] {
  let nearest: MealPerception['fire']
  let range = sight ** 2
  for (const fire of world.fires ?? []) {
    if ((target !== undefined && target !== fire.cell) || !heatsFood(world, fire)) continue
    const pos = firePosition(world, fire.cell)
    const d = distanceSquared(human, pos)
    if (d > range || !canSeeAcrossRelief(world, human, pos) || traversableFraction(world, human, pos) !== 1) continue
    nearest = { ...pos, cell: fire.cell, inReach: d <= handRangeSquared }
    range = d
  }
  return nearest
}

export function perceiveMeals(world: World, human: Human, vicinity: MaterialVicinity, sight: number): MealPerception | undefined {
  const cutCost = meatCutEnergy(vicinity.equipped.some(piece => piece.implement?.kind === 'scraper' && functionalImplement(piece)))
  const bodyId = availableCarryMass(world, human, vicinity.held, vicinity.equipped) >= meatServingKg && human.energy >= cutCost
    ? nearbyBody(world, human)?.sourceId : undefined
  const portions: MealPerception['portions'] = []
  for (const object of vicinity.held) {
    const stage = foodStage(object)
    if (stage) portions.push({ id: object.id, stage, held: true, atFire: false })
  }
  for (const { object } of vicinity.ground) {
    const stage = foodStage(object), pos = object.location
    if (!stage || pos.kind !== 'ground' || !reachable(world, human, pos)) continue
    const cell = cellAt(world, pos)
    if (!isExposedGround(world, cell)) continue
    const atFire = world.fires?.some(fire => fire.cell === cell && heatsFood(world, fire)) ?? false
    portions.push({ id: object.id, stage, held: false, atFire })
  }
  const memory = human.mealKnowledge
  const visiblePortions: NonNullable<MealPerception['visiblePortions']> = []
  if (human.illuminatedAtAge === undefined && human.hunger >= PHYSIOLOGY.criticalNeed) {
    for (const object of vicinity.looseMeat) {
      const seen = visibleGroundMeal(world, human, object, sight)
      if (seen) visiblePortions.push({ id: seen.id, stage: seen.stage, x: seen.x, y: seen.y })
    }
  }
  if (!bodyId && !portions.length && !visiblePortions.length) return
  return { bodyId, portions, ...(visiblePortions.length && { visiblePortions }),
    fire: portions.some(p => p.held && p.stage === 'raw') ? visibleCookingFire(world, human, sight) : undefined,
    raw: memory?.raw && { ...memory.raw }, cooked: memory?.cooked && { ...memory.cooked },
    sawCooking: human.sawMeatCook === true }
}

/** Harvest once from the same world stock, whether a human or the player moves the meat. */
export function placeMeatFromRemains(world: World, body: Remains, point: Position): MaterialObject | undefined {
  const piece = depositMaterial(world, 'meat', point, meatServingKg, body.sourceId, () => takeMeatServing(world, body) > 0)
  if (piece) piece.parts[0].decay = body.decay
  return piece
}

function cutMeat(world: World, human: Human, id: string): void {
  const scraper = workingImplement(world, human, 'scraper')
  const cost = meatCutEnergy(!!scraper)
  if (human.energy < cost || availableCarryMass(world, human) < meatServingKg) return
  const body = nearbyBody(world, human, id)
  if (!body) return
  const meal = placeMeatFromRemains(world, body, body)
  if (!meal) return
  meal.location = { kind: 'carried', humanId: human.id }
  human.energy -= cost
  if (scraper) useImplement(world, human, 'scraper')
  human.activity = 'acting'
  logHuman(human, scraper ? 'A prélevé un morceau de viande fraîche avec son racloir.' : 'A prélevé un morceau de viande fraîche sur la dépouille.', world)
}

export interface MealResult {
  stage: MealStage
  deltaHunger: number
  deltaEnergy: number
}

/** Recheck the real piece and its location: a decision can lose a race to another eater. */
export function resolveMeal(world: World, human: Human, action: MealAction): MealResult | undefined {
  if (human.health <= 0 || !world.humans.includes(human)) return
  if (action.type === 'cutMeat') {
    cutMeat(world, human, action.targetId)
    return
  }
  const objects = world.objects
  const index = objects?.findIndex(piece => piece.id === action.targetId) ?? -1
  if (!objects || index < 0) return
  const meal = objects[index], stage = foodStage(meal)
  if (!stage) return
  const loc = meal.location
  if (loc.kind === 'carried' ? loc.humanId !== human.id : !reachable(world, human, loc)) return
  if (action.type === 'placeByFire') {
    if (loc.kind !== 'carried' || stage !== 'raw') return
    const at = visibleCookingFire(world, human, materialReach, action.cell)
    if (!at) return
    meal.location = { kind: 'ground', x: at.x, y: at.y }
    human.activity = 'acting'
    logHuman(human, 'A posé la viande près des flammes.', world)
    return
  }
  const mass = takeMeatServing(world, meal)
  if (!mass) return
  const hunger = human.hunger, energy = human.energy
  const servings = mass / meatServingKg
  human.hunger = Math.max(0, hunger - servings * nourishment[stage].hunger)
  human.energy = Math.min(100, energy + servings * nourishment[stage].energy)
  human.activity = 'acting'
  const deltaHunger = human.hunger - hunger
  const relief = Math.round(-deltaHunger)
  const effect = relief > 0 ? ` Sa faim a diminué de ${relief} points.` : ''
  logHuman(human, `A mangé de la viande ${stage === 'cooked' ? 'cuite' : 'crue'}.${effect}`, world)
  return { stage, deltaHunger, deltaEnergy: human.energy - energy }
}

/** Heat transforms existing ground pieces in simulated time; interrupted progress stays on the meat. */
export function updateCooking(world: World, seconds: number): void {
  if (!world.fires?.length || !world.objects?.length || !(seconds > 0) || !Number.isFinite(seconds)) return
  const heat = new Map(world.fires.filter(fire => heatsFood(world, fire)).map(fire => [fire.cell, fire.intensity]))
  for (const piece of world.objects) {
    const place = piece.location
    if (place.kind !== 'ground' || foodStage(piece) !== 'raw') continue
    const intensity = heat.get(cellAt(world, place))
    if (!intensity) continue
    const part = piece.parts[0]
    part.cooked = Math.min(1, (part.cooked ?? 0) + seconds * intensity / cookingExposure)
    if (part.cooked < 1) continue
    recordIslandEvent(world, 'nature', 'Une portion de viande a cuit au feu.')
    for (const human of world.humans) {
      if (human.health <= 0 || human.activity === 'sleeping' || human.sawMeatCook || distanceSquared(human, place) > 2.5 ** 2 ||
          !canSeeAcrossRelief(world, human, place)) continue
      human.sawMeatCook = true
      logHuman(human, 'A vu la viande changer de couleur et cuire au feu.', world)
    }
  }
}

interface MealOption { decision: AgentDecision; score: number; trialWeight: number }

/** A new food can be tried. Taste and the sight of cooking are separate evidence. */
export function mealOptions(view: MealPerception, appetite: number, energy: number, illuminated: boolean,
  step: (target: Position, cell: number) => AgentDecision): MealOption[] {
  const evidence = (stage: MealStage) => {
    if (illuminated) return nourishment[stage].hunger / 60
    const memory = view[stage]
    return memory ? Math.max(0, memory.value) * memory.confidence : 0
  }
  const options: MealOption[] = []
  const raw = evidence('raw'), cooked = evidence('cooked')
  const canRepeat = (illuminated || view.sawCooking) && cooked > raw
  if (view.bodyId) options.push({ decision: { type: 'cutMeat', targetId: view.bodyId },
    score: Math.max(raw, canRepeat ? cooked * 0.6 : 0) * appetite, trialWeight: energy * 0.18 })
  for (const portion of view.portions) {
    const waiting = portion.atFire && portion.stage === 'raw' && canRepeat
    options.push({ decision: { type: 'eatMeat', targetId: portion.id },
      score: evidence(portion.stage) * appetite * (waiting ? 0.5 : 1), trialWeight: (0.15 + appetite) * (waiting ? 0.1 : 1) })
    if (waiting) options.push({ decision: { type: 'idle', reason: 'mealCooking' },
      score: cooked * appetite * 0.96, trialWeight: 0 })
    if (!portion.held || portion.stage !== 'raw' || !view.fire) continue
    const fire = view.fire
    const decision: AgentDecision = fire.inReach ? { type: 'placeByFire', targetId: portion.id, cell: fire.cell } : step(fire, fire.cell)
    options.push({ decision, score: canRepeat ? cooked * appetite * (fire.inReach ? 1 : 0.82) : 0,
      trialWeight: (fire.inReach ? 0.35 : 0.08) * energy })
  }
  return options
}
