import type { SimulationEngine } from '../engine/SimulationEngine'
import type { MeasuredChoice } from '../engine/illumination/projectObservation'
import type { Pursuit } from '../engine/illumination/mind'
import type { LabError, Request, ResponseMessage } from './messages'
import { consistent } from './choice'
import { labCache } from './assets'

export interface LabPort {
  send(value: Request): void
  terminate(): void
}
export type OpenPort = (receive: (data: ResponseMessage) => void, failure: () => void) => LabPort
type Result = { at: number; local: Pursuit; proposed?: Pursuit; feedback?: string }
interface State {
  phase: 'idle' | 'loading' | 'ready' | 'thinking' | 'stopped' | 'clearing' | 'cleared' | 'failed'
  owner?: string
  percent: number
  consistent: number
  unstable: number
  late: number
  error?: LabError
  latest?: Result
}
const idle: State = { phase: 'idle', percent: 0, consistent: 0, unstable: 0, late: 0 }
const validVote = (x: unknown) => x === 0 || x === 1 || x === null

/** Lifetime is one game session, independent of which inspector happens to be open. */
export class SmolPilot {
  private state = idle
  private readonly subscribers = new Set<() => void>()
  private connection?: LabPort
  private unsubscribe?: () => void
  private generation = 0
  private serial = 0
  private pending?: MeasuredChoice
  private nextAt = 0
  private consecutiveLate = 0
  private timer?: ReturnType<typeof setTimeout>

  constructor(private readonly game: SimulationEngine, private readonly open: OpenPort) {}

  subscribe = (fn: () => void) => {
    this.subscribers.add(fn)
    return () => { this.subscribers.delete(fn) }
  }
  snapshot = () => this.state
  private update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    for (const fn of this.subscribers) fn()
  }
  private owner(id = this.state.owner) {
    return this.game.world.humans.find(p => p.id === id && p.health > 0 && p.illuminatedAtAge !== undefined)
  }
  private timeout(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.fail('timeout'), ms)
  }

  start(id: string) {
    if (!this.owner(id) || this.state.phase === 'clearing' || this.connection) return
    const generation = ++this.generation
    this.nextAt = 0
    this.consecutiveLate = 0
    this.state = idle
    this.update({ phase: 'loading', owner: id })
    try {
      this.connection = this.open(
        data => { if (this.generation === generation) this.receive(data) },
        () => { if (this.generation === generation) this.fail('runtime') })
      this.timeout(180_000)
      this.connection.send({ type: 'load' })
    } catch { this.fail('unavailable') }
  }

  private accepts(row: MeasuredChoice) {
    const person = this.owner()
    return person && row.id === person.id && this.game.world.elapsedSeconds - row.at <= 6 &&
      person.illuminationMind?.occupation?.focus === row.selected && !person.illuminationMind.suspended &&
      person.health >= 40 && person.hunger < 90 && (person.thirst ?? 0) < 90
  }

  private compare = (row: MeasuredChoice) => {
    if (!this.connection || this.state.phase !== 'ready' || this.pending || this.game.speed !== 1 ||
        row.at < this.nextAt || !this.accepts(row)) return
    this.pending = row
    this.nextAt = row.at + 12
    this.update({ phase: 'thinking' })
    this.timeout(45_000)
    try { this.connection.send({ type: 'compare', serial: ++this.serial, question: row.question }) }
    catch { this.fail('runtime') }
  }

  private receive(data: ResponseMessage) {
    if (!this.owner()) { this.stop(); return }
    if (data.type === 'error') { this.fail(data.reason); return }
    if (this.state.phase === 'loading') {
      if (data.type === 'progress' && data.percent >= 0 && data.percent <= 100) {
        this.timeout(180_000)
        this.update({ percent: data.percent })
      } else if (data.type === 'ready') {
        clearTimeout(this.timer)
        this.unsubscribe = this.game.observeProjects(this.state.owner!, this.compare)
        this.update({ phase: 'ready', percent: 100 })
      }
      return
    }
    const row = this.pending
    if (!row || data.type !== 'votes' || this.state.phase !== 'thinking' || data.serial !== this.serial) return
    clearTimeout(this.timer)
    this.pending = undefined
    if (!this.accepts(row) || this.game.speed > 1) {
      this.update({ phase: 'ready', late: this.state.late + 1 })
      if (++this.consecutiveLate >= 3) this.fail('timeout')
      return
    }
    this.consecutiveLate = 0
    const slot = validVote(data.first) && validVote(data.reverse) ? consistent(data.first, data.reverse) : null
    const latest = { at: row.at, local: row.selected, feedback: row.feedback,
      proposed: slot === null ? undefined : row.question.options[slot].pursuit }
    this.update({ phase: 'ready', latest, consistent: this.state.consistent + Number(slot !== null),
      unstable: this.state.unstable + Number(slot === null) })
  }

  checkOwner() {
    if (this.connection && !this.owner()) this.stop()
  }

  private disconnect() {
    ++this.generation
    clearTimeout(this.timer)
    this.pending = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.connection?.terminate()
    this.connection = undefined
  }

  stop = () => {
    this.disconnect()
    this.update({ phase: 'stopped' })
  }

  private fail(error: LabError) {
    this.disconnect()
    this.update({ phase: 'failed', error })
  }

  async clear(storage: Pick<CacheStorage, 'delete'> | undefined) {
    this.disconnect()
    this.state = idle
    this.update({ phase: 'clearing' })
    const generation = this.generation
    try {
      if (!storage) throw new Error('Cache unavailable')
      await Promise.all([storage.delete(labCache), storage.delete(labCache + '-worker')])
      if (generation === this.generation) this.update({ phase: 'cleared' })
    } catch { if (generation === this.generation) this.fail('cache') }
  }
}
