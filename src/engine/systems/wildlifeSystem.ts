import type { Animal, Human, IslandId, Position, World, WorldEventSink } from '../../types/simulation'
import { advanceAnimalLife, breedAnimals, breedingDue, callConspecifics, closestVisible, crossesLand, graze,
  islandAt, maturityAge, WOLF_FEEDING, wolfHunger, wolfSeeksFood } from '../animalSociety'
import { PHYSIOLOGY, WILDLIFE } from '../constants'
import { leaveRemains } from '../remains'
import { remainingSeconds } from '../time'
import { interceptBite } from '../toolSystem'

export interface WildlifeBite {
  predatorId: string
  humanId: string
  /** Actual loss after clamping the target's health to zero. */
  damage: number
  fatal?: true
  intercepted?: true
  hideIntercepted?: true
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

function move(
  world: World, animal: Animal, island: IslandId, motion: Motion, heading: number, distance: number,
): void {
  if (distance <= 0) return
  // A blocked direction slides along the coast before turning back inland.
  for (const turn of [0, 0.55, -0.55, 1.15, -1.15, 1.8, -1.8, Math.PI]) {
    const direction = heading + turn
    const next = { x: animal.x + Math.cos(direction) * distance, y: animal.y + Math.sin(direction) * distance }
    if (!crossesLand(world, animal, next, island)) continue
    animal.x = next.x
    animal.y = next.y
    motion.heading = direction
    return
  }
}

function withinReach(world: World, from: Position, to: Position, island: IslandId): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) <= WILDLIFE.contactRange &&
    crossesLand(world, from, to, island)
}

function feedWolf(wolf: Extract<Animal, { kind: 'predator' }>, meal: 'rabbit' | 'deer' | 'human'): void {
  // Only an actual catch supplies food. Carcasses stay in the world with skin and bones.
  wolf.hunger = Math.max(0, wolfHunger(wolf) - WOLF_FEEDING.mealRelief[meal])
  wolf.breedingReserve = Math.min(1, (wolf.breedingReserve ?? 1) + 0.75)
  delete wolf.signal
}

/** Resolve wildlife for one fixed simulation step, independent of frame rate. */
export function updateWildlife(world: World, dt: number, random: Random, emit?: WorldEventSink): WildlifeBite[] {
  const bites: WildlifeBite[] = []
  if (!world.animals.length || !Number.isFinite(dt) || dt <= 0) return bites
  advanceAnimalLife(world, dt)
  const disturbed = breedingDue(world, dt) ? new Set<Animal>() : undefined
  const captured = new Set<Animal | Human>()
  const wolves = world.animals.filter(animal => animal.kind === 'predator')
  const prey = world.animals.filter(animal => animal.kind === 'prey')
  const quarry = [...prey, ...world.humans]
  const threats = [...wolves, ...world.humans]

  for (const wolf of wolves) {
    const island = islandAt(world, wolf)
    if (!island) continue
    const motion = prepareMotion(wolf, dt, random)
    // When adulthood begins inside a step, only the time after the birthday can be
    // spent hunting. At the exact end of a step the first pursuit starts on the next one.
    const maturity = maturityAge('wolf')
    const ageAtStart = (wolf.age ?? maturity) - dt * PHYSIOLOGY.yearsPerSecond
    const juvenileSeconds = Math.max(0, (maturity - ageAtStart) / PHYSIOLOGY.yearsPerSecond)
    const adultSeconds = remainingSeconds(dt, juvenileSeconds)
    if (!adultSeconds) {
      const parent = wolves.find(other => wolf.parentIds?.includes(other.id) &&
        Math.hypot(wolf.x - other.x, wolf.y - other.y) < WILDLIFE.wolfSight && crossesLand(world, wolf, other, island))
      if (parent) {
        const distance = Math.hypot(parent.x - wolf.x, parent.y - wolf.y)
        if (distance > 1) move(world, wolf, island, motion, Math.atan2(parent.y - wolf.y, parent.x - wolf.x),
          Math.min(distance - 1, dt * WILDLIFE.chaseSpeed * 0.75))
      } else {
        move(world, wolf, island, motion, wanderHeading(motion, random), dt * WILDLIFE.patrolSpeed)
      }
      continue
    }
    const seeking = wolfSeeksFood(wolf)
    const target = seeking ? closestVisible(world, wolf, island, quarry, WILDLIFE.wolfSight, captured) : undefined
    if (!target) {
      if (seeking && wolf.signal?.kind === 'hunt') {
        const dx = wolf.signal.x - wolf.x, dy = wolf.signal.y - wolf.y
        move(world, wolf, island, motion, Math.atan2(dy, dx), Math.min(Math.hypot(dx, dy), adultSeconds * WILDLIFE.chaseSpeed))
        continue
      }
      move(world, wolf, island, motion, wanderHeading(motion, random), adultSeconds * WILDLIFE.patrolSpeed)
      continue
    }
    disturbed?.add(wolf)
    callConspecifics(world, wolf, island, target, wolves, captured, emit)
    const dx = target.x - wolf.x
    const dy = target.y - wolf.y
    if (!withinReach(world, wolf, target, island)) {
      move(world, wolf, island, motion, Math.atan2(dy, dx), Math.min(Math.hypot(dx, dy), adultSeconds * WILDLIFE.chaseSpeed))
      wolf.hunger = Math.min(100, wolfHunger(wolf) + WOLF_FEEDING.extraChaseHungerPerSecond * adultSeconds)
    }
    if (motion.biteCooldown > 0 || !withinReach(world, wolf, target, island)) continue
    motion.biteCooldown = WILDLIFE.biteCooldown
    if (target.kind === 'human') {
      // Strength can withstand a lunge. A landed bite always carries the same force.
      if (random() >= 1 - WILDLIFE.maxDodgeChance * target.dna.strength) continue
      const equippedHide = target.hide
      if (interceptBite(world, target)) {
        const bite: WildlifeBite = { predatorId: wolf.id, humanId: target.id, damage: 0, intercepted: true }
        if (equippedHide && !target.hide) bite.hideIntercepted = true
        bites.push(bite)
        continue
      }
      const damage = Math.min(target.health, WILDLIFE.biteDamage)
      target.health -= damage
      const bite: WildlifeBite = { predatorId: wolf.id, humanId: target.id, damage }
      if (target.health === 0) {
        bite.fatal = true
        feedWolf(wolf, 'human')
      }
      bites.push(bite)
    } else if (target.kind === 'prey') {
      captured.add(target)
      feedWolf(wolf, target.species)
    }
  }

  for (const animal of prey) {
    if (captured.has(animal)) continue
    const island = islandAt(world, animal)
    if (!island) continue
    const motion = prepareMotion(animal, dt, random)
    const threat = closestVisible(world, animal, island, threats, WILDLIFE.preySight)
    if (threat) {
      disturbed?.add(animal)
      callConspecifics(world, animal, island, threat, prey, captured, emit)
    }
    const danger = threat ?? animal.signal
    if (danger) {
      const dx = animal.x - danger.x
      const dy = animal.y - danger.y
      const heading = dx === 0 && dy === 0 ? motion.heading : Math.atan2(dy, dx)
      move(world, animal, island, motion, heading, dt * WILDLIFE.preyFleeSpeed)
    } else {
      graze(world, animal, dt)
      const heading = wanderHeading(motion, random)
      // A grazing animal pauses at each patch before drifting to the next one.
      if (motion.wanderRemaining < 1.5) move(world, animal, island, motion, heading, dt * WILDLIFE.grazeSpeed)
    }
  }
  if (captured.size) {
    world.animals = world.animals.filter(animal => {
      if (!captured.has(animal)) return true
      leaveRemains(world, animal)
      return false
    })
  }
  if (disturbed) breedAnimals(world, disturbed, world.elapsedSeconds + dt)
  return bites
}

/** Resolve an externally requested hunt against the current world, including range and terrain. */
export function tryHuntPrey(world: World, hunter: Human, target: Animal, random: Random): boolean {
  const human = world.humans.find(candidate => candidate.id === hunter.id)
  const preyIndex = world.animals.findIndex(candidate => candidate.id === target.id && candidate.kind === 'prey')
  if (!human || human.health <= 0 || preyIndex < 0) return false
  const island = islandAt(world, human)
  if (!island || !withinReach(world, human, world.animals[preyIndex], island)) return false
  const chance = WILDLIFE.huntBaseChance +
    WILDLIFE.huntStrengthWeight * human.dna.strength +
    WILDLIFE.huntSpeedWeight * human.dna.speed
  if (random() >= chance) return false
  const [prey] = world.animals.splice(preyIndex, 1)
  leaveRemains(world, prey)
  human.hunger = Math.max(0, human.hunger - WILDLIFE.huntFood)
  return true
}
