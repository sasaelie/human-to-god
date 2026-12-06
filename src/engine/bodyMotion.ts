import type { Human, Position } from '../types/simulation'
import { normalSpeedTime } from './systems/humanMovement'

export interface TravelClock {
  stopsAt: number
  slowUntil: number
  normalTime: number
}

export interface BodyPath {
  from: Position
  to: Position
  clock: TravelClock
}

export function travelClock(dt: number, human?: Human, walks?: ReadonlyMap<Human, number>): TravelClock {
  return clockForWalk(dt, human && walks?.get(human), human?.slowRemaining ?? 0)
}

export function clockForWalk(dt: number, walked: number | undefined, slowRemaining: number): TravelClock {
  // Canoes and wildlife use the whole supplied motion interval.
  const stopsAt = walked ?? dt
  const slowUntil = walked ? Math.min(walked, slowRemaining) : 0
  return { stopsAt, slowUntil, normalTime: normalSpeedTime(stopsAt, slowUntil) }
}

export function fractionAt(travel: TravelClock, at: number): number {
  return at >= travel.stopsAt ? 1 : normalSpeedTime(at, travel.slowUntil) / travel.normalTime
}

export function positionAt(path: BodyPath, at: number): Position {
  const part = fractionAt(path.clock, at)
  return { x: path.from.x + (path.to.x - path.from.x) * part, y: path.from.y + (path.to.y - path.from.y) * part }
}

/** Proportion of a linear relative-motion interval spent within the given radius. */
export function proximityWindow(x: number, y: number, dx: number, dy: number, radius: number): [number, number] | undefined {
  const a = dx * dx + dy * dy, c = x * x + y * y - radius ** 2
  if (!a) return c <= 0 ? [0, 1] : undefined
  const b = x * dx + y * dy, determinant = b * b - a * c
  if (determinant < 0) return
  const half = Math.sqrt(determinant)
  const enter = Math.max(0, (-b - half) / a), leave = Math.min(1, (-b + half) / a)
  if (enter <= leave) return [enter, leave]
}

/** Return the first common time, including turns from slow to normal pace and any stops. */
export function firstContact(first: BodyPath, second: BodyPath, radius: number, from: number, until: number): number | undefined {
  const boundaries = [first.clock.slowUntil, first.clock.stopsAt, second.clock.slowUntil, second.clock.stopsAt]
    .filter(time => time > from && time < until).sort((a, b) => a - b)
  boundaries.push(until)
  let firstStart = positionAt(first, from), secondStart = positionAt(second, from)
  for (const to of boundaries) {
    const firstEnd = positionAt(first, to), secondEnd = positionAt(second, to)
    const x = firstStart.x - secondStart.x, y = firstStart.y - secondStart.y
    const interval = proximityWindow(x, y, firstEnd.x - secondEnd.x - x, firstEnd.y - secondEnd.y - y, radius)
    if (interval) return from + (to - from) * interval[0]
    from = to
    firstStart = firstEnd
    secondStart = secondEnd
  }
}
