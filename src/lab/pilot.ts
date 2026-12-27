import type { SimulationEngine } from '../engine/SimulationEngine'
import type { ProjectCase, ProjectMemoryHint } from '../engine/illumination/projectObservation'
import type { StrategyPort, StrategyResult } from '../engine/illumination/strategy'
import { measureQuestion, type LabError, type Request, type ResponseMessage } from './messages'
import { labCache, type Part } from './assets'

export interface LabPort {
  send(value: Request): void
  terminate(): void
}
export type OpenPort = (receive: (data: ResponseMessage) => void, failure: () => void) => LabPort
type Result = Omit<StrategyResult, 'status'> & {
  status: StrategyResult['status'] | 'pending'
  memories: readonly ProjectMemoryHint[]
  feedback?: string
}
interface State {
  phase: 'idle' | 'loading' | 'ready' | 'thinking' | 'stopped' | 'clearing' | 'cleared' | 'failed'
  mode: StrategyPort['mode']
  speed: number
  owner?: string
  percent: number
  consistent: number
  unstable: number
  applied: number
  declined: number
  late: number
  peakQuestionBytes: number
  error?: LabError
  failedPart?: Part
  latest?: Result
}
function idle(speed: number): State {
  return { phase: 'idle', speed, mode: 'observe', percent: 0, consistent: 0, unstable: 0, applied: 0, declined: 0, late: 0, peakQuestionBytes: 0 }
}

/** Lifetime is one game session, independent of which inspector happens to be open. */
export class SmolPilot {
  private state: State
  private readonly subscribers = new Set<() => void>()
  private connection?: LabPort
  private unsubscribe?: () => void
  private generation = 0
  private serial = 0
  private answer?: Parameters<StrategyPort['request']>[1]
  private consecutiveLate = 0
  private timer?: ReturnType<typeof setTimeout>

  constructor(private readonly game: SimulationEngine, private readonly open: OpenPort) {
    this.state = idle(game.speed)
  }

  subscribe = (fn: () => void) => {
    this.subscribers.add(fn)
    return () => { this.subscribers.delete(fn) }
  }
  snapshot = () => this.state
  private update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch, speed: this.game.speed }
    for (const fn of this.subscribers) fn()
  }
  private owner(id = this.state.owner) {
    return this.game.world.humans.find(p => p.id === id && p.health > 0 && p.illuminatedAtAge !== undefined)
  }
  private timeout(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.fail('timeout'), ms)
  }

  start(id: string, mode: StrategyPort['mode'] = 'observe') {
    if (!this.owner(id) || this.state.phase === 'clearing' || this.connection) return
    const generation = ++this.generation
    this.consecutiveLate = 0
    this.state = idle(this.game.speed)
    this.update({ phase: 'loading', owner: id, mode })
    try {
      this.connection = this.open(
        data => { if (this.generation === generation) this.receive(data) },
        () => { if (this.generation === generation) this.fail('runtime') })
      this.timeout(180_000)
      this.connection.send({ type: 'load' })
    } catch { this.fail('unavailable') }
  }

  private ask = (row: ProjectCase, answer: Parameters<StrategyPort['request']>[1]): boolean => {
    if (!this.connection || this.state.phase !== 'ready' || this.answer ||
        this.game.speed > 1 || row.id !== this.state.owner || !this.owner()) return false
    const size = measureQuestion(row.question)
    if (size === undefined) { this.fail('question'); return false }
    this.answer = answer
    // A single high-water mark, reset with the session. No log of queries or measurements.
    this.update({ phase: 'thinking', peakQuestionBytes: Math.max(size, this.state.peakQuestionBytes), latest: { at: row.at, local: row.selected,
      memories: row.question.memories ?? [], status: 'pending' } })
    this.timeout(45_000)
    try { this.connection.send({ type: 'evaluate', serial: ++this.serial, question: row.question }) }
    catch { this.fail('runtime'); return false }
    return true
  }

  private resolve = (result: StrategyResult) => {
    const { latest, consistent, unstable, declined, applied, late } = this.state
    if (!this.connection || !latest || latest.at !== result.at || latest.status !== 'pending') return
    const status = result.status
    this.update({
      latest: { ...latest, ...result },
      applied: applied + Number(status === 'applied'),
      consistent: consistent + Number(status === 'observed'),
      declined: declined + Number(status === 'declined' || status === 'abstain'),
      unstable: unstable + Number(status === 'abstain' || status === 'declined'),
      late: late + Number(status === 'expired'),
    })
    this.consecutiveLate = status === 'expired' ? this.consecutiveLate + 1 : 0
    if (this.consecutiveLate >= 3) this.fail('timeout')
  }

  private receive(data: ResponseMessage) {
    if (!this.owner()) { this.stop(); return }
    if (data.type === 'error') { this.fail(data.reason, data.part); return }
    if (this.state.phase === 'loading') {
      if (data.type === 'progress' && data.percent >= 0 && data.percent <= 100) {
        this.timeout(180_000)
        this.update({ percent: data.percent })
      } else if (data.type === 'ready') {
        clearTimeout(this.timer)
        try {
          this.unsubscribe = this.game.connectStrategy(this.state.owner!, {
            mode: this.state.mode, request: this.ask, resolve: this.resolve,
          })
        } catch { this.fail('unavailable'); return }
        this.update({ phase: 'ready', percent: 100 })
        if (this.game.speed === 0) this.game.prepareStrategy()
      }
      return
    }
    const answer = this.answer
    if (!answer || data.type !== 'scores' || this.state.phase !== 'thinking' || data.serial !== this.serial) return
    clearTimeout(this.timer)
    this.answer = undefined
    this.update({ phase: 'ready' })
    // An invalidated request is ignored by its ticket, even if a new question is already eligible.
    const proposed = answer(data.scores)
    const latest = this.snapshot().latest
    if (proposed && latest?.status === 'pending') this.update({ latest: { ...latest, proposed } })
  }

  checkOwner() {
    if (this.connection && !this.owner()) this.stop()
    else if (this.state.speed !== this.game.speed) this.update({})
  }

  private disconnect() {
    ++this.generation
    clearTimeout(this.timer)
    this.answer = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.connection?.terminate()
    this.connection = undefined
    if (this.state.latest?.status === 'pending') this.state = { ...this.state, latest: undefined }
  }

  stop = () => {
    this.disconnect()
    this.update({ phase: 'stopped' })
  }

  private fail(error: LabError, failedPart?: Part) {
    this.disconnect()
    this.update({ phase: 'failed', error, failedPart })
  }

  async clear(storage: Pick<CacheStorage, 'delete'> | undefined) {
    this.disconnect()
    this.state = idle(this.game.speed)
    this.update({ phase: 'clearing' })
    const generation = this.generation
    try {
      if (!storage) throw new Error('Cache unavailable')
      await Promise.all([storage.delete(labCache), storage.delete(labCache + '-worker')])
      if (generation === this.generation) this.update({ phase: 'cleared' })
    } catch { if (generation === this.generation) this.fail('cache') }
  }
}
