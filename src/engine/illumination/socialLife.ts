import type { Human, Position, WordConcept, World } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { socialRadius } from '../brain/cognitiveMemory'
import { humanSex, readyToMeet } from '../humanCourtship'
import { humanMetabolicRates } from '../humanMetabolism'
import { traversableFraction } from '../terrainMovement'
import { explorationRoute, type KnownRoute } from './routes'
import { travelTimeToProvision } from './knownProvisions'

export interface SocialPerception {
  wantsPartner: boolean
  soughtSex: 'male' | 'female'
  inCourtship: boolean
  speech?: { id: string; label: string; concept: WordConcept; word: string }
}

interface SocialChoice {
  decision: AgentDecision
  thought: string
  purpose: 'conversation' | 'courtship' | 'exploration'
  excursionSeconds?: number
  survey?: Position
}

/** Only an awake neighbour already within the observer's field of view can be addressed. */
export function observeSocialLife(world: World, human: Human, visiblePeers: readonly Human[]): SocialPerception | undefined {
  if (human.illuminatedAtAge === undefined) return
  const sex = humanSex(human)
  const observation: SocialPerception = {
    wantsPartner: readyToMeet(world, human), soughtSex: sex === 'male' ? 'female' : 'male',
    inCourtship: !!human.courtship,
  }
  const language = human.language
  if (!language?.words.length || (language.nextSpeechAt ?? 0) > world.elapsedSeconds) return observation
  let nearest: Human | undefined
  let bestRange: number = socialRadius + 1e-8
  for (const peer of visiblePeers) {
    if (peer.activity === 'sleeping' || peer.health <= 0) continue
    const range = Math.hypot(peer.x - human.x, peer.y - human.y)
    if (range < bestRange && traversableFraction(world, human, peer) === 1) { bestRange = range; nearest = peer }
  }
  if (!nearest) return observation
  const last = language.lastUse
  const topic: WordConcept = last && world.elapsedSeconds - last.at < 4 ? last.concept :
    (human.thirst ?? 0) >= 30 ? 'water' : human.hunger >= 30 ? 'food' :
      human.health < 75 ? 'pain' : human.energy < 55 ? 'rest' : 'person'
  const words = language.words.filter(entry => entry.concept === topic).sort((a, b) => b.confidence - a.confidence)
  const word = words[0] ?? language.words.find(entry => entry.concept === 'person')
  if (word) observation.speech = { id: nearest.id, label: nearest.name, concept: word.concept, word: word.word }
  return observation
}

export function chooseSocialLife(view: AgentPerception,
  findTrail: () => KnownRoute | undefined = () => explorationRoute(view, view.illuminationMind?.survey)): SocialChoice | undefined {
  const local = view.socialLife
  if (!view.illuminated || !local || view.onBurningGround || (view.senses?.air?.pressure ?? 0) > 0.16 ||
      view.health < 45 || view.hunger >= 75 || (view.thirst ?? 0) >= 72 || view.energy < 25) return
  const meeting = view.courtship
  if (local.speech && !local.inCourtship && !meeting?.invited) {
    const { id, label, concept, word } = local.speech
    return { decision: { type: 'speak', targetId: id, concept }, purpose: 'conversation',
      thought: `Je m’adresse à ${label} avec le mot « ${word} » et j’écoute sa réponse.` }
  }
  if (meeting && local.wantsPartner) {
    const peer = view.nearby.find(candidate => candidate.id === meeting.targetId)
    const route = meeting.route
    if (meeting.requiresDetour && route && route.distance > 0.001) {
      return { decision: { type: 'move', reason: 'approach', targetId: meeting.targetId, direction: route.direction, waypoint: route.waypoint },
        purpose: 'courtship', excursionSeconds: route.seconds,
        thought: `Je contourne l’obstacle pour rejoindre ${peer?.label ?? 'cette personne'}.` }
    }
    if (meeting.requiresDetour) return
    return { decision: { type: 'court', targetId: meeting.targetId }, purpose: 'courtship',
      excursionSeconds: route?.seconds,
      thought: meeting.invited ? `Je réponds à l’invitation de ${peer?.label ?? 'cette personne'}.` :
        `Je propose à ${peer?.label ?? 'cette personne'} de se rapprocher et j’attends sa décision.` }
  }
  if (!local.wantsPartner || !view.navigation) return
  // Look for a partner once our own needs are covered. We cannot know who lives beyond sight.
  const trail = findTrail()
  if (!trail || trail.distance < 0.1) return
  const back = travelTimeToProvision(view, 'water')
  if (back !== undefined) {
    const heat = Math.max(0, view.thermalLoad ?? 0) / 100
    const rate = humanMetabolicRates('acting', heat, 0).thirstRate
    if ((2 * trail.seconds + back) * rate + (view.thirst ?? 0) >= 95) return
  }
  const partner = local.soughtSex === 'female' ? 'une partenaire' : 'un partenaire'
  return { decision: { type: 'move', reason: 'explore', direction: trail.direction, waypoint: trail.waypoint },
    purpose: 'exploration', survey: trail.destination, excursionSeconds: trail.seconds,
    thought: `Je parcours un secteur accessible pour rencontrer ${partner}. Je regarderai en chemin où boire et manger.` }
}
