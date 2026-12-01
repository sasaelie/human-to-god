import type { SimulationEngine } from './SimulationEngine'

// At 20 Hz a slice can complete at most 40 fixed ticks, including a partial saved tick.
const maxSliceSeconds = 2

export interface TimelineProgress {
  ticks: number
  consumedWallMs: number
  remainingWallMs: number
}

function epochMs(value: number): number {
  const time = Math.floor(value)
  if (!Number.isSafeInteger(time) || time < 0) throw new RangeError('Horodatage du monde invalide.')
  return time
}

/** Tracks the wall time already consumed by this exact world and its saved engine clock. */
export class WorldTimeline {
  private cursor: number

  constructor(private readonly engine: SimulationEngine, simulatedThroughEpochMs: number) {
    this.cursor = epochMs(simulatedThroughEpochMs)
  }

  get simulatedThrough(): number {
    return this.cursor
  }

  remaining(targetWallMs: number): number {
    return Math.max(0, epochMs(targetWallMs) - this.cursor)
  }

  /** Account for wall time spent waiting or in a capacity-limited visible frame, without creating ticks. */
  holdUntil(targetWallMs: number): void {
    this.cursor = Math.max(this.cursor, epochMs(targetWallMs))
  }

  /** Repeated calls drain any absence. The caller yields between slices and owns speed changes. */
  advanceToward(targetWallMs: number, maxSimulatedSeconds = maxSliceSeconds): TimelineProgress {
    const remaining = this.remaining(targetWallMs)
    const budget = Math.min(maxSliceSeconds - this.engine.clock.remainder, maxSimulatedSeconds)
    if (!Number.isFinite(budget) || budget < 0) throw new RangeError('Budget de simulation invalide.')
    const speed = this.engine.speed
    // Use whole wall milliseconds even at ×3; repeatedly adding a rounded fractional epoch drifts.
    // A paused clock can consume its entire interval without touching the sub-tick remainder.
    const consumedWallMs = speed === 0 ? remaining : Math.min(remaining, Math.floor(budget * 1000 / speed))
    const ticks = speed !== 0 && consumedWallMs > 0 ? this.engine.advance(consumedWallMs / 1000) : 0
    this.cursor += consumedWallMs
    return { ticks, consumedWallMs, remainingWallMs: remaining - consumedWallMs }
  }
}
