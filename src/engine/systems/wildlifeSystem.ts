import type { Animal, Human, IslandId, Position, World } from '../../types/simulation'
import { WILDLIFE } from '../constants'
import { leaveRemains } from '../remains'
import { remainingSeconds } from '../time'
import { traversableFraction } from '../terrainMovement'
import { interceptBite } from '../toolSystem'

export interface WildlifeBite {
  predatorId: string
  humanId: string
  /** Actual loss after clamping the target's health to zero. */
  damage: number
  intercepted?: true
}

type Random = () => number
type Motion = NonNullable<Animal['motion']>

function islandAt(world: World, x: number, y: number): IslandId | null {
  const col = Math.floor(x)
  const row = Math.floor(y)
  if (col < 0 || row < 0 || col >= world.width || row >= world.height) return null
  const tile = world.tiles[row * world.width + col]
  return tile && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water' ? tile.island : null
}

function crossesLand(world: World, from: Position, to: Position, island: IslandId): boolean {
  return traversableFraction(world, from, to,
    tile => tile.island === island && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') === 1
}

function closestVisible(
  world: World, origin: Position, island: IslandId, candidates: readonly (Animal | Human)[],
  radius: number, removed?: ReadonlySet<Animal | Human>,
): Animal | Human | undefined {
  let closest: Animal | Human | undefined
  let bestDistance = radius * radius
  for (const candidate of candidates) {
    if (removed?.has(candidate) || (candidate.kind === 'human' && candidate.health <= 0)) continue
    const distance = (origin.x - candidate.x) ** 2 + (origin.y - candidate.y) ** 2
    if (distance > bestDistance || !crossesLand(world, origin, candidate, island)) continue
    closest = candidate
    bestDistance = distance
  }
  return closest
}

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

/** Resolve wildlife for one fixed simulation step, independent of frame rate. */
export function updateWildlife(world: World, dt: number, random: Random): WildlifeBite[] {
  const bites: WildlifeBite[] = []
  if (!Number.isFinite(dt) || dt <= 0) return bites
  const captured = new Set<Animal | Human>()
  const wolves = world.animals.filter(animal => animal.kind === 'predator')
  const prey = world.animals.filter(animal => animal.kind === 'prey')
  const quarry = [...prey, ...world.humans]
  const threats = [...wolves, ...world.humans]

  for (const wolf of wolves) {
    const island = islandAt(world, wolf.x, wolf.y)
    if (!island) continue
    const motion = prepareMotion(wolf, dt, random)
    const target = closestVisible(world, wolf, island, quarry, WILDLIFE.wolfSight, captured)
    if (!target) {
      move(world, wolf, island, motion, wanderHeading(motion, random), dt * WILDLIFE.patrolSpeed)
      continue
    }
    const dx = target.x - wolf.x
    const dy = target.y - wolf.y
    if (!withinReach(world, wolf, target, island)) {
      move(world, wolf, island, motion, Math.atan2(dy, dx), Math.min(Math.hypot(dx, dy), dt * WILDLIFE.chaseSpeed))
    }
    if (motion.biteCooldown > 0 || !withinReach(world, wolf, target, island)) continue
    motion.biteCooldown = WILDLIFE.biteCooldown
    if (target.kind === 'human') {
      // Strength can withstand a lunge. A landed bite always carries the same force.
      if (random() >= 1 - WILDLIFE.maxDodgeChance * target.dna.strength) continue
      if (interceptBite(world, target)) {
        bites.push({ predatorId: wolf.id, humanId: target.id, damage: 0, intercepted: true })
        continue
      }
      const damage = Math.min(target.health, WILDLIFE.biteDamage)
      target.health -= damage
      bites.push({ predatorId: wolf.id, humanId: target.id, damage })
    } else {
      captured.add(target)
    }
  }

  for (const animal of prey) {
    if (captured.has(animal)) continue
    const island = islandAt(world, animal.x, animal.y)
    if (!island) continue
    const motion = prepareMotion(animal, dt, random)
    const threat = closestVisible(world, animal, island, threats, WILDLIFE.preySight)
    if (threat) {
      const dx = animal.x - threat.x
      const dy = animal.y - threat.y
      const heading = dx === 0 && dy === 0 ? motion.heading : Math.atan2(dy, dx)
      move(world, animal, island, motion, heading, dt * WILDLIFE.preyFleeSpeed)
    } else {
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
  return bites
}

/** Resolve an externally requested hunt against the current world, including range and terrain. */
export function tryHuntPrey(world: World, hunter: Human, target: Animal, random: Random): boolean {
  const human = world.humans.find(candidate => candidate.id === hunter.id)
  const preyIndex = world.animals.findIndex(candidate => candidate.id === target.id && candidate.kind === 'prey')
  if (!human || human.health <= 0 || preyIndex < 0) return false
  const island = islandAt(world, human.x, human.y)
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
