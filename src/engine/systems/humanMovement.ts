import type { Human, Position, World } from '../../types/simulation'
import { canEnterHut } from '../illumination/huts'
import { aboardCanoe } from '../illumination/canoes'
import { canEnterCave, settleCaveOccupant } from '../caves'
import { PHYSIOLOGY } from '../constants'
import { effectiveSpeed } from '../humanLife'
import { traversableFraction } from '../terrainMovement'
import { recordWalk } from '../actionOutcome'

/** Distance expressed in seconds at the walker's ordinary speed, and its inverse. */
export function normalSpeedTime(seconds: number, slowRemaining: number): number {
  const slowTime = Math.min(seconds, Math.max(0, slowRemaining))
  return (seconds - slowTime) + slowTime * PHYSIOLOGY.toxicSpeedMultiplier
}

export function walkTime(normalSeconds: number, slowRemaining: number): number {
  if (slowRemaining <= 0) return normalSeconds
  const slowedStride = slowRemaining * PHYSIOLOGY.toxicSpeedMultiplier
  return normalSeconds <= slowedStride ? normalSeconds / PHYSIOLOGY.toxicSpeedMultiplier :
    slowRemaining + (normalSeconds - slowedStride)
}

/** Resolve a supplied direction and return the time spent walking before arrival or obstruction. */
export function moveHuman(world: World, human: Human, direction: Position, dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0 || human.health <= 0 || human.activity === 'sleeping' || aboardCanoe(world, human.id)) return 0
  const magnitude = Math.hypot(direction.x, direction.y)
  if (!Number.isFinite(magnitude) || magnitude === 0) return 0

  const speed = PHYSIOLOGY.walkSpeed * effectiveSpeed(human)
  const stride = speed * normalSpeedTime(dt, human.slowRemaining)
  const remaining = human.moveWaypoint ? Math.hypot(human.moveWaypoint.x - human.x, human.moveWaypoint.y - human.y) : Infinity
  if (remaining < 1e-8 || stride <= 0) {
    recordWalk(human, remaining < 1e-8 ? 'arrived' : 'blocked')
    return 0
  }
  const distance = Math.min(stride, remaining)
  const dx = (direction.x / magnitude) * distance
  const dy = (direction.y / magnitude) * distance
  const destination = { x: human.x + dx, y: human.y + dy }
  const fraction = traversableFraction(world, human, destination)
  if (fraction === 0) {
    recordWalk(human, 'blocked')
    return 0
  }
  const next = { x: human.x + dx * fraction, y: human.y + dy * fraction }
  if (!canEnterCave(world, human, next) || !canEnterHut(world, human, next)) {
    recordWalk(human, 'blocked')
    return 0
  }
  human.x = next.x
  human.y = next.y
  settleCaveOccupant(world, human)
  recordWalk(human, fraction < 1 ? 'blocked' : distance === remaining ? 'arrived' : 'walking', distance * fraction)
  if (fraction === 1 && distance === stride) return dt
  // The slowed part comes first. Distance / average speed is wrong if the body stops before recovery.
  return Math.min(dt, walkTime(distance * fraction / speed, human.slowRemaining))
}
