import type { Human, Position, World } from '../../types/simulation'
import { maxRefuges, sameRefuge, thermalStopRadius, type RefugeMemory } from '../brain/refugeMemory'
import { caveAt } from '../caves'
import { DECISION_SECONDS } from '../constants'
import { coverAt, hazardAtRefuge, restHorizon, thermalInterval, THERMAL_STRAIN_DAMAGE } from '../exposure'
import { nearHearth } from '../hearth'
import { hutAt } from '../hutStructure'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from './perceptionIndex'

function shelter(world: World, spot: Position): RefugeMemory['kind'] | undefined {
  if (nearHearth(world, spot)) return 'hearth'
  if (caveAt(world, spot.x, spot.y)) return 'cave'
  if (hutAt(world, spot)) return 'hut'
  if (coverAt(world, spot.x, spot.y) >= 0.35) return 'cover'
}

/** Only re-check what can be seen. Temporary danger does not erase the experience.
 * A new roof or a relit hearth is not evidence that the old benefit is unchanged. */
export function revisitRefuges(world: World, human: Human): void {
  for (const place of human.refuges ?? []) {
    if (Math.hypot(place.x - human.x, place.y - human.y) > SIGHT_RADIUS || !canSeeAcrossRelief(world, human, place)) continue
    const issue = hazardAtRefuge(world, human, place) ?? (shelter(world, place) !== place.kind ? 'gone' : undefined)
    if (issue && issue !== place.issue) {
      if (!place.issue) place.confidence *= 0.65
      place.issue = issue
    } else if (!issue && place.issue !== 'worse') delete place.issue
  }
}

/** A first improvement is not evidence that the site remains sufficient.
 * The body has spent a decision interval waiting, with no other recorded
 * action. Extrapolate only its own measured improvement over a short stop.
 * Erase the local expectation of relief, not the memory of the shelter. */
export function assessThermalPause(world: World, human: Human, previous: number, current: number): boolean {
  const load = Math.abs(current)
  if (human.activity !== 'idle' || human.lastAction || load <= THERMAL_STRAIN_DAMAGE ||
      human.thought && world.elapsedSeconds - human.thought.at < DECISION_SECONDS - 1e-8 ||
      Math.abs(previous) <= THERMAL_STRAIN_DAMAGE || current * previous <= 0 ||
      load + (load - Math.abs(previous)) * restHorizon / DECISION_SECONDS <= THERMAL_STRAIN_DAMAGE) return false
  const against = current < 0 ? 'cold' : 'heat'
  const relief = current < 0 ? 'coldRelief' : 'heatRelief'
  let revised = false
  for (const place of human.refuges ?? []) {
    if (place.against !== against || place.issue || !sameRefuge(place, human) || shelter(world, human) !== place.kind) continue
    place.confidence *= 0.5
    place.issue = 'worse'
    revised = true
  }
  for (let i = human.spatialMemory.length - 1; i >= 0; i--) {
    const place = human.spatialMemory[i]
    if (place.kind === relief && Math.hypot(place.x - human.x, place.y - human.y) < thermalStopRadius) {
      human.spatialMemory.splice(i, 1)
      revised = true
    }
  }
  return revised
}

/** A physical change at this position must precede the first positive memory.
 * Clothes are assessed separately. No innate catalogue of safe shelters. */
export function experienceRefuge(world: World, human: Human, previous: number, current: number, air: number): void {
  if (hazardAtRefuge(world, human, human)) return
  const kind = shelter(world, human)
  if (!kind) return
  const against = previous < 0 ? 'cold' : 'heat'
  const memories = human.refuges ?? []
  const index = memories.findIndex(m => m.kind === kind && m.against === against && sameRefuge(m, human))
  const old = memories[index]
  const relief = Math.abs(previous) - Math.abs(current)
  if (relief < 0) {
    if (old && old.issue !== 'worse') {
      old.confidence *= 0.5
      old.issue = 'worse'
    }
    return
  }
  if (old && world.elapsedSeconds - old.at < DECISION_SECONDS) return
  const change = 1 - thermalInterval(0, 0, DECISION_SECONDS).decay
  const estimate = Math.max(-100, Math.min(100, previous + (current - previous) / change))
  const memory: RefugeMemory = {
    x: human.x, y: human.y, at: world.elapsedSeconds, kind, against, air,
    confidence: Math.min(1, (old?.confidence ?? 0.25) + Math.min(0.35, relief / 20)),
    equilibrium: old ? old.equilibrium * 0.4 + estimate * 0.6 : estimate, relief,
    ...(old?.restedAt !== undefined && { restedAt: old.restedAt }),
  }
  if (old) memories.splice(index, 1)
  memories.unshift(memory)
  if (memories.length > maxRefuges) memories.length = maxRefuges
  human.refuges = memories
}
