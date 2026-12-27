import type { Human, Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception, PerceivedEntity } from '../brain/AgentBrain'
import { CALL_RANGE, DISPLAY_RANGE, alreadyAlerted, recent } from '../brain/collectiveChoice'
import { CONTACT_LIMIT, WILDLIFE } from '../constants'
import { alternativeRetreat } from '../brain/retreat'
import type { KnownRoute } from './routes'

type Kin = 'child' | 'parent' | 'sibling'
export function kinship(observer: Human, peer: Human): Kin | undefined {
  if (peer.parentIds?.includes(observer.id)) return 'child'
  if (observer.parentIds?.includes(peer.id)) return 'parent'
  if (observer.parentIds?.some(id => peer.parentIds?.includes(id))) return 'sibling'
}

const distance = (a: Readonly<Position>, b: Readonly<Position>) => Math.hypot(a.x - b.x, a.y - b.y)
const unit = (value: number) => Math.max(0, Math.min(1, value))

/** The ranking is based on visible range and relative motion. It never uses the wolf's hidden target or hunger. */
export function threatPressure(view: AgentPerception, predator: PerceivedEntity, observer: Readonly<Position> = view): number {
  if (predator.kind !== 'predator' || view.illuminated && predator.species === 'fox') return 0
  const dx = observer.x - predator.x, dy = observer.y - predator.y
  const range = Math.hypot(dx, dy)
  const heading = predator.motionHeading
  const approach = range > 0 && heading !== undefined
    ? (Math.cos(heading) * dx + Math.sin(heading) * dy) / range : 0
  const horizon = 6 + 4 * approach
  const pressure = range <= CONTACT_LIMIT.wildlife ? 1 : unit((horizon - range) / (horizon - WILDLIFE.contactRange))
  // A barrier seen from the observer does not also stand between the wolf and its other possible victims.
  return predator.directPathBlocked && observer.x === view.x && observer.y === view.y ? pressure * 0.08 : pressure
}

/** A reported location is useful briefly while out of sight. It is never a contact or a target for an attack. */
export function reportedWolf(view: AgentPerception, forTravel = false): PerceivedEntity | undefined {
  const warning = view.cooperation?.warning
  if (!view.illuminated || !warning || warning.strength < 0.3 || !recent(warning.at, view.time, 4) ||
      view.nearby.some(entity => entity.id === warning.predatorId)) return
  const report: PerceivedEntity = { kind: 'predator', species: 'wolf', id: warning.predatorId,
    x: warning.x, y: warning.y, inReach: false }
  // A safe starting point can still lead to a dangerous bank. Route planning evaluates each step.
  if (forTravel) return report
  const urgency = threatPressure(view, report) * warning.strength
  return urgency > (Math.max(view.hunger, view.thirst ?? 0) > 95 ? 0.4 : 0.12) ? report : undefined
}

export interface ProtectionChoice {
  decision: AgentDecision
  reason: string
  threatId: string
  peerId?: string
}

type RelativeAtRisk = { peer: PerceivedEntity; wolf: PerceivedEntity; strength: number }

function relativesAtRisk(view: AgentPerception, wolves: readonly PerceivedEntity[]): RelativeAtRisk[] {
  const candidates: RelativeAtRisk[] = []
  for (const peer of view.nearby) {
    if (peer.kind !== 'human') continue
    const trust = view.cooperation?.ties?.find(tie => tie.id === peer.id)?.trust ?? 0
    const attachment = Math.max(trust, peer.kin === 'sibling' ? 0.74 : peer.kin ? 0.9 : 0)
    if (attachment < 0.35) continue
    for (const wolf of wolves) {
      const risk = threatPressure(view, wolf, peer)
      if (risk < 0.32) continue
      candidates.push({ peer, wolf, strength: risk * attachment })
    }
  }
  return candidates.sort((a, b) => b.strength - a.strength)
}

function protectPeer(view: AgentPerception, interest: RelativeAtRisk, danger: number, escape: KnownRoute | undefined,
  towardPeer?: (peer: PerceivedEntity) => KnownRoute | undefined): ProtectionChoice | undefined {
  const { peer, wolf, strength } = interest
  const name = peer.label ?? 'mon proche'
  const peerId = peer.id, threatId = wolf.id
  if (danger >= 0.83 && view.implement?.heldId && view.energy >= 2) return
  const range = distance(view, peer)
  const canCall = (view.cooperation?.nextCallAt ?? 0) <= view.time && !alreadyAlerted(view.cooperation, peerId, threatId, view.time)
  if (canCall && range <= CALL_RANGE && danger < 0.83) {
    return { decision: { type: 'warnPeer', targetId: peerId, predatorId: threatId }, reason: `Je préviens ${name} du loup que je vois.`, peerId, threatId }
  }
  // Estimate the cost to this body of delaying retreat or approaching. A warning across a bank can succeed
  // even when a physical approach, or a joint display on opposite banks, cannot.
  const reserve = unit(Math.min(view.energy, view.health) / 75) * (1 - 0.5 * unit((Math.max(view.hunger, view.thirst ?? 0) - 70) / 30))
  const force = unit((view.availableStrength ?? view.dna.strength) / 1.5)
  const willingness = strength * (0.65 + 0.35 * view.dna.sociability) * reserve * (0.6 + 0.4 * force)
  if (willingness < 0.27 + 0.27 * danger) return
  const canRally = !peer.sleeping && !peer.directPathBlocked && !wolf.directPathBlocked && range <= CALL_RANGE && distance(view, wolf) <= DISPLAY_RANGE &&
    distance(peer, wolf) <= DISPLAY_RANGE && (view.cooperation?.nextDisplayAt ?? 0) <= view.time
  if (canRally && (escape || danger === 0) && view.energy >= 2) {
    const leaderId = peer.rallyFor === threatId ? peer.id : undefined
    return { decision: { type: 'rally', targetId: threatId, ...(leaderId && { leaderId }) },
      reason: leaderId ? `Je rejoins ${name} pour tenter de faire reculer le loup.` : `Je propose à ${name} de faire reculer le loup ensemble.`, peerId, threatId }
  }
  if (range > CALL_RANGE && canCall && danger < 0.5) {
    const route = towardPeer?.(peer)
    if (route?.complete && (!danger || escape) && route.distance > 0 && distance(route.waypoint, wolf) > WILDLIFE.contactRange + 0.7 &&
        route.seconds < distance(wolf, peer) / WILDLIFE.chaseSpeed + 2) {
      return { decision: { type: 'move', direction: route.direction, waypoint: route.waypoint, reason: 'regroup', targetId: peer.id },
        reason: `Je me rapproche pour que ${name} entende mon alerte.`, peerId, threatId }
    }
  }
}

/** An interruption owns just the current action. Long-lived water, food and shelter intentions remain resumable. */
export function chooseProtection(view: AgentPerception, escape?: KnownRoute,
  towardPeer?: (peer: PerceivedEntity) => KnownRoute | undefined): ProtectionChoice | undefined {
  if (!view.illuminated || view.onBurningGround || (view.senses?.air?.pressure ?? 0) > 0.55) return
  const wolves = view.nearby.filter(peer => peer.kind === 'predator' && peer.species !== 'fox')
  let threat: PerceivedEntity | undefined
  let danger = 0.10
  for (const wolf of wolves) {
    const pressure = threatPressure(view, wolf)
    if (pressure > danger) { threat = wolf; danger = pressure }
  }
  const relatives = relativesAtRisk(view, wolves)
  for (const interest of relatives) {
    const aid = protectPeer(view, interest, threat ? danger : 0, escape, towardPeer)
    if (aid) return aid
  }
  if (!threat) {
    const report = reportedWolf(view)
    if (!report) return
    // Also works for clients supplying a minimal perception without a route map.
    const gain = (step: Readonly<Position>) => (view.x - report.x) * step.x + (view.y - report.y) * step.y
    const localStep = escape ? undefined : view.walkableDirections.reduce<Readonly<Position> | undefined>(
      (best, step) => gain(step) > (best ? gain(best) : 0) ? step : best, undefined)
    const direction = escape?.direction ?? localStep
    if (!direction) return
    return { decision: { type: 'move', reason: 'avoid', direction, ...(escape && { waypoint: escape.waypoint }) },
      threatId: report.id, reason: 'On vient de me signaler un loup. Je prends mes distances pour vérifier l’alerte.' }
  }
  const threatId = threat.id
  const guard = view.implement
  const setbacks = view.retreat?.id === threatId ? view.retreat.failures : 0
  const tooCloseToOutrun = distance(view, threat) < 0.6 && view.health >= 65 && view.energy >= 30
  const dangerToRelative = view.energy >= 20 && view.health >= 45 &&
    relatives.some(interest => interest.wolf.id === threatId && interest.strength > 0.55)
  if (threat.inReach && guard?.heldId && view.energy >= 2 && (setbacks > 0 || !escape || dangerToRelative || tooCloseToOutrun)) {
    return { decision: { type: 'defend', targetId: threatId, objectId: guard.heldId }, threatId,
      reason: dangerToRelative ? 'Le loup est à portée. J’utilise mon outil pour protéger mon proche.' : 'Le loup est sur moi. J’utilise mon outil pour me défendre.' }
  }
  const refuge = view.senses?.refuge
  const step = refuge?.step
  const safeRefugeStep = !step || wolves.every(wolf => threatPressure(view, wolf, { x: view.x + step.x, y: view.y + step.y }) <= danger + 0.12)
  if (refuge && safeRefugeStep && !threat.inReach) {
    const direction = refuge.step
    const decision: AgentDecision = direction ? { type: 'move', reason: 'seekRefuge', direction } : { type: 'idle', reason: 'guardHearth' }
    return { decision, threatId, reason: direction ? 'Je rejoins le bord du foyer pour éloigner le loup.' : 'Je reste près du foyer pendant que le loup menace.' }
  }
  if (guard?.defensivePickup && view.energy >= 2 && (!escape || threat.inReach && setbacks >= 2)) {
    return { decision: { type: 'manipulate', action: guard.defensivePickup }, threatId,
      reason: 'Je ne parviens pas à fuir. Je ramasse de quoi parer une attaque.' }
  }
  const detour = alternativeRetreat(view, threatId)
  if (detour) return { decision: detour, threatId, reason: detour.escapeTrial === 'continue'
    ? 'Je maintiens mieux l’écart avec le loup par ici. Je garde cette direction.'
    : 'Je n’ai pas encore échappé au loup. Je tente une autre issue.' }
  if (escape) {
    return { decision: { type: 'move', reason: 'avoid', direction: escape.direction, waypoint: escape.waypoint, targetId: threatId },
      threatId, reason: 'Je prends une issue praticable pour mettre de la distance entre le loup et moi.' }
  }
  if (view.implement?.preparation && !guard?.heldId && view.energy >= 2) {
    return { decision: { type: 'manipulate', action: view.implement.preparation }, threatId,
      reason: 'Je prépare un objet à portée pour me défendre, faute d’issue.' }
  }
  return { decision: { type: 'idle' }, threatId, reason: 'Je suis acculé. Je surveille le loup et cherche une issue.' }
}
