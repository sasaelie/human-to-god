import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { MAX_THERMAL_DAMAGE_PER_SECOND, THERMAL_STRAIN_DAMAGE } from '../exposure'
import { DECISION_SECONDS, PHYSIOLOGY, HIDE_EXTRACTION_ENERGY } from '../constants'
import { gestureEffort } from '../materials'
import { CALL_RANGE } from '../brain/collectiveChoice'
import { describeThought } from '../brain/describeThought'
import { bodySignals, canRestForEffort, injuryForecast, restBeforeWork, walkingDuration } from '../brain/bodySignals'
import { chooseProtection } from './protection'
import { chooseEndeavour, offer } from './endeavours'
import { chooseCampCooking } from './campCooking'
import { chooseCanoe } from './canoes'
import { choosePredatorHunt } from './implements'
import { chooseSurvival } from './survival'
import { arrivalRisk, dangerousPredators, escapeRoute, explorationRoute, routeOffFire, routeTo } from './routes'
import { safetyReserve, sameProvision } from './knownProvisions'
import type { Intention, ReportIntention } from './mind'

/** Select one executable action. The engine alone settles that action against the world. */
export function deliberate(view: AgentPerception, report?: ReportIntention,
  weatherProtection?: (perception: AgentPerception) => AgentDecision | undefined): AgentDecision | undefined {
  if (!view.illuminated || !view.navigation) return
  function select(action: AgentDecision, intention: Intention): AgentDecision {
    report?.(intention)
    return action
  }
  if (view.canoe?.aboard) {
    const navigation = chooseCanoe(view)
    if (navigation) return select(navigation.decision, { thought: navigation.thought, pursuit: 'canoe' })
    return select({ type: 'idle' }, { thought: 'Je reste à bord et j’observe les passages sur l’eau.', pursuit: 'canoe' })
  }
  const air = view.senses?.air
  if (view.onBurningGround && view.anticipatedRelief) {
    const decision: AgentDecision = { type: 'move', reason: 'anticipateExposure', direction: view.anticipatedRelief.direction,
      waypoint: view.anticipatedRelief.waypoint }
    return select(decision, { interrupted: true, thought: 'Le sol brûle sous mes pieds. Je quitte les flammes.' })
  }
  if (view.onBurningGround) {
    const exit = routeOffFire(view)
    if (exit && exit.distance > 0) return select({ type: 'move', reason: 'anticipateExposure',
      direction: exit.direction, waypoint: exit.waypoint }, { interrupted: true, thought: 'Le sol brûle. Je tente le passage que je distingue.' })
    return select({ type: 'idle' }, { interrupted: true, thought: 'Je suis dans les flammes et je cherche une issue praticable.' })
  }
  if (air && air.pressure >= 0.55) {
    const decision: AgentDecision = { type: 'move', reason: 'seekClearAir', direction: air.direction }
    return select(decision, { interrupted: true, thought: describeThought(view, decision) })
  }
  const threats = dangerousPredators(view)
  const protection = chooseProtection(view, threats.length ? escapeRoute(view, threats) : undefined, peer => routeTo(view, peer, CALL_RANGE - 1))
  // Helping a threatened neighbour can interrupt a hunt; otherwise the equipped hunter assesses the wolf.
  const hunt = protection?.peerId ? undefined : choosePredatorHunt(view)
  if (hunt) return select(hunt.decision, { interrupted: true, thought: hunt.thought })
  if (protection) {
    const danger = arrivalRisk(view, view)
    if (danger < 0.6 && !threats.some(wolf => wolf.inReach)) {
      const drink = chooseSurvival(view)
      if (drink?.intent.need === 'water' && drink.urgent && drink.intent.evidence === 'seen' && drink.complete) {
        const action = drink.decision
        // Drinking here leaves the body in its refuge. Moving is useful only along a safer visible leg.
        const saferPassage = protection.decision.type === 'idle' && drink.transport === 'land' && action.type === 'move' &&
          action.waypoint && arrivalRisk(view, action.waypoint) <= danger && (drink.riskSeconds ?? Infinity) <= safetyReserve * danger
        if (action.type === 'interact' || saferPassage) return select(action, { thought: drink.reason, survival: drink.intent })
      }
    }
    return select(protection.decision, { interrupted: true, thought: protection.reason })
  }
  let other: ReturnType<typeof chooseEndeavour>
  const project = chooseEndeavour(view, view.strategy ? candidate => { other = candidate } : undefined)
  const survival = chooseSurvival(view, view.illuminationMind?.survival, project?.excursionSeconds)
  const load = view.thermalLoad ?? 0
  const strain = Math.abs(load)
  const state = bodySignals(view)
  // An approaching body still has to eat or drink. Compare the remaining known leg with its health reserve
  // before letting a one-cell comfort difference repeatedly undo progress to the same supply.
  const destination = survival?.decision.type === 'move' && !survival.intent.searching ? survival.intent.destination : undefined
  const previous = view.illuminationMind?.survival
  const committed = destination?.id && previous && !previous.searching && previous.need === survival?.intent.need &&
    sameProvision(previous.destination, destination) && !view.illuminationMind?.suspended
  const fixedSupply = committed && (view.nearby.some(e => e.id === destination.id && (e.kind === 'berry_safe' || e.kind === 'fresh_water')) ||
    view.campCooking?.supplies.some(s => s.id === destination.id))
  const cost = survival?.arrivalSeconds !== undefined ? injuryForecast(state, survival.arrivalSeconds) : undefined
  const lethal = cost !== undefined && cost.total >= view.health
  const canFinish = fixedSupply && cost && !lethal
  const travelling = survival?.decision.type === 'move'
  const canPauseSupplies = !survival || survival.intent.searching || (travelling && (!survival.urgent || lethal))
  // A coat travels with its owner. A roof only protects someone who stays under it.
  // Do not repeatedly carry a stationary object one step along a supply or delivery route.
  const inTransit = travelling || (project && delivering(project.decision))
  const protectionHere = () => weatherProtection?.(inTransit && view.shelter ? { ...view, shelter: undefined } : view)
  // A concrete means to cover the body is worth doing before an open-ended
  // search for supplies, or before trying another exposed spot.
  if (load <= -THERMAL_STRAIN_DAMAGE && canPauseSupplies) {
    const cover = protectionHere()
    if (cover && (!canFinish || cover.type !== 'move')) {
      return select(cover, { interrupted: true, survival: survival?.intent, thought: describeThought(view, cover) })
    }
    const hide = view.visibleHide
    const effort = hide?.kind === 'remains' ? HIDE_EXTRACTION_ENERGY : gestureEffort.wear
    if (!view.wornHideId && hide?.inReach && !hide.carryBlocked && !hide.directPathBlocked &&
        view.energy < effort && canRestForEffort(view, state, effort)) {
      return select({ type: 'sleep' }, { interrupted: true, survival: survival?.intent,
        thought: 'Cette peau est à portée. Je reprends juste assez de forces pour me couvrir.' })
    }
  }
  if (strain >= THERMAL_STRAIN_DAMAGE && canPauseSupplies && !canFinish) {
    let refuge: ReturnType<typeof routeTo>
    let bestGain = 0
    for (const site of view.restSites ?? []) {
      // Price a stay only when the person could actually stop to recover here.
      // A little less wind in the next cell cannot keep reversing a supply trip.
      const passing = travelling ? (survival.urgent || !site.relievesStrain) :
        !survival && site.improvesStrain === false && !site.relievesStrain
      const saved = passing ? site.immediateHealthSaved ?? 0 : site.healthSaved
      if (saved <= 0) continue
      const path = routeTo(view, site)
      if (!path?.complete || path.distance < 0.1 || path.dangerSeconds) continue
      const travelDamage = injuryForecast(state, walkingDuration(state, path.seconds)).total
      const gain = saved - travelDamage
      if (travelDamage < view.health && gain > bestGain) {
        refuge = path
        bestGain = gain
      }
    }
    if (refuge) return select({ type: 'move', reason: 'anticipateExposure', direction: refuge.direction, waypoint: refuge.waypoint },
      { thought: 'Je rejoins un endroit où mon corps sera moins exposé.', interrupted: true, survival: survival?.intent })

    if (!travelling && !survival?.urgent && view.anticipatedRelief && view.anticipatedRelief.improvesStrain !== false) {
      const thought = load < 0 ? 'Le froid me fait du mal. Je gagne un endroit moins exposé.' :
        'La chaleur me fait du mal. Je gagne un endroit moins exposé.'
      return select({ type: 'move', reason: 'anticipateExposure', direction: view.anticipatedRelief.direction, waypoint: view.anticipatedRelief.waypoint },
        { thought, interrupted: true, survival: survival?.intent })
    }
    if (!survival?.urgent && (view.recoveringInPlace || view.restHere?.relievesStrain)) {
      const recover: AgentDecision = view.energy < PHYSIOLOGY.fatigueThreshold ? { type: 'sleep' } : { type: 'idle', reason: 'thermalRelief' }
      return select(recover,
        { thought: 'Ici mon corps peut récupérer. Je reste un moment avant de repartir.', interrupted: true, survival: survival?.intent })
    }
  }
  if (survival?.decision.type === 'sleep' && view.restSites?.length) {
    let best: ReturnType<typeof routeTo>
    let bestGain = 0
    for (const site of view.restSites) {
      const path = routeTo(view, site, 0)
      if (!path?.complete || path.distance < 0.1 || path.dangerSeconds || path.seconds * MAX_THERMAL_DAMAGE_PER_SECOND >= view.health) continue
      const travel = Math.max(DECISION_SECONDS, walkingDuration(state, path.seconds))
      if (injuryForecast(state, travel).total >= view.health) continue
      const gain = site.energyGain - travel * (site.sleepRate + state.energyRate)
      if (gain > bestGain) { best = path; bestGain = gain }
    }
    if (best) return select({ type: 'move', reason: 'anticipateExposure', direction: best.direction, waypoint: best.waypoint },
      { thought: 'Je peux mieux reprendre des forces à cet endroit tout proche. Je le rejoins pour dormir.', interrupted: true, survival: survival.intent })
  }
  if ((!survival || (!survival.urgent && travelling && (survival.arrivalSeconds ?? Infinity) > 2 * DECISION_SECONDS)) &&
      restBeforeWork(view, state)) {
    const thought = state.sleepPressure ? 'Je manque de sommeil. Je me repose tant que mes réserves le permettent.' :
      'Je manque d’énergie. Je reprends des forces avant de repartir.'
    return select({ type: 'sleep' }, { thought, interrupted: true, survival: survival?.intent })
  }
  const cooking = !state.alarm && chooseCampCooking(view, survival)
  if (cooking) return select(cooking.decision, { thought: cooking.thought, camp: cooking.camp })
  if (survival) return select(survival.decision, { thought: survival.reason, survival: survival.intent,
    ...(survival.transport === 'canoe' && { pursuit: 'canoe' }) })
  const cover = protectionHere()
  if (cover) return select(cover, { interrupted: true, thought: describeThought(view, cover) })
  if (state.thermalLoss > 0) {
    const path = explorationRoute(view, view.illuminationMind?.survey)
    if (path && !path.dangerSeconds && path.distance > 0.001) {
      return select({ type: 'move', reason: 'explore', direction: path.direction, waypoint: path.waypoint },
        { interrupted: true, survey: path.destination, thought: load < 0 ?
          'Je souffre du froid. Je cherche où me réchauffer.' : 'La chaleur me fait du mal. Je cherche où me rafraîchir.' })
    }
  }
  if (project?.decision.type === 'idle' && project.decision.reason === 'thermalRelief' &&
      view.energy < PHYSIOLOGY.fatigueThreshold && !air && !state.alarm) {
    return select({ type: 'sleep' }, { thought: 'Je profite de cette halte à couvert pour reprendre des forces.' })
  }
  if (view.health < 55 && view.hunger < 35 && (view.thirst ?? 0) < 35 && strain < 20 && !air && !view.onBurningGround) {
    return select({ type: 'sleep' }, { thought: 'Je suis blessé, nourri et à l’abri du danger immédiat. Je me repose pour récupérer.' })
  }
  if ((view.energy < 25 || (view.isSleeping && view.energy < 55)) && Math.abs(view.thermalLoad ?? 0) < 45 && !view.onBurningGround) {
    return select({ type: 'sleep' }, { thought: 'Je peux me reposer ici pour reprendre des forces avant de repartir.' })
  }
  if (project && other && view.strategy && !threats.length && !delivering(project.decision) &&
      !delivering(other.decision) && !(view.carrying && view.illuminationMind?.hutTrip)) {
    // At this point all immediate needs and the local project's survival budget have passed.
    // The other candidate may involve a longer trip. Re-assess its own budget as well.
    const extraTravel = (other.excursionSeconds ?? 0) > (project.excursionSeconds ?? 0)
    if (!extraTravel || !chooseSurvival(view, view.illuminationMind?.survival, other.excursionSeconds)) {
      const pair = [offer(project), offer(other)] as const
      const request = view.strategy.preference
      project.opportunities = pair
      if (request && pair.some(item => item.pursuit === request.goal) &&
          pair.some(item => item.pursuit === request.alternative)) {
        const preferOther = request.goal === other.pursuit
        const work = preferOther ? other : project
        return select(work.decision, { ...work, opportunities: pair,
          comparison: preferOther ? [pair[1], pair[0]] : pair,
          strategic: { local: project.pursuit, requestedAt: request.requestedAt } })
      }
    }
  }
  if (project) return select(project.decision, project)
}

function delivering(decision: AgentDecision): boolean {
  return decision.type === 'move' && !!decision.delivery || decision.type === 'buildHut' ||
    decision.type === 'canoe' && decision.verb === 'supply' || decision.type === 'setHearthPiece'
}
