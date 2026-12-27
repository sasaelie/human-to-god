import type { AgentDecision, AgentPerception, PerceivedEntity } from './AgentBrain'

export const SIGHTING_SECONDS = 8
export const WARNING_SECONDS = 12
export const RALLY_SECONDS = 3
export const CALL_RANGE = 6
export const DISPLAY_RANGE = 6

export function recent(at: number, now: number, lifespan: number): boolean {
  return at <= now + 1e-8 && now < at + lifespan
}

export function alreadyAlerted(state: AgentPerception['cooperation'], peerId: string, threatId: string, now: number): boolean {
  const sight = state?.sighting, warning = state?.warning
  return !!((sight?.predatorId === threatId && recent(sight.at, now, SIGHTING_SECONDS) && state?.witnesses?.includes(peerId)) ||
    (warning?.predatorId === threatId && warning.fromId === peerId && recent(warning.at, now, WARNING_SECONDS)))
}

function range(view: AgentPerception, subject: PerceivedEntity): number {
  return subject.distance ?? Math.hypot(view.x - subject.x, view.y - subject.y)
}

/** Only an ally in a safe direction can change an already chosen retreat. */
function regroup(view: AgentPerception, escape: AgentDecision | undefined): AgentDecision | undefined {
  if (escape?.type !== 'move' || escape.reason !== 'avoid' || !view.cooperation?.ties?.length) return escape
  for (const tie of view.cooperation.ties) {
    if (tie.trust < 0.14) continue
    const peer = view.nearby.find(candidate => candidate.kind === 'human' && candidate.id === tie.id)
    if (!peer || peer.directPathBlocked || range(view, peer) < 1.5) continue
    const dx = peer.x - view.x, dy = peer.y - view.y
    if (dx * escape.direction.x + dy * escape.direction.y <= 0) continue
    let best = 0
    let heading: Readonly<{ x: number; y: number }> | undefined
    for (const direction of view.walkableDirections) {
      if (direction.x * escape.direction.x + direction.y * escape.direction.y < 0.3) continue
      const alignment = direction.x * dx + direction.y * dy
      if (alignment > best) { best = alignment; heading = direction }
    }
    if (heading) return { type: 'move', reason: 'regroup', targetId: peer.id, direction: { ...heading } }
  }
  return escape
}

/** Warnings require a recent first-hand event. A planned group experiment requires willing participants. */
export function collectiveChoice(view: AgentPerception, escape: AgentDecision | undefined, random: () => number): AgentDecision | undefined {
  const state = view.cooperation
  const evidence = -view.knowledge.predator.value * view.knowledge.predator.confidence
  if (!(evidence > 0) && !state && !view.nearby.some(entity => entity.rallyFor)) return escape
  const peers = view.nearby.filter(entity => entity.kind === 'human' && !entity.sleeping && range(view, entity) <= CALL_RANGE)
  if (!peers.length) return regroup(view, escape)
  const { sociability, curiosity, caution } = view.dna
  const sight = state?.sighting
  if (sight && evidence > 0 && recent(sight.at, view.time, SIGHTING_SECONDS) && (state?.nextCallAt ?? 0) <= view.time) {
    const peer = peers.find(person => !alreadyAlerted(state, person.id, sight.predatorId, view.time))
    if (peer && random() < sociability * (0.25 + 0.65 * sight.strength)) return { type: 'warnPeer', targetId: peer.id }
  }
  if (view.energy >= 2 && (state?.nextDisplayAt ?? 0) <= view.time) {
    const wolf = view.nearby.find(entity => entity.kind === 'predator' && !entity.directPathBlocked && range(view, entity) <= DISPLAY_RANGE)
    if (wolf) {
      let leader: PerceivedEntity | undefined
      let leaderTrust = 0
      for (const candidate of view.nearby) {
        if (candidate.kind !== 'human' || candidate.sleeping || candidate.rallyFor !== wolf.id || range(view, candidate) > CALL_RANGE) continue
        const trust = state?.ties?.find(tie => tie.id === candidate.id)?.trust ?? 0
        if (!leader || trust > leaderTrust) { leader = candidate; leaderTrust = trust }
      }
      if (leader || evidence > 0) {
        const previous = state?.displayKnowledge
        const experience = (previous?.confidence ?? 0) * (previous?.value ?? 0)
        const exploration = (0.04 + 0.25 * curiosity) * (1 - 0.55 * caution) * (1 - (previous?.confidence ?? 0))
        const endorsement = leader ? 0.18 + 0.58 * leaderTrust : 0
        const willingness = sociability * (exploration + 0.9 * Math.max(0, experience) + endorsement)
        if (random() < willingness) return leader ? { type: 'rally', targetId: wolf.id, leaderId: leader.id } :
          { type: 'rally', targetId: wolf.id }
      }
    }
  }
  return regroup(view, escape)
}
