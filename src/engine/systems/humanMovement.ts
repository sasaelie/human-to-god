import type { Human, Position, World } from '../../types/simulation'
import { canEnterHut } from '../illumination/huts'
import { aboardCanoe } from '../illumination/canoes'
import { canEnterCave, settleCaveOccupant } from '../caves'
import { PHYSIOLOGY } from '../constants'
import { effectiveSpeed } from '../humanLife'
import { traversableFraction } from '../terrainMovement'

/** Resolve a supplied direction; physiology owns the slow timer and chooses no destination. */
export function moveHuman(world: World, human: Human, direction: Position, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0 || human.health <= 0 || human.activity === 'sleeping' || aboardCanoe(world, human.id)) return
  const magnitude = Math.hypot(direction.x, direction.y)
  if (!Number.isFinite(magnitude) || magnitude === 0) return

  const slowTime = Math.min(dt, Math.max(0, human.slowRemaining))
  const equivalentTime = (dt - slowTime) + slowTime * PHYSIOLOGY.toxicSpeedMultiplier
  const stride = PHYSIOLOGY.walkSpeed * effectiveSpeed(human) * equivalentTime
  const remaining = human.moveWaypoint ? Math.hypot(human.moveWaypoint.x - human.x, human.moveWaypoint.y - human.y) : Infinity
  if (remaining < 1e-8) return
  const distance = Math.min(stride, remaining)
  const dx = (direction.x / magnitude) * distance
  const dy = (direction.y / magnitude) * distance
  const destination = { x: human.x + dx, y: human.y + dy }
  const fraction = traversableFraction(world, human, destination)
  if (fraction === 0) return
  const next = { x: human.x + dx * fraction, y: human.y + dy * fraction }
  if (!canEnterCave(world, human, next) || !canEnterHut(world, human, next)) return
  human.x = next.x
  human.y = next.y
  settleCaveOccupant(world, human)
}
