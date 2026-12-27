import type { Animal, Human, World } from '../types/simulation'
import { applyIntervalInjury, injuryBetween, type ContinuousInjury, type LifeInjuries, type TimedInjury } from './bodyHealth'
import { positionAt, type BodyPath } from './bodyMotion'
import { recordBurn } from './flameContact'
import { leaveRemains } from './remains'
import { ageAfter } from './time'

type Body = Human | Animal
interface Exposure {
  path: BodyPath
  age: number
  oldAt: number
  doses: readonly ContinuousInjury[]
  flames: readonly TimedInjury[]
  settled: number
}

/** Every bodily dose in this interval is settled up to the next physical impact. */
export class LifeStep {
  private readonly exposures = new Map<Body, Exposure>()
  private readonly deaths = new Set<Body>()

  constructor(private readonly world: World, private readonly duration: number) {}

  add(body: Body, life: LifeInjuries | undefined, path: BodyPath,
    flame?: { doses: readonly TimedInjury[] }): void {
    if (!flame && !life?.doses.length && (life?.oldAt ?? Infinity) > this.duration) return
    const flames = flame?.doses ?? []
    this.exposures.set(body, {
      path, age: life?.age ?? body.age ?? 0, oldAt: life?.oldAt ?? Infinity,
      doses: life?.doses.length ? [...flames, ...life.doses] : flames,
      flames, settled: 0,
    })
  }

  settle(body: Body, until: number): void {
    const exposure = this.exposures.get(body)
    if (!exposure || (body.health ?? 100) <= 0) return
    const { settled, oldAt } = exposure
    const impact = injuryBetween(exposure.doses, body.health ?? 100, settled, Math.min(until, oldAt))
    applyIntervalInjury(body, exposure.doses, impact, settled)
    exposure.settled = impact.at
    const burn = exposure.flames.reduce((sum, dose) => sum + dose.doseAt(impact.at) - dose.doseAt(settled), 0)
    const flame = burn > 0 && exposure.flames.find(dose => dose.end > settled && dose.start < impact.at)
    if (flame) {
      const after = (Math.min(impact.at, flame.end) + Math.max(settled, flame.start)) / 2
      recordBurn(this.world, body, burn, positionAt(exposure.path, after), this.world.elapsedSeconds + after)
    }
    if ((body.health ?? 100) > 0 && exposure.settled >= oldAt) body.health = 0
    if (body.health !== 0) return
    Object.assign(body, positionAt(exposure.path, impact.at))
    body.age = ageAfter(exposure.age, impact.at)
    const cause = impact.cause ?? 'de vieillesse'
    if (body.kind === 'human') body.fatalInjury = cause
    leaveRemains(this.world, body, cause, this.world.elapsedSeconds + impact.at)
    this.deaths.add(body)
  }

  finish(): void {
    for (const body of this.exposures.keys()) this.settle(body, this.duration)
    if (!this.deaths.size) return
    this.world.humans = this.world.humans.filter(body => !this.deaths.has(body))
    this.world.animals = this.world.animals.filter(body => !this.deaths.has(body))
  }
}
