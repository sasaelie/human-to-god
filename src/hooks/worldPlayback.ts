import type { SimulationEngine } from '../engine/SimulationEngine'
import { TICK_SECONDS } from '../engine/constants'
import { WorldTimeline } from '../engine/worldTimeline'

const turnBudgetMs = 7
const maxBatchTicks = 4
const maxTurnTicks = 64
const maxBatchesPerTurn = 32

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
  private absence?: { timeline: WorldTimeline; duration: number; population: number }
  private lastReportAt = 0
  private tickCostMs?: number
  private lastClockSample?: { epoch: number; monotonic: number }

  constructor(
    private readonly engine: SimulationEngine,
    through: number,
    private readonly events: PlaybackEvents,
    private pendingReplayMs = 0,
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
    if (!wasActive || this.engine.speed === 0) this.timeline.holdUntil(this.now())
    this.schedule()
  }

  get remainingReplayMs(): number {
    return this.absence?.timeline.remaining(this.absence.duration) ?? this.pendingReplayMs
  }

  get pendingAbsence() {
    return this.pendingReplayMs ? { seconds: this.pendingReplayMs / 1000, speed: this.engine.resumeSpeed } : null
  }

  /** Only a legacy balance explicitly accepted by the player may advance off-screen time. */
  resolveAbsence(replay: boolean): boolean {
    if (!this.active || !this.pendingReplayMs) return false
    const duration = this.pendingReplayMs
    this.pendingReplayMs = 0
    this.timeline.holdUntil(this.now())
    if (replay) {
      this.absence = { timeline: new WorldTimeline(this.engine, 0), duration, population: this.engine.world.humans.length }
      this.engine.setSpeed(this.engine.resumeSpeed)
      this.report()
      this.schedule()
    } else this.engine.setSpeed(0)
    return true
  }

  get checkpointThrough(): number {
    return this.active && this.absence ? this.now() : this.timeline.simulatedThrough
  }

  stop() {
    if (this.absence) this.pendingReplayMs = this.remainingReplayMs
    this.absence = undefined
    this.engine.setSpeed(0)
    if (this.active) this.timeline.holdUntil(this.now())
    this.active = false
    this.lastClockSample = undefined
    this.cancelWork()
  }

  /** Keep completed ticks and explicitly pause the rest of the absence at the player's request. */
  playNowPaused(): boolean {
    if (!this.active || !this.absence) return false
    this.cancelWork()
    this.engine.setSpeed(0)
    this.timeline.holdUntil(this.now())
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

  /** Commands operate on the visible island, including while its clock is paused. */
  settleForInput(): boolean {
    if (!this.active || this.absence || this.pendingReplayMs) return false
    this.process(this.now())
    this.schedule()
    return !this.absence
  }

  private schedule(replaying = false) {
    if (!this.active || this.engine.speed === 0 || this.pendingReplayMs || this.frameId !== undefined || this.taskPending) return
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
    this.process(this.absence?.duration ?? this.now())
    this.schedule(true)
  }

  private report() {
    if (!this.absence) return
    this.events.progress({
      totalSeconds: this.absence.duration / 1000,
      remainingSeconds: this.remainingReplayMs / 1000,
    })
    this.lastReportAt = performance.now()
  }

  private process(now: number) {
    const deadline = performance.now() + turnBudgetMs
    let ticks = 0
    const timeline = this.absence?.timeline ?? this.timeline
    let remaining = timeline.remaining(now)
    // A single fixed tick is indivisible. Limit each synchronous batch even
    // when old timings or the current timer resolution underestimate its cost.
    for (let batch = 0; remaining > 0 && ticks < maxTurnTicks && batch < maxBatchesPerTurn; batch++) {
      const started = performance.now()
      const availableMs = deadline - started
      if (batch > 0 && availableMs < (this.tickCostMs ?? 0)) break
      const batchTicks = this.tickCostMs === undefined ? 1 :
        Math.min(maxBatchTicks, maxTurnTicks - ticks, Math.max(1, Math.floor(availableMs / this.tickCostMs)))
      const step = timeline.advanceToward(now, batchTicks * TICK_SECONDS)
      ticks += step.ticks
      remaining = step.remainingWallMs
      if (step.ticks > 0) {
        const costPerTick = (performance.now() - started) / step.ticks
        this.tickCostMs = Math.max(0.05, costPerTick, (this.tickCostMs ?? 0) * 0.75)
      }
    }
    if (this.absence) {
      if (remaining > 0) {
        if (performance.now() - this.lastReportAt >= 150) this.report()
        return
      }
      const { duration, population } = this.absence
      this.cancelWork()
      this.absence = undefined
      this.engine.setSpeed(0)
      this.timeline.holdUntil(this.now())
      this.events.caughtUp({
        seconds: duration / 1000,
        populationBefore: population,
        populationAfter: this.engine.world.humans.length,
      })
    } else if (remaining > 0) this.timeline.holdUntil(now)
    if (ticks > 0) this.events.frame()
  }
}
