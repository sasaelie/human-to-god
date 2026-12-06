import { isPreySpecies } from '../../types/simulation'
import { PHYSIOLOGY, WILDLIFE } from '../constants'
import { routeToObservedPlace } from '../illumination/routes'
import { materialReach } from '../materials'
import { SECONDS_PER_DAY } from '../worldUnits'
import type { AgentDecision, AgentPerception } from './AgentBrain'
import { provisionDelay } from './provisionTravel'
import { availableLocationSighting, type LocationSighting } from './resourceSightings'

type FoodClue = { site: LocationSighting; subject: 'prey' | 'meat'; confidence: number }

/** A last sighting can start a search. Success still requires seeing and reaching a new physical target. */
export function* foragingClues(view: AgentPerception): Generator<FoodClue> {
  for (const site of view.locationSightings ?? []) {
    const prey = site.family === 'animal' && isPreySpecies(site.kind)
    const meat = site.family === 'material' && site.kind === 'meat' && site.foodStage !== 'spoiled' && (site.form === 'loose' || site.form === 'attached')
    if ((!prey && !meat) || !availableLocationSighting(site, view.time)) continue
    // Current illuminated meal and hunt options already price physical targets within sight.
    if (view.illuminated && site.id && view.visibleResources?.some(item => item.family === site.family && item.id === site.id)) continue
    const age = Math.max(0, view.time - site.seenAt)
    const confidence = 1 - age / (prey ? SECONDS_PER_DAY / 4 : SECONDS_PER_DAY)
    if (confidence > 0) yield { site, subject: prey ? 'prey' : 'meat', confidence }
  }
}

export function recallLearnedFood(view: AgentPerception): AgentDecision | undefined {
  if (view.hunger < 50 || (view.thirst ?? 0) > view.hunger || view.energy < PHYSIOLOGY.fatigueThreshold) return
  let chosen: AgentDecision | undefined, best = 0
  for (const { site, subject, confidence } of foragingClues(view)) {
    const knowledge = subject === 'prey' ? view.knowledge.prey : site.foodStage === 'cooked' ? view.meals?.cooked : view.meals?.raw
    if (!knowledge || (knowledge.hungerRelief ?? 0) <= 0 || knowledge.confidence <= 0) continue
    const nearby = subject === 'prey' ? view.nearby.find(animal => animal.id === site.id) : undefined
    if (nearby?.inReach && view.energy >= WILDLIFE.huntAttemptEnergy) return { type: 'interact', targetId: nearby.id }
    const seen = view.visibleResources?.find(item => item.family === site.family && item.id === site.id)
    if (subject === 'meat' && seen?.inReach) {
      if (seen.objectId === view.meals?.bodyId && seen.objectId) return { type: 'cutMeat', targetId: seen.objectId }
      if (seen.objectId && view.meals?.portions.some(piece => piece.id === seen.objectId)) return { type: 'eatMeat', targetId: seen.objectId }
      continue
    }
    const route = routeToObservedPlace(view, site, subject === 'prey' ? WILDLIFE.contactRange * 0.9 : materialReach * 0.9)
    if (!route || route.distance < 0.05 ||
        (subject === 'prey' && view.energy - route.seconds * PHYSIOLOGY.actionEnergyPerSecond < WILDLIFE.huntAttemptEnergy)) continue
    const delay = provisionDelay(view, 'food', route.seconds)
    const score = knowledge.confidence * confidence / (1 + route.seconds + (route.dangerSeconds ?? 0) + delay)
    if (score <= best) continue
    best = score
    chosen = nearby ? { type: 'move', reason: 'approach', targetId: nearby.id, direction: route.direction, waypoint: route.waypoint } :
      { type: 'move', reason: 'recall', recalledResource: subject, direction: route.direction, waypoint: route.waypoint }
  }
  return chosen
}
