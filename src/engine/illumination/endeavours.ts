import { effectiveCuriosity } from '../brain/cognition'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY } from '../constants'
import { bodySignals, needsProtection, walkingDuration } from '../brain/bodySignals'
import { workTargetId } from '../workResult'
import { chooseCanoe } from './canoes'
import { chooseExperiment } from './experiments'
import { chooseHut } from './huts'
import { chooseCraft } from './implements'
import type { ProjectOffer } from './projectObservation'
import type { Intention, Pursuit } from './mind'
import { chooseProject } from './projects'
import { arrivalRisk, explorationRoute, frontierGain, type KnownRoute } from './routes'
import { recalledTerrain, rememberTerrain } from './explorationMemory'
import { safetyReserve, travelTimeToProvision } from './knownProvisions'
import { chooseSocialLife } from './socialLife'
import { continueStoneSearch } from './woodSearch'

interface Work extends Intention {
  decision: AgentDecision
  pursuit: Pursuit
  excursionSeconds?: number
  novelty?: number
  riskSeconds?: number
}

interface Reconnaissance {
  route: KnownRoute
  novelty: number
  riskSeconds: number
  thought: string
}

const commitmentSeconds = 14
const maximumWait = 24
const untriedWait = 12

function survey(view: AgentPerception): Reconnaissance | undefined {
  const water = travelTimeToProvision(view, 'water'), food = travelTimeToProvision(view, 'food')
  const supplied = water !== undefined && food !== undefined
  if (supplied && (view.health < 65 || view.energy < 55)) return
  const route = explorationRoute(view, view.illuminationMind?.survey)
  if (!route || route.distance < 0.05 || !Number.isFinite(route.seconds)) return
  const riskSeconds = (route.dangerSeconds ?? 0) + safetyReserve * arrivalRisk(view, route.destination)
  if (riskSeconds >= safetyReserve * (1 - 0.5 * view.dna.caution) * (view.health / 100)) return

  const rates = bodySignals(view)
  const roundTrip = walkingDuration(rates, route.seconds * 2)
  if ((view.thirst ?? HYDRATION.initialThirst) + (roundTrip + (water ?? 0)) * rates.thirstRate >= 80 ||
      view.hunger + (roundTrip + (food ?? 0)) * rates.hungerRate >= 80 ||
      (supplied ? view.energy - roundTrip * rates.energyRate < PHYSIOLOGY.fatigueThreshold :
        view.energy - walkingDuration(rates, route.seconds) * rates.energyRate < 25)) return

  // Only terrain around a known reachable frontier can contribute to the expected discoveries.
  const memory = rememberTerrain(view, view.illuminationMind?.terrain)
  const novelty = memory ? frontierGain(recalledTerrain(memory), Math.floor(route.destination.x), Math.floor(route.destination.y)) : 0
  const sought = water !== undefined ? 'de la nourriture' : food !== undefined ? 'une source d’eau douce' : 'de l’eau douce et de la nourriture'
  const thought = supplied ? 'J’ai des pistes pour boire et manger. J’ai des forces pour découvrir ce qui se trouve plus loin et revenir.' :
    'Je vais repérer ' + sought + ' pendant que j’ai des forces pour le trajet.'
  return { route, novelty, riskSeconds, thought }
}

function justRefused(view: AgentPerception, decision: AgentDecision): boolean {
  const outcome = view.lastAction
  return outcome?.kind === 'work' && outcome.state === 'refused' && view.time - outcome.at <= 2 * DECISION_SECONDS &&
    outcome.action === decision.type && outcome.targetId === workTargetId(decision)
}

/** Picking up a piece for one worksite must not silently give it to another.
 * Keep the commitment only across consecutive, successful gestures of that project. */
function carryingFor(view: AgentPerception, goal: 'hut' | 'canoe'): boolean {
  const prior = view.illuminationMind?.occupation, action = view.lastAction
  if (!view.carrying || prior?.focus !== goal || !action || prior.attempted[goal] !== action.at ||
      view.time - action.at > DECISION_SECONDS + 1e-8 || view.illuminationMind?.suspended) return false
  if (action.kind === 'move') return action.state !== 'blocked' && action.state !== 'refused' && action.distance > 0
  return action.kind === 'manipulate' && action.effect?.success === true &&
    (action.action.gesture === 'take' || action.action.gesture === 'detach')
}

function surveying(pursuit: Pursuit): boolean {
  return pursuit === 'exploration' || pursuit === 'survey'
}

function continuesSurvey(view: AgentPerception, work: Work): boolean {
  const before = view.illuminationMind?.survey, after = work.survey
  if (before && after && before.x === after.x && before.y === after.y) return true
  // Forward movement can reveal the original frontier and extend the same journey.
  const recent = view.lastAction
  if (recent?.kind !== 'move' || recent.state === 'blocked' || recent.state === 'refused' || recent.distance <= 0 ||
      view.time - recent.at > 2 * DECISION_SECONDS || work.decision.type !== 'move') return false
  const { direction } = work.decision
  return direction.x * recent.direction.x + direction.y * recent.direction.y > 0.5
}

export function offer(work: Work): ProjectOffer {
  return { pursuit: work.pursuit, action: work.decision.type, seconds: work.excursionSeconds,
    riskSeconds: work.riskSeconds, novelty: work.novelty }
}

function score(view: AgentPerception, work: Work): number {
  const previous = view.illuminationMind?.occupation
  const lookingAround = surveying(work.pursuit)
  const last = lookingAround ? Math.max(previous?.attempted.survey ?? -Infinity, previous?.attempted.exploration ?? -Infinity) :
    previous?.attempted[work.pursuit] ?? -Infinity
  const waiting = Number.isFinite(last) ? Math.min(maximumWait, Math.max(0, view.time - last)) : untriedWait
  const stayingOnCourse = lookingAround ? previous && surveying(previous.focus) && continuesSurvey(view, work) :
    previous?.focus === work.pursuit
  const focus = stayingOnCourse && previous ? Math.max(0, commitmentSeconds - (view.time - previous.since)) : 0
  // Higher curiosity must not cut short the first steps of a different project.
  const committedElsewhere = previous && !surveying(previous.focus) && view.time - previous.since < commitmentSeconds
  const curiosity = effectiveCuriosity(view.dna, view.illuminated && !committedElsewhere)
  const benefit = lookingAround ? 4 * curiosity + (0.4 + curiosity) * (work.novelty ?? 0) :
    work.pursuit === 'experiment' ? (work.novelty ?? 0) * (6 + 8 * curiosity) :
    work.pursuit === 'courtship' ? 14 : work.decision.type === 'move' ? 11 : 12
  const risk = work.riskSeconds ?? (work.decision.type === 'move' && work.decision.waypoint ?
    safetyReserve * arrivalRisk(view, work.decision.waypoint) : 0)
  const cost = 0.45 * (work.excursionSeconds ?? 0) + (1 + view.dna.caution) * risk
  return benefit + waiting + focus - cost
}

/** Voluntary projects compete after local safety and before the survival forecast in deliberate. */
export function chooseEndeavour(view: AgentPerception, alternative?: (candidate: Work) => void): Work | undefined {
  if (view.energy < 25 || view.hunger >= 70 || (view.thirst ?? 0) >= 70 || view.isSleeping ||
      bodySignals(view).alarm || needsProtection(view)) return
  const search = continueStoneSearch(view)
  if (search && !justRefused(view, search.decision)) return search
  const candidates: Work[] = []
  let reconnaissance: Reconnaissance | undefined
  let surveyed = false
  function scout(): KnownRoute | undefined {
    if (!surveyed) reconnaissance = survey(view)
    surveyed = true
    return reconnaissance?.route
  }
  const social = chooseSocialLife(view, scout)
  if (social) {
    const offer: Work = { ...social, pursuit: social.purpose }
    if (social.purpose === 'courtship' && view.courtship?.invited) return offer
    if (social.purpose === 'exploration') {
      offer.novelty = reconnaissance?.novelty
      offer.riskSeconds = reconnaissance?.riskSeconds
    }
    candidates.push(offer)
  }
  const plannedHut = chooseHut(view)
  const hut = plannedHut && !justRefused(view, plannedHut.decision) ? plannedHut : undefined
  // Once carrying a suitable piece, finish its delivery even if another opportunity turns up.
  if (hut?.delivering && carryingFor(view, 'hut')) return { ...hut, pursuit: 'hut' }
  const plannedBoat = chooseCanoe(view)
  const boat = plannedBoat && !justRefused(view, plannedBoat.decision) ? plannedBoat : undefined
  if (boat && carryingFor(view, 'canoe') && (boat.decision.type === 'move' && boat.decision.delivery?.project === 'canoe' ||
      boat.decision.type === 'canoe' && boat.decision.verb === 'supply')) return { ...boat, pursuit: 'canoe' }
  if (hut?.delivering && hut.hutTrip && view.illuminationMind?.hutTrip) return { ...hut, pursuit: 'hut' }
  // Keep the only suitable stone for a recognised timber shortage instead of shaping a different tool with it.
  if (!hut?.preparingCutter && !boat?.preparingCutter) {
    const workshop = chooseCraft(view)
    if (workshop) candidates.push({ ...workshop, pursuit: 'workshop' })
  }
  if (hut) candidates.push({ ...hut, pursuit: 'hut' })
  if (boat) candidates.push({ ...boat, pursuit: 'canoe' })
  const shelter = chooseProject(view)
  if (shelter && !hut) candidates.push({ ...shelter, pursuit: 'shelter' })
  // Only free pieces can be studied. Leave active worksites, deliveries and equipment alone.
  if (!plannedHut && !plannedBoat && !shelter && !candidates.some(work => work.pursuit === 'workshop')) {
    const trial = chooseExperiment(view)
    if (trial) candidates.push({ ...trial, pursuit: 'experiment' })
  }
  if (social?.purpose !== 'exploration') {
    const route = scout()
    if (route && reconnaissance) {
      candidates.push({ pursuit: 'survey', survey: route.destination, excursionSeconds: route.seconds,
        thought: reconnaissance.thought, novelty: reconnaissance.novelty, riskSeconds: reconnaissance.riskSeconds,
        decision: { type: 'move', reason: 'explore', direction: route.direction, waypoint: route.waypoint } })
    }
  }
  let best: Work | undefined, top = -Infinity
  let other: Work | undefined, second = -Infinity
  for (const candidate of candidates) {
    if (justRefused(view, candidate.decision)) continue
    const value = score(view, candidate)
    if (value > top) {
      if (view.compareProjects) { second = top; other = best }
      top = value
      best = candidate
    } else if (view.compareProjects && value > second) {
      second = value
      other = candidate
    }
  }
  if (best && other && best.pursuit !== other.pursuit) {
    if (view.illuminationMind?.occupation?.focus !== best.pursuit || view.illuminationMind.suspended) {
      best.comparison = [offer(best), offer(other)]
    }
    alternative?.(other)
  }
  return best
}
