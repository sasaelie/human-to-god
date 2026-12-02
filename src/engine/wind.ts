import type { Position, World } from '../types/simulation'
import { weatherFrontAt } from './climate'

function frontAngle(seed: number, front: number): number {
  let bits = seed ^ Math.imul(front + 1, 0x9e3779b1)
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
  return ((bits ^ (bits >>> 13)) >>> 0) * (Math.PI * 2 / 0x100000000)
}

/** A unit vector pointing downwind in map coordinates. Turns between fronts follow the shorter arc. */
export function windDirectionAt(seed: number, seconds: number, calendar?: World['calendar']): Position {
  const phase = weatherFrontAt(seconds, calendar) / 2
  const front = Math.floor(phase), fraction = phase - front
  const angle = frontAngle(seed, front)
  const difference = frontAngle(seed, front + 1) - angle
  const turn = Math.atan2(Math.sin(difference), Math.cos(difference))
  const blended = angle + turn * fraction * fraction * (3 - 2 * fraction)
  return { x: Math.cos(blended), y: Math.sin(blended) }
}
