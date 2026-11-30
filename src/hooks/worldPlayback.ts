import type { SimulationEngine } from '../engine/SimulationEngine'
import { WorldTimeline } from '../engine/worldTimeline'

export interface CatchUpProgress {
  totalSeconds: number
  remainingSeconds: number
}

export interface ReturnSummary {
  seconds: number
  populationBefore: number
  populationAfter: number
}

interface PlaybackEvents {
  frame(): void
  progress(progress: CatchUpProgress): void
  caughtUp(summary: ReturnSummary): void
}

/** One foreground driver and one persisted cursor for both live play and replay. */
export class WorldPlayback {
  readonly timeline: WorldTimeline
  private active = false
  private frameId?: number
  private absence?: { start: number; population: number }
  private lastReportAt = 0
  private sliceSeconds = 0.2
  private lastClockSample?: { epoch: number; monotonic: number }

  constructor(
    private readonly engine: SimulationEngine,
    through: number,
    private readonly events: PlaybackEvents,
  ) {
    this.timeline = new WorldTimeline(engine, through)
  }

  private now(): number {
    const wall = Date.now()
    const monotonic = performance.now()
    const last = this.lastClockSample
    // Keep foreground time moving if the device clock is set back. The persisted
    // cursor is a high-water mark, so reopening cannot replay that interval again.
    const epoch =
      last && wall < last.epoch
        ? last.epoch + Math.max(0, monotonic - last.monotonic)
        : Math.max(wall, this.timeline.simulatedThrough)
    this.lastClockSample = { epoch, monotonic }
    return Math.floor(epoch)
  }

  start() {
    this.active = true
    if (this.engine.speed === 0) {
      this.timeline.advanceToward(this.now())
    } else {
      if (this.absence) this.report(this.now())
      else this.detectAbsence(this.now())
      this.schedule()
    }
  }

  stop() {
    this.active = false
    this.lastClockSample = undefined
    if (this.frameId !== undefined) window.cancelAnimationFrame(this.frameId)
    this.frameId = undefined
  }

  /** Commands must apply at the present time, after all ticks at the old speed. */
  settleForInput(): boolean {
    if (!this.active || this.absence) return false
    const now = this.now()
    if (this.detectAbsence(now)) {
      this.schedule()
      return false
    }
    this.process(now)
    this.schedule()
    return !this.absence
  }

  private schedule() {
    if (this.active && this.engine.speed !== 0 && this.frameId === undefined) {
      this.frameId = window.requestAnimationFrame(this.animate)
    }
  }

  private readonly animate = () => {
    this.frameId = undefined
    if (!this.active) return
    const now = this.now()
    // Give the progress screen a paint before processing a long absence.
    if (!this.detectAbsence(now)) this.process(now)
    this.schedule()
  }

  private detectAbsence(now: number): boolean {
    if (this.absence || this.engine.speed === 0 || this.timeline.remaining(now) < 1000) return false
    this.beginAbsence(now)
    return true
  }

  private beginAbsence(now: number) {
    this.absence = {
      start: this.timeline.simulatedThrough,
      population: this.engine.world.humans.length,
    }
    this.report(now)
  }

  private report(now: number) {
    if (!this.absence) return
    this.events.progress({
      totalSeconds: (now - this.absence.start) / 1000,
      remainingSeconds: this.timeline.remaining(now) / 1000,
    })
    this.lastReportAt = performance.now()
  }

  private process(now: number) {
    const deadline = performance.now() + 7
    let ticks = 0
    let remaining = this.timeline.remaining(now)
    // The frame budget keeps buttons responsive. The slice count also bounds work
    // on platforms that deliberately coarsen performance.now().
    for (let batch = 0; remaining > 0 && batch < 512; batch++) {
      const started = performance.now()
      const step = this.timeline.advanceToward(now, this.sliceSeconds)
      ticks += step.ticks
      remaining = step.remainingWallMs
      if (!remaining) break
      const finished = performance.now()
      this.sliceSeconds = Math.max(
        0.05,
        Math.min(2, (this.sliceSeconds * 2) / Math.max(0.5, finished - started)),
      )
      if (finished >= deadline) break
    }
    if (remaining > 0) {
      if (!this.absence) this.beginAbsence(now)
      else if (performance.now() - this.lastReportAt >= 150) this.report(now)
      return
    }
    if (this.absence) {
      const { start, population } = this.absence
      this.absence = undefined
      this.events.caughtUp({
        seconds: Math.max(0, (now - start) / 1000),
        populationBefore: population,
        populationAfter: this.engine.world.humans.length,
      })
    }
    if (ticks > 0) this.events.frame()
  }
}
