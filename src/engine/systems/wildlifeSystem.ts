import type { Animal, Human, IslandId, Position, PreySpecies, World, WorldEventSink } from '../../types/simulation'
import { advanceAnimalLife, animalHunger, breedAnimals, breedingDue, callConspecifics, closestVisible, courtshipHeading, crossesLand, feedAnimal, graze, type AnimalLifeInjuries,
  islandAt, logAnimal, maturityAge, PREDATOR_FEEDING, predatorHunger, predatorSeeksFood, predatorSeeksGame, provisionPup } from '../animalSociety'
import { indexFlames, recordFireResponse, remainingBurnMemory, responseToFlames, type FlameIndex } from '../animalFire'
import { animalEnergy, animalThermalTarget, animalThirst, freshBank } from '../animalPhysiology'
import { canopyCoverAt } from '../exposure'
import { canSeeAcrossRelief } from '../sight'
import { SECONDS_PER_DAY } from '../worldUnits'
import { advanceScents, scentResponse } from '../scent'
import { clearerCaveAir } from '../caveSmoke'
import { recordAnimalStep } from '../tracks'
import { canEnterCave, caveOccupancy, settleCaveOccupant, shelteredCave, worldCaves } from '../caves'
import { climateOf, COLD_ALERT_C, localAirTemperature, type WeatherConditions } from '../climate'
import { CONTACT_LIMIT, PHYSIOLOGY, WILDLIFE } from '../constants'
import { effectiveSpeed, effectiveStrength } from '../humanLife'
import { assistedHunt } from '../huntingEquipment'
import { wildlifeNeighbors } from './wildlifeNeighbors'
import { availableForage } from '../forage'
import { applyInjury } from '../bodyHealth'
import { firstContact, positionAt, travelClock, type BodyPath } from '../bodyMotion'
import { isImmersedGround } from '../groundSurface'
import { traversableFraction } from '../terrainMovement'
import { individualLabel } from '../family'
import { inAnimalHabitat } from '../fauna'
import { leaveRemains } from '../remains'
import { ageAfter, remainingSeconds } from '../time'
import { interceptBite } from '../toolSystem'
import type { FireHeat } from '../fireHeat'

export interface WildlifeBite {
  predatorId: string
  humanId: string
  /** Actual loss after clamping the target's health to zero. */
  damage: number
  fatal?: true
  intercepted?: true
  hideIntercepted?: true
  at?: number
  predatorPosition?: Position
  victimPosition?: Position
}

export interface PendingPredation {
  predator: Extract<Animal, { kind: 'predator' }>
  target: Animal | Human
  island: IslandId
  from: Position
  targetFrom: Position
  targetAge?: number
  readyAfter: number
}

interface ContactResolution {
  humanPaths?: ReadonlyMap<Human, BodyPath>
  phase?: 'start' | 'movement'
  settle?: (body: Animal | Human, after: number) => void
}

type Random = () => number
type Motion = NonNullable<Animal['motion']>

function prepareMotion(animal: Animal, dt: number, random: Random): Motion {
  const motion = animal.motion ??= {
    heading: random() * Math.PI * 2,
    wanderRemaining: 0,
    biteCooldown: 0,
  }
  motion.biteCooldown = remainingSeconds(motion.biteCooldown, dt)
  motion.wanderRemaining = remainingSeconds(motion.wanderRemaining, dt)
  return motion
}

function wanderHeading(motion: Motion, random: Random): number {
  if (motion.wanderRemaining <= 0) {
    motion.heading += (random() - 0.5) * Math.PI
    motion.wanderRemaining = 2 + random() * 3
  }
  return motion.heading
}

// Observations of this tick's successful steps. A stationary animal has no measured heading.
interface AnimalStep { at: number; heading: number; distance: number; chasing: boolean }
const lastStep = new WeakMap<Animal, AnimalStep>()
const lastGrazing = new WeakMap<Animal, number>()

/** Transient observations of the last resolved tick. No intent or animation enters the save. */
export function observedStep(animal: Animal, tickStart: number): Readonly<AnimalStep> | undefined {
  const step = lastStep.get(animal)
  return step && Math.abs(step.at - tickStart) < 1e-6 ? step : undefined
}

export function grazedAt(animal: Animal, tickStart: number): boolean {
  return Math.abs((lastGrazing.get(animal) ?? -Infinity) - tickStart) < 1e-6
}

export function observedHeading(animal: Animal, at: number): number | undefined {
  const step = lastStep.get(animal)
  return animal.kind === 'predator' && step?.at === at ? step.heading : undefined
}

function move(
  world: World, animal: Animal, island: IslandId, motion: Motion, heading: number, distance: number,
  permits?: (point: Position) => boolean,
): boolean {
  if (distance <= 0) return false
  const stride = distance * (0.45 + 0.55 * Math.min(1, animalEnergy(animal) / 35))
  // A blocked direction slides along the coast before turning back inland.
  for (const turn of [0, 0.55, -0.55, 1.15, -1.15, 1.8, -1.8, Math.PI]) {
    const direction = heading + turn
    const next = { x: animal.x + Math.cos(direction) * stride, y: animal.y + Math.sin(direction) * stride }
    if ((permits && !permits(next)) || !crossesLand(world, animal, next, island) || !canEnterCave(world, animal, next)) continue
    recordAnimalStep(world, animal, next)
    delete animal.bodyActivity
    animal.energy = Math.max(0, animalEnergy(animal) - 0.15 * stride)
    animal.x = next.x
    animal.y = next.y
    settleCaveOccupant(world, animal)
    motion.heading = direction
    const step = lastStep.get(animal)
    if (step) {
      step.at = world.elapsedSeconds
      step.heading = direction
      step.distance = stride
      step.chasing = false
    } else lastStep.set(animal, { at: world.elapsedSeconds, heading: direction, distance: stride, chasing: false })
    return true
  }
  return false
}

function reactToFire(
  world: World, animal: Animal, island: IslandId, motion: Motion, flames: FlameIndex, heading: number,
  dt: number, escaping = false, target?: Human | Animal,
): boolean {
  const answer = responseToFlames(world, animal, flames, heading, escaping)
  if (!answer) return false
  // At close quarters a very hungry, uninjured predator can still lunge past a small flame.
  if (target && animal.kind === 'predator' && predatorHunger(animal) >= 92 && remainingBurnMemory(world, animal) < 0.18 &&
      answer.cue.source !== 'wildfire' && withinReach(world, animal, target, island) &&
      Math.hypot(answer.cue.x - animal.x, answer.cue.y - animal.y) > 0.7) return false
  const toFire = (point: Position) => Math.hypot(answer.cue.x - point.x, answer.cue.y - point.y)
  const before = toFire(animal)
  delete animal.bodyActivity
  const moved = answer.reaction !== 'hesitate' && move(world, animal, island, motion, answer.heading,
    dt * (answer.reaction === 'retreat' || escaping ? WILDLIFE.preyFleeSpeed : WILDLIFE.patrolSpeed),
    point => toFire(point) >= Math.min(before, answer.clearance) - 1e-8)
  if (moved || answer.reaction === 'hesitate') recordFireResponse(world, animal, answer, target?.kind === 'human' ? target.id : undefined)
  return true
}

function seekClearAir(world: World, animal: Animal, island: IslandId, motion: Motion, dt: number): boolean {
  if ((animal.smokeLoad ?? 0) <= 0.14) return false
  const air = clearerCaveAir(world, animal)
  return !!air && move(world, animal, island, motion, Math.atan2(air.y, air.x), dt * WILDLIFE.patrolSpeed)
}

/** These den-using species may enter a nearby refuge in harsh weather during calm activity. */
function seekColdShelter(world: World, weather: WeatherConditions, animal: Animal, island: IslandId, motion: Motion, dt: number): boolean {
  if (animal.species !== 'rabbit' && animal.species !== 'fox') return false
  const cell = Math.floor(animal.y) * world.width + Math.floor(animal.x)
  if (weather.weather !== 'snow' && localAirTemperature(world, cell, weather.temperature) > COLD_ALERT_C) return false
  if (shelteredCave(world, animal)) return true
  const cave = worldCaves(world).find(candidate => candidate.id === island)
  if (!cave) return false
  const dx = cave.x - animal.x, dy = cave.y - animal.y
  const distance = Math.hypot(dx, dy)
  if (distance > WILDLIFE.preySight || caveOccupancy(world, cave) >= cave.capacity ||
      !crossesLand(world, animal, cave, island)) return false
  move(world, animal, island, motion, Math.atan2(dy, dx), Math.min(distance, dt * WILDLIFE.patrolSpeed))
  return true
}

const refugeOffsets = [[2,0],[-2,0],[0,2],[0,-2],[2,2],[2,-2],[-2,2],[-2,-2]] as const

function meetBodyNeeds(world: World, animal: Animal, island: IslandId, motion: Motion, weather: WeatherConditions, dt: number): boolean {
  const prior = animal.bodyActivity
  const thirst = animalThirst(animal)
  if (thirst >= (prior === 'drinking' ? 18 : 58)) {
    const bank = freshBank(world, animal, island)
    if (bank) {
      const dx = bank.x - animal.x, dy = bank.y - animal.y, distance = Math.hypot(dx, dy)
      if (distance <= 0.65) {
        if (prior !== 'drinking') logAnimal(animal, 'A commencé à boire de l’eau douce.')
        animal.bodyActivity = 'drinking'
        animal.thirst = Math.max(0, thirst - 5 * dt)
        return true
      }
      if (move(world, animal, island, motion, Math.atan2(dy, dx), Math.min(distance, dt * WILDLIFE.patrolSpeed))) return true
    }
  }
  const load = animal.thermalLoad ?? 0
  if (Math.abs(load) >= (prior === 'sheltering' ? 12 : 25)) {
    const direction = Math.sign(load)
    const here = direction * animalThermalTarget(world, animal, weather)
    if (here < 20 && (shelteredCave(world, animal) || canopyCoverAt(world, animal.x, animal.y) > 0.2)) {
      if (prior !== 'sheltering') logAnimal(animal, load > 0 ? 'Se repose à l’abri de la chaleur.' : 'Se protège du froid à l’abri.')
      animal.bodyActivity = 'sheltering'
      animal.energy = Math.min(100, animalEnergy(animal) + 60 * dt / SECONDS_PER_DAY)
      return true
    }
    let best = here - 2
    let refuge: Position | undefined
    const consider = (spot: Position) => {
      if (!crossesLand(world, animal, spot, island) || !canEnterCave(world, animal, spot) || !canSeeAcrossRelief(world, animal, spot)) return
      const score = direction * animalThermalTarget(world, animal, weather, spot)
      if (score < best) { best = score; refuge = spot }
    }
    const den = worldCaves(world).find(cave => cave.id === island && Math.hypot(cave.x - animal.x, cave.y - animal.y) <= WILDLIFE.preySight)
    if (den) consider(den)
    for (const [dx, dy] of refugeOffsets) consider({ x: animal.x + dx, y: animal.y + dy })
    if (refuge) {
      const dx = refuge.x - animal.x, dy = refuge.y - animal.y
      if (move(world, animal, island, motion, Math.atan2(dy, dx), Math.min(Math.hypot(dx, dy), dt * WILDLIFE.patrolSpeed))) return true
    }
  }
  const energy = animalEnergy(animal)
  if (energy <= (prior === 'resting' ? 75 : 28) && animalHunger(animal) < 85 && thirst < 85) {
    if (prior !== 'resting') logAnimal(animal, 'S’est arrêté pour reprendre des forces.')
    animal.bodyActivity = 'resting'
    animal.energy = Math.min(100, energy + 160 * dt / SECONDS_PER_DAY)
    return true
  }
  delete animal.bodyActivity
  return false
}

/** Once per wander interval, look for a reachable patch on this bank or slope. */
function headingHome(world: World, animal: Animal, island: IslandId, fallback: number, food = false): number {
  const col = Math.floor(animal.x), row = Math.floor(animal.y)
  let closest = 8 * 8, heading = fallback
  for (let y = Math.max(0, row - 8); y <= Math.min(row + 8, world.height - 1); y++) {
    for (let x = Math.max(0, col - 8); x <= Math.min(col + 8, world.width - 1); x++) {
      const dx = x + 0.5 - animal.x, dy = y + 0.5 - animal.y
      const square = dx * dx + dy * dy
      if (square >= closest) continue
      const spot = { x: x + 0.5, y: y + 0.5 }
      if (food ? availableForage(world, spot) < 0.08 : !inAnimalHabitat(world, animal.species, x, y)) continue
      if (!crossesLand(world, animal, spot, island)) continue
      closest = square
      heading = Math.atan2(dy, dx)
    }
  }
  return heading
}

function withinReach(world: World, from: Position, to: Position, island: IslandId): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) <= CONTACT_LIMIT.wildlife &&
    crossesLand(world, from, to, island)
}

function feedPredator(predator: Extract<Animal, { kind: 'predator' }>, meal: PreySpecies | 'human'): void {
  // Only an actual catch supplies food. Carcasses stay in the world with skin and bones.
  feedAnimal(predator, predator.species === 'fox' ? 65 : PREDATOR_FEEDING.mealRelief[meal])
  delete predator.signal
}

/** A large kill yields a spare portion after the meal; a small kill only its skin and bones. */
function leaveEatenPrey(world: World, prey: Animal, hunter: Animal | Human, at: number): void {
  const name = individualLabel(hunter)
  applyInjury(prey, prey.health ?? 100)
  leaveRemains(world, prey, `des suites de la chasse de ${name}`, at)
  if (prey.species === 'deer' || prey.species === 'ibex') return
  const body = world.remains?.at(-1)
  if (body?.sourceId === prey.id) body.meatTaken = true
}

function terrestrialContact(world: World, from: Position, to: Position, island: IslandId): boolean {
  return traversableFraction(world, from, to, (tile, cell) => tile.island === island && !isImmersedGround(world, cell)) === 1
}

/** Plan the bite at the first contact of both actual trajectories, with stable order at equal times. */
export function resolveWildlifeContacts(world: World, dt: number, pending: readonly PendingPredation[], random: Random,
  resolution: ContactResolution = {}): WildlifeBite[] {
  const contacts = pending.flatMap(attack => {
    const startsTogether = attack.readyAfter === 0 &&
      Math.hypot(attack.from.x - attack.targetFrom.x, attack.from.y - attack.targetFrom.y) <= CONTACT_LIMIT.wildlife &&
      terrestrialContact(world, attack.from, attack.targetFrom, attack.island)
    if (resolution.phase === 'start') return startsTogether ? [{ ...attack, after: 0, spot: attack.targetFrom, source: attack.from }] : []
    if (resolution.phase === 'movement' && startsTogether) return []
    const humanPath = attack.target.kind === 'human' ? resolution.humanPaths?.get(attack.target) : undefined
    const target = humanPath ?? { from: attack.targetFrom, to: attack.target, clock: travelClock(dt) }
    const predator = { from: attack.from, to: attack.predator, clock: travelClock(dt) }
    const after = firstContact(predator, target, CONTACT_LIMIT.wildlife, attack.readyAfter, dt)
    if (after === undefined) return []
    const spot = positionAt(target, after)
    const source = positionAt(predator, after)
    if (!terrestrialContact(world, source, spot, attack.island)) return []
    return [{ ...attack, after, spot, source }]
  }).sort((a, b) => a.after - b.after)
  const bites: WildlifeBite[] = []
  const captured = new Set<Animal>()
  for (const { predator, target, targetAge, after, spot, source } of contacts) {
    resolution.settle?.(predator, after)
    resolution.settle?.(target, after)
    if ((predator.health ?? 100) <= 0 || !predator.motion || (target.health ?? 100) <= 0) continue
    const at = world.elapsedSeconds + after
    predator.motion.biteCooldown = WILDLIFE.biteCooldown - (dt - after)
    if (target.kind === 'human') {
      // Strength can withstand a lunge. A landed bite always carries the same force.
      if (random() >= 1 - WILDLIFE.maxDodgeChance * effectiveStrength(target)) continue
      const equippedHide = target.hide
      if (interceptBite(world, target, predator.species, at)) {
        const bite: WildlifeBite = { predatorId: predator.id, humanId: target.id, damage: 0, intercepted: true,
          at, predatorPosition: source, victimPosition: spot }
        if (equippedHide && !target.hide) bite.hideIntercepted = true
        bites.push(bite)
        continue
      }
      const damage = applyInjury(target, WILDLIFE.biteDamage, 'bite')
      const bite: WildlifeBite = { predatorId: predator.id, humanId: target.id, damage, at, predatorPosition: source, victimPosition: spot }
      if (target.health === 0) {
        bite.fatal = true
        Object.assign(target, spot)
        feedPredator(predator, 'human')
      }
      bites.push(bite)
    } else if (target.kind === 'prey') {
      captured.add(target)
      Object.assign(target, spot)
      if (targetAge !== undefined) target.age = ageAfter(targetAge, after)
      leaveEatenPrey(world, target, predator, at)
      feedPredator(predator, target.species)
    }
  }
  if (captured.size) world.animals = world.animals.filter(animal => !captured.has(animal))
  return bites
}

/** Resolve wildlife for one fixed simulation step, independent of frame rate. */
export function updateWildlife(
  world: World, dt: number, random: Random, emit?: WorldEventSink, weather: WeatherConditions = climateOf(world),
  onBreedingDue?: (disturbed: Set<Animal>, at: number) => void,
  deferredContacts?: PendingPredation[], fire?: FireHeat | null, life?: Map<Animal, AnimalLifeInjuries>,
): WildlifeBite[] {
  const bites: WildlifeBite[] = []
  if (!Number.isFinite(dt) || dt <= 0) return bites
  const scents = advanceScents(world, weather, dt)
  if (!world.animals.length) return bites
  const flames = indexFlames(world)
  advanceAnimalLife(world, dt, weather, fire, life)
  const disturbed = breedingDue(world, dt) ? new Set<Animal>() : undefined
  const pending = deferredContacts ?? []
  const predators = world.animals.filter(animal => animal.kind === 'predator')
  const prey = world.animals.filter(animal => animal.kind === 'prey')
  const neighbors = wildlifeNeighbors(world)
  const foxesPresent = predators.some(predator => predator.species === 'fox')
  const largeThreats = foxesPresent ? predators.filter(entity => entity.species === 'wolf') : predators
  const rabbits = foxesPresent ? prey.filter(animal => animal.species === 'rabbit') : []

  for (const predator of predators) {
    const island = islandAt(world, predator)
    if (!island) continue
    const readyAfter = predator.motion?.biteCooldown ?? 0
    const motion = prepareMotion(predator, dt, random)
    // When adulthood begins inside a step, only the time after the birthday can be
    // spent hunting. At the exact end of a step the first pursuit starts on the next one.
    const maturity = maturityAge(predator.species)
    const ageAtStart = life?.get(predator)?.age ?? ageAfter(predator.age ?? maturity, -dt)
    const juvenileSeconds = Math.max(0, (maturity - ageAtStart) / PHYSIOLOGY.yearsPerSecond)
    const adultSeconds = remainingSeconds(dt, juvenileSeconds)
    if (!adultSeconds) {
      const parent = predators.find(other => predator.parentIds?.includes(other.id) &&
        Math.hypot(predator.x - other.x, predator.y - other.y) < WILDLIFE.wolfSight && crossesLand(world, predator, other, island))
      const heading = parent ? Math.atan2(parent.y - predator.y, parent.x - predator.x) : motion.heading
      if (reactToFire(world, predator, island, motion, flames, heading, dt) ||
          seekClearAir(world, predator, island, motion, dt)) continue
      if (meetBodyNeeds(world, predator, island, motion, weather, dt)) continue
      const meal = predatorSeeksGame(predator) && scentResponse(world, predator, scents, !!parent)
      if (meal) {
        if (meal.heading !== undefined) move(world, predator, island, motion, meal.heading, Math.min(meal.step, dt * WILDLIFE.patrolSpeed))
        continue
      }
      if (parent) {
        const distance = Math.hypot(parent.x - predator.x, parent.y - predator.y)
        if (withinReach(world, predator, parent, island)) provisionPup(parent, predator, dt)
        if (distance > 1) move(world, predator, island, motion, Math.atan2(parent.y - predator.y, parent.x - predator.x),
          Math.min(distance - 1, dt * WILDLIFE.chaseSpeed * 0.75))
      } else {
        move(world, predator, island, motion, wanderHeading(motion, random), dt * WILDLIFE.patrolSpeed)
      }
      continue
    }
    const people = neighbors?.at(predator) ?? world.humans
    const fox = predator.species === 'fox'
    const human = fox ? closestVisible(world, predator, island, people, WILDLIFE.preySight) : undefined
    if (human) {
      disturbed?.add(predator)
      const dx = predator.x - human.x, dy = predator.y - human.y
      const heading = dx || dy ? Math.atan2(dy, dx) : motion.heading
      if (!reactToFire(world, predator, island, motion, flames, heading, adultSeconds, true)) {
        move(world, predator, island, motion, heading, adultSeconds * WILDLIFE.preyFleeSpeed)
      }
      continue
    }
    const seeking = predatorSeeksGame(predator)
    const target = seeking ? closestVisible(world, predator, island, fox ? rabbits : prey, WILDLIFE.wolfSight, fox || !predatorSeeksFood(predator) ? undefined : people) : undefined
    const intent = target ?? (seeking ? predator.signal : undefined)
    const headingToGoal = intent ? Math.atan2(intent.y - predator.y, intent.x - predator.x) : motion.heading
    if (reactToFire(world, predator, island, motion, flames, headingToGoal, adultSeconds, false, target)) {
      disturbed?.add(predator)
      continue
    }
    if (seekClearAir(world, predator, island, motion, adultSeconds) || meetBodyNeeds(world, predator, island, motion, weather, adultSeconds)) {
      disturbed?.add(predator)
      continue
    }
    const odor = seeking && scentResponse(world, predator, scents, !!target)
    if (odor) {
      if (odor.heading !== undefined) move(world, predator, island, motion, odor.heading, Math.min(odor.step, adultSeconds * WILDLIFE.patrolSpeed))
      disturbed?.add(predator)
      continue
    }
    if (!target) {
      if (seeking && predator.signal?.kind === 'hunt') {
        const dx = predator.signal.x - predator.x, dy = predator.signal.y - predator.y
        move(world, predator, island, motion, Math.atan2(dy, dx), Math.min(Math.hypot(dx, dy), adultSeconds * WILDLIFE.chaseSpeed))
        continue
      }
      if (!seeking && animalThirst(predator) < 72 && seekColdShelter(world, weather, predator, island, motion, adultSeconds)) continue
      const changingHeading = motion.wanderRemaining <= 0
      let heading = wanderHeading(motion, random)
      if (changingHeading) heading = courtshipHeading(world, predator, island, predators) ?? heading
      move(world, predator, island, motion, heading, adultSeconds * WILDLIFE.patrolSpeed)
      continue
    }
    disturbed?.add(predator)
    callConspecifics(world, predator, island, target, predators, emit)
    const from = { x: predator.x, y: predator.y }
    const dx = target.x - predator.x
    const dy = target.y - predator.y
    if (!withinReach(world, predator, target, island)) {
      const moved = move(world, predator, island, motion, Math.atan2(dy, dx), Math.min(Math.hypot(dx, dy), adultSeconds * WILDLIFE.chaseSpeed))
      const step = moved && lastStep.get(predator)
      if (step) step.chasing = true
      predator.hunger = Math.min(100, predatorHunger(predator) + PREDATOR_FEEDING.extraChaseHungerPerSecond * adultSeconds)
    }
    if (motion.biteCooldown > 0) continue
    const targetStride = Math.max(PHYSIOLOGY.walkSpeed, WILDLIFE.preyFleeSpeed * 1.35) * dt
    if (Math.hypot(target.x - predator.x, target.y - predator.y) > CONTACT_LIMIT.wildlife + targetStride &&
        Math.hypot(dx, dy) > CONTACT_LIMIT.wildlife + targetStride) continue
    pending.push({ predator, target, island, from, targetFrom: { x: target.x, y: target.y },
      targetAge: target.kind === 'prey' && target.age !== undefined ? life?.get(target)?.age ?? ageAfter(target.age, -dt) : undefined,
      readyAfter: Math.min(dt, Math.max(readyAfter, juvenileSeconds)) })
  }

  for (const animal of prey) {
    const island = islandAt(world, animal)
    if (!island) continue
    const motion = prepareMotion(animal, dt, random)
    const threat = closestVisible(world, animal, island, animal.species === 'rabbit' ? predators : largeThreats, WILDLIFE.preySight,
      neighbors?.at(animal) ?? world.humans)
    if (threat) {
      disturbed?.add(animal)
      callConspecifics(world, animal, island, threat, prey, emit)
    }
    const danger = threat ?? animal.signal
    if (danger) {
      const dx = animal.x - danger.x
      const dy = animal.y - danger.y
      const heading = dx === 0 && dy === 0 ? motion.heading : Math.atan2(dy, dx)
      if (reactToFire(world, animal, island, motion, flames, heading, dt, true)) continue
      const onRock = animal.species === 'ibex' && world.tiles[Math.floor(animal.y) * world.width + Math.floor(animal.x)].biome === 'rock'
      move(world, animal, island, motion, heading, dt * WILDLIFE.preyFleeSpeed * (onRock ? 1.35 : 1))
    } else {
      if (reactToFire(world, animal, island, motion, flames, motion.heading, dt) ||
          seekClearAir(world, animal, island, motion, dt)) {
        disturbed?.add(animal)
        continue
      }
      const odor = animal.species === 'deer' && scentResponse(world, animal, scents)
      if (odor && odor.heading !== undefined) {
        disturbed?.add(animal)
        move(world, animal, island, motion, odor.heading, dt * WILDLIFE.patrolSpeed)
        continue
      }
      if (meetBodyNeeds(world, animal, island, motion, weather, dt)) {
        disturbed?.add(animal)
        continue
      }
      const hungry = animalHunger(animal) >= PREDATOR_FEEDING.huntThreshold
      if (!hungry && animalThirst(animal) < 72 && seekColdShelter(world, weather, animal, island, motion, dt)) continue
      const eaten = graze(world, animal, dt)
      if (eaten > 0) lastGrazing.set(animal, world.elapsedSeconds)
      const newHeading = motion.wanderRemaining <= 0
      let heading = wanderHeading(motion, random)
      if (hungry && eaten < 0.005 * dt) {
        if (newHeading) motion.heading = headingHome(world, animal, island, heading, true)
        move(world, animal, island, motion, motion.heading, dt * WILDLIFE.grazeSpeed)
        continue
      }
      const specialist = animal.species === 'ibex' || animal.species === 'beaver'
      const home = specialist && inAnimalHabitat(world, animal.species, animal.x, animal.y)
      if (specialist && !home && newHeading) {
        heading = headingHome(world, animal, island, heading)
        motion.heading = heading
      } else if (newHeading) {
        heading = courtshipHeading(world, animal, island, prey) ?? heading
        motion.heading = heading
      }
      if (home && !inAnimalHabitat(world, animal.species, animal.x + Math.cos(heading) * dt * WILDLIFE.grazeSpeed,
        animal.y + Math.sin(heading) * dt * WILDLIFE.grazeSpeed)) continue
      // A grazing animal pauses at each patch before drifting to the next one.
      if (motion.wanderRemaining < 1.5) move(world, animal, island, motion, heading, dt * WILDLIFE.grazeSpeed)
    }
  }
  if (!deferredContacts && pending.length) bites.push(...resolveWildlifeContacts(world, dt, pending, random))
  if (disturbed) {
    const at = world.elapsedSeconds + dt
    if (onBreedingDue) onBreedingDue(disturbed, at)
    else breedAnimals(world, disturbed, at)
  }
  return bites
}

/** Resolve an externally requested hunt against the current world, including range and terrain. */
export function tryHuntPrey(world: World, hunter: Human, target: Animal, random: Random): boolean {
  const human = world.humans.find(candidate => candidate.id === hunter.id)
  const preyIndex = world.animals.findIndex(candidate => candidate.id === target.id && candidate.kind === 'prey')
  if (!human || human.health <= 0 || human.energy < WILDLIFE.huntAttemptEnergy || preyIndex < 0) return false
  const island = islandAt(world, human)
  if (!island || !withinReach(world, human, world.animals[preyIndex], island)) return false
  const chance = WILDLIFE.huntBaseChance +
    WILDLIFE.huntStrengthWeight * effectiveStrength(human) +
    WILDLIFE.huntSpeedWeight * effectiveSpeed(human)
  human.energy -= WILDLIFE.huntAttemptEnergy
  if (!assistedHunt(world, human, chance, random)) return false
  const [prey] = world.animals.splice(preyIndex, 1)
  leaveEatenPrey(world, prey, human, world.elapsedSeconds)
  human.hunger = Math.max(0, human.hunger - WILDLIFE.huntFood)
  return true
}
