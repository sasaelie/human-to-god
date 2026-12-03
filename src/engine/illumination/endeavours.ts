import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { chooseCanoe } from './canoes'
import { chooseHut } from './huts'
import { chooseCraft } from './implements'
import type { Intention, Pursuit } from './mind'
import { chooseProject } from './projects'
import { explorationRoute } from './routes'
import { chooseSocialLife } from './socialLife'

interface Work extends Intention {
  decision: AgentDecision
  pursuit: Pursuit
  excursionSeconds?: number
}

function survey(view: AgentPerception): Work | undefined {
  const knows = (kind: 'food' | 'water') =>
    view.illuminationMind?.landmarks?.some(site => site.kind === kind) ||
    view.spatialMemory.some(site => site.kind === kind && site.strength > 0.1) ||
    view.nearby.some(site => kind === 'water' ? site.kind === 'fresh_water' : site.kind === 'berry_safe' || site.kind === 'prey')
  const water = knows('water'), food = knows('food')
  if (water && food) return
  const route = explorationRoute(view, view.illuminationMind?.survey)
  if (!route || route.distance < 0.05) return
  const sought = water ? 'de la nourriture' : food ? 'une source d’eau douce' : 'de l’eau douce et de la nourriture'
  return { decision: { type: 'move', reason: 'explore', direction: route.direction, waypoint: route.waypoint },
    thought: 'Je vais repérer ' + sought + ' pendant que j’ai des forces pour le trajet.',
    pursuit: 'survey', survey: route.destination, excursionSeconds: route.seconds }
}

/** Keep working through short sequences; give other feasible projects a turn as time becomes available. */
export function chooseEndeavour(view: AgentPerception): Work | undefined {
  if (view.energy < 25 || view.hunger >= 70 || (view.thirst ?? 0) >= 70) return
  const candidates: Work[] = []
  const social = chooseSocialLife(view)
  if (social) {
    const offer = { ...social, pursuit: social.purpose }
    if (social.purpose === 'courtship' && view.courtship?.invited) return offer
    candidates.push(offer)
  }
  const workshop = chooseCraft(view)
  if (workshop) candidates.push({ ...workshop, pursuit: 'workshop' })
  const hut = chooseHut(view)
  if (hut) candidates.push({ ...hut, pursuit: 'hut' })
  const boat = chooseCanoe(view)
  if (boat) candidates.push({ ...boat, pursuit: 'canoe' })
  const shelter = chooseProject(view)
  if (shelter && !hut) candidates.push({ ...shelter, pursuit: 'shelter' })
  const reconnaissance = survey(view)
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
