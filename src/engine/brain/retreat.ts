import type { Human, Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception, PerceivedEntity } from './AgentBrain'
import { headsIntoBlock, recentBlockedDirection } from '../actionOutcome'
import { CONTACT_LIMIT, DECISION_SECONDS } from '../constants'
import { dangerEvidence, dangerPressure } from './perceivedDanger'

/** One comparison, retained only across successive attempts against the same
 * visible pursuer. It never contains an off-screen animal's current position. */
export interface RetreatTrial extends Position {
  id: string
  at: number
  direction: Position
  range: number
  failures: number
  referenceRate?: number
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)

export function assessRetreat(human: Human, nearby: readonly PerceivedEntity[], now: number) {
  const prior = human.retreat
  if (!prior || now <= prior.at || now - prior.at > 2 * DECISION_SECONDS) return
  const pursuer = nearby.find(entity => entity.id === prior.id && entity.kind === 'predator')
  if (!pursuer || pursuer.directPathBlocked) return
  const gain = distance(human, pursuer) - prior.range
  // Contact takes priority over the tolerance for small changes in range.
  // A step inside biting distance never proves an escape. Conversely, even
  // a small step can break contact when the pursuer was just within reach.
  const failed = pursuer.inReach || (prior.range > CONTACT_LIMIT.wildlife && gain <= 0.05)
  return { id: prior.id, gain, rate: gain / (now - prior.at), referenceRate: prior.referenceRate, stalled: failed && distance(human, prior) <= 0.05,
    direction: { ...prior.direction }, failures: failed ? Math.min(8, prior.failures + 1) : 0 }
}

export function recordRetreat(human: Human, view: AgentPerception, decision: AgentDecision) {
  // A single pickup need not erase the failed escape before the next parry.
  if (view.retreat?.failures && decision.type === 'manipulate' && decision.action === view.implement?.defensivePickup) return
  delete human.retreat
  if (decision.type !== 'move' || (decision.reason !== 'avoid' && decision.reason !== 'regroup' && decision.reason !== 'seekRefuge')) return
  // A regrouping targets an ally, not the pursuer. Reuse the same evidence
  // that triggered flight, even if the protection absorbed the entire bite.
  let threat: PerceivedEntity | undefined
  let highest = -Infinity
  for (const entity of view.nearby) {
    if (entity.kind !== 'predator' || entity.directPathBlocked ||
        (decision.reason === 'avoid' && entity.id !== decision.targetId)) continue
    const evidence = dangerEvidence(view.knowledge.predator, entity.impact)
    if (view.illuminated ? entity.species === 'fox' : !evidence) continue
    const pressure = dangerPressure(evidence, view.dna.caution, view.health, entity.distance ?? distance(view, entity))
    if (pressure > highest) { highest = pressure; threat = entity }
  }
  const length = Math.hypot(decision.direction.x, decision.direction.y)
  if (!threat || !length || !Number.isFinite(length)) return
  const previous = view.retreat?.id === threat.id ? view.retreat : undefined
  const referenceRate = decision.escapeTrial === 'try' ? previous?.rate :
    decision.escapeTrial === 'continue' ? previous?.referenceRate : undefined
  human.retreat = {
    x: view.x, y: view.y, at: view.time, id: threat.id, range: distance(view, threat),
    direction: { x: decision.direction.x / length, y: decision.direction.y / length },
    failures: previous?.failures ?? 0,
    ...(referenceRate !== undefined && { referenceRate }),
  }
}

/** Try a different open direction only if the previous legs failed to buy
 * distance. Avoid crossing any other known threat and prefer actual cover. */
export function alternativeRetreat(view: AgentPerception, id: string): Extract<AgentDecision, { type: 'move' }> | undefined {
  const trial = view.retreat
  if (!trial || trial.id !== id || (!trial.stalled && trial.failures < 2)) return
  // One comparison per uninterrupted pursuit. Requiring a new direction at
  // every subsequent failure creates an endless zigzag. If the pursuer closes
  // more slowly on the tested path, keep it only while it is still usable.
  // A new physical obstruction always permits another attempt.
  const improving = trial.referenceRate !== undefined && trial.rate > trial.referenceRate + 0.05
  if (!trial.stalled && !improving && (trial.failures > 2 || trial.referenceRate !== undefined)) return
  const keep = improving && !trial.stalled
  const threats = view.nearby.filter(e => e.kind === 'predator' && !e.directPathBlocked &&
    (e.id === id || (view.illuminated ? e.species !== 'fox' : dangerEvidence(view.knowledge.predator, e.impact) > 0)))
  const pursuer = threats.find(e => e.id === id)
  if (!pursuer) return
  const oldRange = distance(view, pursuer)
  const blocked = recentBlockedDirection(view)
  let best = -Infinity, option: Position | undefined
  for (const step of view.walkableDirections) {
    const length = Math.hypot(step.x, step.y)
    if (!length || headsIntoBlock(blocked, step.x, step.y)) continue
    const direction = { x: step.x / length, y: step.y / length }
    const alignment = direction.x * trial.direction.x + direction.y * trial.direction.y
    if (keep ? alignment < 0.95 : alignment > 0.95) continue
    const end = { x: view.x + direction.x, y: view.y + direction.y }
    if (view.campCooking?.sites.some(s => s.fire && Math.floor(s.x) === Math.floor(end.x) && Math.floor(s.y) === Math.floor(end.y))) continue
    const gain = distance(end, pursuer) - oldRange
    if (gain < 0 || direction.x * (view.x - pursuer.x) + direction.y * (view.y - pursuer.y) < -0.01) continue
    if (threats.some(threat => threat !== pursuer && distance(end, threat) < Math.min(distance(view, threat), oldRange + gain))) continue
    const refuge = view.senses?.refuge?.step
    const towardsCover = refuge ? direction.x * refuge.x + direction.y * refuge.y : 0
    const score = gain + 0.5 * towardsCover
    if (score > best) { best = score; option = direction }
  }
  // Keep the entire walking stride available. Movement still enforces obstacles.
  if (option) return { type: 'move', reason: 'avoid', targetId: id, direction: option, escapeTrial: keep ? 'continue' : 'try' }
}
