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
  private replayTasks?: MessageChannel
  private taskPending = false
  private lastAnimationFrameAt = 0
  private absence?: { start: number; target: number; population: number; reported: boolean }
  private lastReportAt = 0
  private sliceSeconds = 0.05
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
    const wasActive = this.active
    this.active = true
    const now = this.now()
    if (this.engine.speed === 0) {
      this.timeline.holdUntil(now)
    } else {
      if (!wasActive && this.absence) {
        this.absence.target = Math.max(this.absence.target, now)
        if (this.absence.reported || this.timeline.remaining(now) >= 1_000) this.report()
      } else if (!wasActive && this.timeline.remaining(now) > 0) {
        this.absence = { start: this.timeline.simulatedThrough, target: now,
          population: this.engine.world.humans.length, reported: false }
        this.lastReportAt = performance.now()
        if (this.timeline.remaining(now) >= 1_000) this.report()
      }
      this.schedule()
    }
  }

  /** While the progress screen is open its calculation time is paused, including at a checkpoint. */
  get checkpointThrough(): number {
    if (!this.absence || !this.active) return this.timeline.simulatedThrough
    return this.timeline.simulatedThrough + Math.max(0, this.now() - this.absence.target)
  }

  stop() {
    if (this.absence && this.active) {
      const checkpoint = this.checkpointThrough
      const waiting = checkpoint - this.timeline.simulatedThrough
      this.timeline.holdUntil(checkpoint)
      this.absence.start += waiting
      this.absence.target += waiting
    }
    this.active = false
    this.lastClockSample = undefined
    this.cancelWork()
  }

  /** Keep completed ticks and explicitly pause the rest of the absence at the player's request. */
  playNowPaused(): boolean {
    if (!this.active || !this.absence) return false
    this.cancelWork()
    this.engine.setSpeed(0)
    this.timeline.advanceToward(this.now())
    this.absence = undefined
    return true
  }

  private cancelWork() {
    if (this.frameId !== undefined) window.cancelAnimationFrame(this.frameId)
    this.frameId = undefined
    this.replayTasks?.port1.close()
    this.replayTasks?.port2.close()
    this.replayTasks = undefined
    this.taskPending = false
  }

  /** Finish an exact short absence or settle this visible frame before applying a command. */
  settleForInput(): boolean {
    if (!this.active || this.absence?.reported) return false
    if (this.absence) {
      this.process(this.absence.target)
      if (this.absence) return false
    }
    this.process(this.now())
    this.schedule()
    return !this.absence
  }

  private schedule(replaying = false) {
    if (!this.active || this.engine.speed === 0 || this.frameId !== undefined || this.taskPending) return
    if (replaying && this.absence && performance.now() - this.lastAnimationFrameAt < 32) {
      // The map is hidden. Yield between short tasks so input and paint can run,
      // without waiting for another refresh interval for every batch of ticks.
      if (!this.replayTasks) {
        const channel = new MessageChannel()
        this.replayTasks = channel
        channel.port1.onmessage = () => {
          if (this.replayTasks !== channel) return
          this.taskPending = false
          this.runTurn()
        }
      }
      this.taskPending = true
      this.replayTasks.port2.postMessage(null)
    } else this.frameId = window.requestAnimationFrame(this.animate)
  }

  private readonly animate = () => {
    this.frameId = undefined
    this.lastAnimationFrameAt = performance.now()
    this.runTurn()
  }

  private runTurn() {
    if (!this.active) return
    this.process(this.absence?.target ?? this.now())
    this.schedule(true)
  }

  private report() {
    if (!this.absence) return
    this.absence.reported = true
    this.events.progress({
      totalSeconds: (this.absence.target - this.absence.start) / 1000,
      remainingSeconds: this.timeline.remaining(this.absence.target) / 1000,
    })
    this.lastReportAt = performance.now()
  }

  private process(now: number) {
    const deadline = performance.now() + 7
    let ticks = 0
    let remaining = this.timeline.remaining(now)
    // The frame budget keeps buttons responsive. The slice count also bounds work
    // on platforms that deliberately coarsen performance.now().
    for (let batch = 0; remaining > 0 && ticks < 64 && batch < 32; batch++) {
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
    if (this.absence) {
      if (remaining > 0) {
        if (performance.now() - this.lastReportAt >= 150) this.report()
        return
      }
      const { start, target, population, reported } = this.absence
      this.cancelWork()
      this.absence = undefined
      this.timeline.holdUntil(this.now())
      if (reported) this.events.caughtUp({
        seconds: (target - start) / 1000,
        populationBefore: population,
        populationAfter: this.engine.world.humans.length,
      })
    } else if (remaining > 0) this.timeline.holdUntil(now)
    if (ticks > 0) this.events.frame()
  }
}
