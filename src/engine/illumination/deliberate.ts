import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { MAX_THERMAL_DAMAGE_PER_SECOND, THERMAL_STRAIN_DAMAGE } from '../exposure'
import { DECISION_SECONDS, PHYSIOLOGY } from '../constants'
import { CALL_RANGE } from '../brain/collectiveChoice'
import { describeThought } from '../brain/describeThought'
import { chooseProtection } from './protection'
import { chooseEndeavour, offer } from './endeavours'
import { chooseCampCooking } from './campCooking'
import { chooseCanoe } from './canoes'
import { choosePredatorHunt } from './implements'
import { chooseSurvival } from './survival'
import { arrivalRisk, dangerousPredators, escapeRoute, routeOffFire, routeTo } from './routes'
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
  // An approaching body still has to eat or drink. Compare the remaining known leg with its health reserve
  // before letting a one-cell comfort difference repeatedly undo progress to the same supply.
  const destination = survival?.decision.type === 'move' && !survival.intent.searching ? survival.intent.destination : undefined
  const previous = view.illuminationMind?.survival
  const committed = destination?.id && previous && !previous.searching && previous.need === survival?.intent.need &&
    sameProvision(previous.destination, destination) && !view.illuminationMind?.suspended
  const fixedSupply = committed && (view.nearby.some(e => e.id === destination.id && (e.kind === 'berry_safe' || e.kind === 'fresh_water')) ||
    view.campCooking?.supplies.some(s => s.id === destination.id))
  const canFinish = fixedSupply && (survival?.arrivalSeconds ?? Infinity) * MAX_THERMAL_DAMAGE_PER_SECOND < view.health
  const canPauseSupplies = !survival || survival.intent.searching || (!survival.urgent && survival.decision.type === 'move')
  // A concrete means to cover the body is worth doing before an open-ended
  // search for supplies, or before trying another exposed spot.
  if (load <= -THERMAL_STRAIN_DAMAGE && canPauseSupplies) {
    const cover = weatherProtection?.(view)
    if (cover && (!canFinish || cover.type !== 'move')) {
      return select(cover, { interrupted: true, survival: survival?.intent, thought: describeThought(view, cover) })
    }
  }
  if (strain >= THERMAL_STRAIN_DAMAGE && canPauseSupplies && !canFinish) {
    let refuge: ReturnType<typeof routeTo>
    let bestGain = 0
    for (const site of view.restSites ?? []) {
      // A person who must immediately resume a search cannot claim fifteen seconds of rest.
      const saved = survival?.urgent && survival.decision.type === 'move' ? site.immediateHealthSaved ?? 0 : site.healthSaved
      if (saved <= 0) continue
      const path = routeTo(view, site)
      if (!path?.complete || path.distance < 0.1 || path.dangerSeconds) continue
      const travelDamage = path.seconds * MAX_THERMAL_DAMAGE_PER_SECOND
      const gain = saved - travelDamage
      if (travelDamage < view.health && gain > bestGain) {
        refuge = path
        bestGain = gain
      }
    }
    if (refuge) return select({ type: 'move', reason: 'anticipateExposure', direction: refuge.direction, waypoint: refuge.waypoint },
      { thought: 'Je rejoins un endroit où mon corps sera moins exposé.', interrupted: true, survival: survival?.intent })

    if (!survival?.urgent && view.anticipatedRelief) {
      const thought = load < 0 ? 'Le froid me fait du mal. Je gagne un endroit moins exposé.' :
        'La chaleur me fait du mal. Je gagne un endroit moins exposé.'
      return select({ type: 'move', reason: 'anticipateExposure', direction: view.anticipatedRelief.direction, waypoint: view.anticipatedRelief.waypoint },
        { thought, interrupted: true, survival: survival?.intent })
    }
    if (!survival?.urgent && view.recoveringInPlace) {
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
      const travel = Math.max(DECISION_SECONDS, path.seconds)
      const gain = site.energyGain - travel * (site.sleepRate + PHYSIOLOGY.actionEnergyPerSecond * (1 + strain / 200))
      if (gain > bestGain) { best = path; bestGain = gain }
    }
    if (best) return select({ type: 'move', reason: 'anticipateExposure', direction: best.direction, waypoint: best.waypoint },
      { thought: 'Je peux mieux reprendre des forces à cet endroit tout proche. Je le rejoins pour dormir.', interrupted: true, survival: survival.intent })
  }
  const cooking = chooseCampCooking(view, survival)
  if (cooking) return select(cooking.decision, { thought: cooking.thought, camp: cooking.camp })
  if (survival) return select(survival.decision, { thought: survival.reason, survival: survival.intent,
    ...(survival.transport === 'canoe' && { pursuit: 'canoe' }) })
  const cover = weatherProtection?.(view)
  if (cover) return select(cover, { interrupted: true, thought: describeThought(view, cover) })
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
