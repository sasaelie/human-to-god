import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { finishShortRest, walkingDuration, type BodySignals } from '../brain/bodySignals'
import { availablePause, outlook } from '../brain/outlook'
import { recallStrength, sameRefuge } from '../brain/refugeMemory'
import type { RefugeTrip } from './mind'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY, RESOURCES } from '../constants'
import { restHorizon, THERMAL_STRAIN_DAMAGE, type RestSite } from '../exposure'
import { safetyReserve, travelTimeToProvision } from './knownProvisions'
import { observesCell, routeTo } from './routes'
import type { SurvivalChoice } from './survival'

interface Recovery { decision: AgentDecision; thought: string; sustained: boolean; trip?: RefugeTrip }

function possibleStops(view: AgentPerception, here: NonNullable<AgentPerception['restHere']>) {
  const sites: (RestSite & { recall?: number })[] = [...(view.restSites ?? [])]
  for (const place of view.refuges ?? []) {
    // Inside sight the live observation always wins, including an empty site.
    if (observesCell(view, place)) continue
    const recall = recallStrength(view, place)
    if (recall < 0.15 || Math.abs(place.equilibrium) >= THERMAL_STRAIN_DAMAGE) continue
    sites.push({ x: place.x, y: place.y, recall, relievesStrain: true, protected: true, healthSaved: 0,
      energyGain: 0, sleepRate: here.sleepRate, equilibrium: place.equilibrium })
  }
  return sites
}

function provisionBenefit(view: AgentPerception, survival?: SurvivalChoice) {
  if (!survival || !survival.complete || survival.intent.searching || survival.intent.evidence !== 'seen') return
  const destination = survival.intent.destination?.id
  const target = destination && view.nearby.find(e => e.id === destination)
  const after = survival.arrivalSeconds
  if (!target || after === undefined) return
  if (target.kind === 'fresh_water') return { after, hydration: HYDRATION.freshRelief }
  if (target.kind === 'berry_safe') return { after, nutrition: RESOURCES.safeHungerRelief, energy: RESOURCES.safeEnergyGain }
}

/** Compare a diversion with continuing on foot. Only the next action is issued.
 * Every new perception can shorten the stay or disprove the route. */
export function chooseRecovery(view: AgentPerception, body: BodySignals, survival?: SurvivalChoice): Recovery | undefined {
  const here = view.restHere
  if (!here || view.onBurningGround || (view.senses?.air?.pressure ?? 0) >= 0.16 || (here.smokeRate ?? 0) > 0) return
  const action = survival?.decision
  if (action && action.type !== 'move' && action.type !== 'sleep' && action.type !== 'idle') return
  const strain = Math.abs(view.thermalLoad ?? 0)
  const harmful = strain >= THERMAL_STRAIN_DAMAGE
  const serving = provisionBenefit(view, survival)
  const target = survival?.intent.destination
  const chasing = !!target && (survival?.intent.hunt?.id === target.id || view.nearby.some(e => e.kind === 'prey' && e.id === target.id))
  const fixed = !!survival && !survival.intent.searching && !chasing && survival.complete
  const arrival = survival?.arrivalSeconds ?? Infinity
  if (fixed && (arrival <= 2 * DECISION_SECONDS || survival.urgent && survival.intent.need === 'water')) return
  if (!here.protected && !view.restSites?.length && !view.refuges?.length) return

  // Reserve the walk to the known bank. No bank means budgeting a search, not
  // assuming a drink will materialise at the end of the prediction interval.
  const water = travelTimeToProvision(view, 'water') ?? safetyReserve
  const budget = (walk: number) => {
    let time = availablePause(body, walk, water, 'water')
    if (fixed && survival.intent.need === 'food') time = Math.min(time, availablePause(body, walk, arrival, 'food'))
    return time
  }
  if (budget(0) < DECISION_SECONDS) return
  const recovering = here.relievesStrain && Math.abs(here.equilibrium ?? 100) + 1 < strain
  const tired = view.energy < PHYSIOLOGY.fatigueThreshold || body.sleepPressure || view.isSleeping && view.energy < 65 ||
    !survival?.urgent && finishShortRest(view, body)
  if (here.protected && here.relievesStrain && (recovering && strain >= 25 || tired)) {
    const sleep = tired || view.energy < 75
    return { sustained: true, decision: sleep ? { type: 'sleep' } : { type: 'idle', reason: 'thermalRelief' },
      thought: sleep ? 'Ici, je suis protégé. Je reprends des forces avant de repartir.' :
        'Mon corps récupère à couvert. Je reste ici encore un moment.' }
  }
  if (!harmful || here.protected && here.relievesStrain) return
  // When the alternative is to rest here, do not credit it with the warmth of
  // fifteen seconds of uninterrupted walking.
  const onward = !action || action.type === 'sleep' || action.type === 'idle'
    ? outlook(view, body, { stop: { after: 0, seconds: restHorizon, equilibrium: here.equilibrium ?? (view.thermalLoad ?? 0),
        sleepRate: tired ? here.sleepRate : undefined, smokeRate: here.smokeRate } })
    : outlook(view, body, { relief: serving })
  let best: Recovery | undefined
  let bestGain = 0
  for (const site of possibleStops(view, here)) {
    if (!site.recall && site.healthSaved <= 0 && !tired) continue
    const path = routeTo(view, site)
    if (!path?.complete || path.distance < 0.1 || path.dangerSeconds) continue
    const walk = walkingDuration(body, path.seconds)
    const remaining = Math.min(budget(walk), (site.warmthSeconds ?? Infinity) - walk)
    const sustained = !!(site.relievesStrain && (site.protected || site.improvesStrain))
    const urgentTravel = action?.type === 'move' && (survival?.urgent || fixed)
    // A passing step can only earn one step of relief. A genuine recovery
    // requires a credible stopping site and time left before resuming the trip.
    const duration = Math.min(remaining, urgentTravel && !sustained ? DECISION_SECONDS : restHorizon)
    if (duration < DECISION_SECONDS || walk >= restHorizon) continue
    if (urgentTravel && !sustained && (site.immediateHealthSaved ?? 0) <= body.thermalLoss * walk) continue
    const stop = { after: walk, seconds: duration, equilibrium: site.equilibrium ?? (view.thermalLoad ?? 0),
      sleepRate: tired ? site.sleepRate : undefined, smokeRate: site.smokeRate }
    const waiting = outlook(view, body, { stop, relief: serving && { ...serving, after: serving.after + 2 * walk + duration } })
    if (waiting.loss >= view.health) continue
    const benefit = site.equilibrium === undefined
      ? site.healthSaved * duration / restHorizon - body.thermalLoss * walk : onward.loss - waiting.loss
    // Do not chase tiny changes in the wind while following real leads.
    const trip: RefugeTrip | undefined = sustained ? { x: site.x, y: site.y, distance: path.distance,
      against: (view.thermalLoad ?? 0) < 0 ? 'cold' : 'heat' } : undefined
    const prior = view.illuminationMind?.refugeTrip
    const approaching = trip && prior && prior.against === trip.against && sameRefuge(prior, trip) &&
      path.distance + 0.05 < prior.distance && view.lastAction?.kind === 'move' && view.lastAction.distance > 0
    const progressCost = fixed && !approaching ? 0.5 * (2 * walk + duration) : DECISION_SECONDS * 0.15
    const gain = benefit * (site.recall ?? 1) - progressCost
    if (gain <= bestGain) continue
    bestGain = gain
    best = { sustained, trip, decision: { type: 'move', reason: site.recall ? 'thermalRecall' : 'anticipateExposure',
      direction: path.direction, waypoint: path.waypoint },
      thought: site.recall ? 'Je retourne vérifier si le lieu où je me sentais mieux peut encore me protéger.' :
        site.protected ? 'Je peux atteindre un abri et récupérer avant de repartir.' :
        'Je rejoins un endroit où mon corps sera moins exposé.' }
  }
  return best
}
