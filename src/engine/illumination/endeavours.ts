import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { HYDRATION, PHYSIOLOGY } from '../constants'
import { humanMetabolicRates } from '../humanMetabolism'
import { chooseCanoe } from './canoes'
import { chooseHut } from './huts'
import { chooseCraft } from './implements'
import type { Intention, Pursuit } from './mind'
import { chooseProject } from './projects'
import { explorationRoute } from './routes'
import { travelTimeToProvision } from './knownProvisions'
import { chooseSocialLife } from './socialLife'
import { continueStoneSearch } from './woodSearch'

interface Work extends Intention {
  decision: AgentDecision
  pursuit: Pursuit
  excursionSeconds?: number
}

function survey(view: AgentPerception, freeToExplore: boolean): Work | undefined {
  const water = travelTimeToProvision(view, 'water'), food = travelTimeToProvision(view, 'food')
  const supplied = water !== undefined && food !== undefined
  if (supplied && (!freeToExplore || view.health < 65 || view.energy < 55 || view.isSleeping)) return
  const route = explorationRoute(view, view.illuminationMind?.survey)
  if (!route || route.distance < 0.05) return
  if (supplied) {
    const roundTrip = 2 * route.seconds
    const load = (view.thermalLoad ?? 0) / 100
    const rates = humanMetabolicRates('acting', Math.max(0, load), Math.max(0, -load))
    if ((view.thirst ?? HYDRATION.initialThirst) + (roundTrip + water) * rates.thirstRate >= 80 ||
        view.hunger + (roundTrip + food) * rates.hungerRate >= 80 ||
        view.energy - roundTrip * PHYSIOLOGY.actionEnergyPerSecond < PHYSIOLOGY.fatigueThreshold) return
  }
  const sought = water !== undefined ? 'de la nourriture' : food !== undefined ? 'une source d’eau douce' : 'de l’eau douce et de la nourriture'
  return { decision: { type: 'move', reason: 'explore', direction: route.direction, waypoint: route.waypoint },
    thought: supplied ? 'J’ai des pistes pour boire et manger. J’ai des forces pour découvrir ce qui se trouve plus loin et revenir.' :
      'Je vais repérer ' + sought + ' pendant que j’ai des forces pour le trajet.',
    pursuit: 'survey', survey: route.destination, excursionSeconds: route.seconds }
}

/** Keep working through short sequences; give other feasible projects a turn as time becomes available. */
export function chooseEndeavour(view: AgentPerception): Work | undefined {
  if (view.energy < 25 || view.hunger >= 70 || (view.thirst ?? 0) >= 70) return
  const search = continueStoneSearch(view)
  if (search) return search
  const candidates: Work[] = []
  const social = chooseSocialLife(view)
  if (social) {
    const offer = { ...social, pursuit: social.purpose }
    if (social.purpose === 'courtship' && view.courtship?.invited) return offer
    candidates.push(offer)
  }
  const hut = chooseHut(view)
  if (hut?.hutTrip && view.illuminationMind?.hutTrip) return { ...hut, pursuit: 'hut' }
  const boat = chooseCanoe(view)
  // Keep the only suitable stone for a recognised timber shortage instead of shaping a different tool with it.
  if (!hut?.preparingCutter && !boat?.preparingCutter) {
    const workshop = chooseCraft(view)
    if (workshop) candidates.push({ ...workshop, pursuit: 'workshop' })
  }
  if (hut) candidates.push({ ...hut, pursuit: 'hut' })
  if (boat) candidates.push({ ...boat, pursuit: 'canoe' })
  const shelter = chooseProject(view)
  if (shelter && !hut) candidates.push({ ...shelter, pursuit: 'shelter' })
  const reconnaissance = social?.purpose === 'exploration' ? undefined : survey(view, candidates.length === 0)
  if (reconnaissance) candidates.push(reconnaissance)
  const previous = view.illuminationMind?.occupation
  // A local conversation, a tool or a site already in reach is a more immediate opportunity than wandering.
  function score(work: Work): number {
    const base = work.pursuit === 'exploration' || work.pursuit === 'survey' ? 0 :
      work.pursuit === 'courtship' ? 6 : work.decision.type === 'move' ? 2 : 4
    const age = Math.min(24, view.time - (previous?.attempted[work.pursuit] ?? view.time - 24))
    const focus = previous?.focus === work.pursuit && view.time - previous.since < 14 ? 32 : 0
    return base + age + focus
  }
  return candidates.reduce<Work | undefined>((best, option) => !best || score(option) > score(best) ? option : best, undefined)
}
