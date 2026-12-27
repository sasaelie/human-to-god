import type { Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY, RESOURCES, WILDLIFE } from '../constants'
import { bodySignals, canRestForEffort, type BodySignals } from '../brain/bodySignals'
import { SECONDS_PER_DAY } from '../worldUnits'
import { provisionOptions, pursuitAllowance, safetyReserve, sameProvision, type Need, type Opportunity, type SurvivalIntent } from './knownProvisions'
import { explorationRoute, routeTo } from './routes'

export { disprovedResource, type SurvivalIntent } from './knownProvisions'

export interface SurvivalChoice {
  intent: SurvivalIntent
  urgent: boolean
  arrivalSeconds?: number
  riskSeconds?: number
  complete?: boolean
  transport?: Opportunity['mode']
  decision: AgentDecision
  reason: string
}

interface Assessment {
  need: Need
  level: number
  remaining: number
  continuing: boolean
  sameTrip: boolean
  replenishedTime: number
  option?: Opportunity
  due: boolean
  margin: number
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const needName = { water: 'de l’eau douce', food: 'de la nourriture' } as const
const searchAllowance = SECONDS_PER_DAY / 5

function assess(view: AgentPerception, state: BodySignals, need: Need, option: Opportunity | undefined, other: Opportunity | undefined,
  excursionSeconds: number, previous?: Readonly<SurvivalIntent>): Assessment {
  const water = need === 'water'
  const level = water ? view.thirst ?? HYDRATION.initialThirst : view.hunger
  // Forecast the physical expense of walking in the conditions the traveller currently feels.
  const remaining = water ? state.waterTime : state.foodTime
  const travel = option?.seconds ?? searchAllowance
  const serving = water ? HYDRATION.freshRelief : RESOURCES.safeHungerRelief
  // Time for outward travel, obtaining the other resource or doing work, and return.
  const excursion = Math.max(excursionSeconds, other && (water ? view.hunger : view.thirst ?? HYDRATION.initialThirst) >= 35 ? other.seconds : 0)
  const margin = remaining - travel
  const continuing = previous?.need === need && level >= serving * 0.45 && level + 1 >= (previous.lastLevel ?? level)
  const due = continuing || level >= serving * 0.45 && (option?.ready && level >= serving ||
    level >= 60 || margin <= safetyReserve + 2 * excursion || !option && margin <= searchAllowance)
  const sameTrip = !!(continuing && !previous?.searching && option?.complete && option.mode === 'land' &&
    sameProvision(previous?.destination, option.target))
  const rate = water ? state.thirstRate : state.hungerRate
  // Even a full serving cannot push this reserve above 100. Count only what
  // the traveller could have left after reaching and using the other site.
  const replenishedTime = Math.min(100 / rate, Math.max(0, margin) + serving / rate)
  return { need, level, remaining, continuing, sameTrip, replenishedTime, option, due, margin }
}

/** A round trip may exceed the capacity of a full reserve. In that case,
 * repeatedly turning back to top up will never make the trip feasible.
 * Stay on a critical lead only if the other reserve covers its outward leg
 * with a margin. Reconsider as soon as the conditions or target change. */
function preserveLeg(goal: Assessment, detour: Assessment, between: number) {
  if (!goal.sameTrip || !goal.option || !detour.option || detour.option.ready ||
      goal.margin > safetyReserve || detour.remaining < goal.option.seconds + safetyReserve ||
      detour.margin <= safetyReserve || goal.option.riskCost > 0) return false
  const extraTravel = detour.option.seconds + between - goal.option.seconds
  const timeGained = detour.replenishedTime - detour.margin
  return timeGained <= extraTravel || detour.replenishedTime < 2 * between
}

function morePressing(first: Assessment, second: Assessment): Assessment {
  if (!first.due) return second
  if (!second.due) return first
  // Take a nearby meal or drink while passing if the single gesture leaves time for the other trip.
  // A guaranteed serving also pays off when the alternative is an open-ended search.
  function canPauseFor(a: Assessment, b: Assessment): boolean {
    return !!a.option?.ready && !b.option?.ready && (!b.option || a.option.seconds + b.option.seconds < b.remaining ||
      a.margin <= b.margin)
  }
  if (canPauseFor(first, second)) return first
  if (canPauseFor(second, first)) return second
  if (first.option || second.option) {
    // When both places are known, allow for returning through the current position. Otherwise,
    // price just one round of searching. It never makes an unknown resource a reserve.
    const timeA = first.option?.seconds ?? searchAllowance, timeB = second.option?.seconds ?? searchAllowance
    const both = first.option && second.option
    const between = Math.max(DECISION_SECONDS, timeA + timeB - DECISION_SECONDS)
    if (preserveLeg(first, second, between)) return first
    if (preserveLeg(second, first, between)) return second
    const damage = (at: number, a: Assessment) => Math.max(0, at - a.remaining) *
      (a.need === 'water' ? HYDRATION.dehydrationDamagePerSecond : PHYSIOLOGY.starvationDamagePerSecond)
    const aFirst = damage(timeA, first) + damage(timeA + (both ? between : timeB), second)
    const bFirst = damage(timeB, second) + damage(timeB + (both ? between : timeA), first)
    const tolerance = DECISION_SECONDS * PHYSIOLOGY.starvationDamagePerSecond
    if (Math.abs(aFirst - bFirst) > tolerance) return aFirst < bFirst ? first : second
    // Equal predicted harm favours a real lead over a blind search. A closer approach cannot
    // undo an ongoing journey just because it is now feasible.
    if (!first.option || !second.option) return first.option ? first : second
    if (first.continuing !== second.continuing) return first.continuing ? first : second
    if (first.option.ready !== second.option.ready) return first.option.ready ? first : second
    return first.remaining <= second.remaining ? first : second
  }
  // Compare time to damage, not the numerical size of gauges that fill at different rates.
  const priority = (a: Assessment) => a.margin - (a.continuing ? DECISION_SECONDS : 0)
  return priority(first) <= priority(second) ? first : second
}

/** Revelation supplies physical knowledge. Destinations can only come from perception and individual memory. */
export function chooseSurvival(view: AgentPerception, previous: Readonly<SurvivalIntent> | undefined = view.illuminationMind?.survival, excursionSeconds = 0): SurvivalChoice | undefined {
  if (!view.illuminated || !view.navigation) return
  if (view.hunger < RESOURCES.safeHungerRelief * 0.45 && (view.thirst ?? HYDRATION.initialThirst) < HYDRATION.freshRelief * 0.45) return
  const { checked, hunt, water: { best: water }, food: { best: food, huntReserve } } = provisionOptions(view, previous)
  const state = bodySignals(view)
  const hydration = assess(view, state, 'water', water, food, excursionSeconds, previous)
  const nutrition = assess(view, state, 'food', food, water, excursionSeconds, previous)
  let chosen = morePressing(hydration, nutrition)
  if (!chosen.due) return
  const search = !chosen.option && explorationRoute(view, previous?.need === chosen.need && previous.searching ? previous.destination : undefined)
  // When the more pressing need has no tractable next action, finish the other useful task.
  const alternate = chosen === hydration ? nutrition : hydration
  if (!chosen.option && !search && alternate.due && alternate.option?.complete) chosen = alternate
  const intent: SurvivalIntent = {
    need: chosen.need, since: previous?.need === chosen.need ? previous.since : view.time, lastLevel: chosen.level,
    ...(checked.length && { rejected: checked }),
    ...(hunt?.retryAt !== undefined && { hunt }),
  }
  const urgent = chosen.margin <= safetyReserve
  const changedHunt = chosen.need === 'food' && hunt?.retryAt !== undefined ? 'La chasse n’aboutit pas. ' : ''
  // At zero energy the traveller can still walk, but can neither hunt nor cut food.
  // When there is no attainable meal, a short real rest makes those actions possible again.
  const huntingReserve = huntReserve ?? (WILDLIFE.huntAttemptEnergy + pursuitAllowance * PHYSIOLOGY.actionEnergyPerSecond)
  // A distant, moving prey cannot justify waiting through a long, harmful recovery.
  const briefWait = !view.restHere || view.restHere.relievesStrain || huntingReserve <= WILDLIFE.huntAttemptEnergy ||
    huntingReserve <= view.energy + pursuitAllowance * view.restHere.sleepRate
  if (chosen.need === 'food' && !chosen.option && briefWait && canRestForEffort(view, state, huntReserve) &&
      (view.energy < WILDLIFE.huntAttemptEnergy || ((huntReserve !== undefined || view.isSleeping) && view.energy < huntingReserve))) {
    intent.searching = true
    return { intent, urgent, decision: { type: 'sleep' }, reason: 'Je suis trop épuisé pour chasser. Je reprends des forces avant de continuer ma recherche.' }
  }
  if (chosen.option) {
    const { target, decision, reason } = chosen.option
    // A meal in hand travels with its owner; eating it does not mark a place to return to.
    const carried = decision.type === 'eatStored' || (decision.type === 'eatMeat' &&
      view.meals?.portions.some(piece => piece.id === decision.targetId && piece.held))
    if (!carried) {
      intent.destination = { x: target.x, y: target.y, ...(target.id && { id: target.id }) }
      intent.evidence = chosen.option.evidence
    }
    const quarry = view.nearby.find(subject => subject.kind === 'prey' && subject.id === target.id)
    if (quarry) {
      intent.hunt = hunt?.id === quarry.id && hunt.retryAt === undefined ? hunt : {
        id: quarry.id, distance: quarry.inReach ? 0 : routeTo(view, quarry, WILDLIFE.contactRange)?.distance ?? distance(view, quarry), progressAt: view.time,
      }
    }
    return { intent, urgent, decision, arrivalSeconds: chosen.option.seconds, riskSeconds: chosen.option.riskCost,
      complete: chosen.option.complete, transport: chosen.option.mode, reason: changedHunt + reason }
  }
  intent.searching = true
  if (chosen.need === 'food') {
    // When no food has been located, a usable local implement can make the next hunt possible.
    // Count unsuccessful gestures even if the resolver cannot take a stale piece. Only a
    // real quality gain renews the short budget at this spot, within a total time limit.
    const action = view.implement?.preparation
    const old = previous?.preparation
    const sameSite = old && distance(view, old) <= RESOURCES.eatRadius
    const quality = view.implement?.quality ?? 0
    const steps = sameSite && quality <= old.quality + 0.001 ? old.steps : 0
    const startedAt = sameSite ? old.startedAt : view.time
    if (sameSite) intent.preparation = { ...old }
    if (action && !urgent && view.energy >= PHYSIOLOGY.fatigueThreshold && !hydration.due &&
        steps < 3 && view.time - startedAt < safetyReserve) {
      intent.preparation = { x: view.x, y: view.y, steps: steps + 1, quality, startedAt }
      return { intent, urgent, decision: { type: 'manipulate', action },
        reason: 'Je n’ai repéré aucun repas. Je peux améliorer ici un outil pour ma prochaine chasse.' }
    }
  }
  if (search && search.distance > 0.001) {
    intent.destination = { ...search.destination }
    return { intent, urgent, decision: { type: 'move', direction: search.direction, waypoint: search.waypoint, reason: 'explore' }, reason: changedHunt + 'Je cherche ' + needName[chosen.need] + ' dans une direction accessible.' }
  }
  const canRecover = canRestForEffort(view, state) || (view.recoveringInPlace && !view.onBurningGround && (view.senses?.air?.pressure ?? 0) < 0.16)
  const rest = view.energy < PHYSIOLOGY.fatigueThreshold && canRecover
  return { intent, urgent, decision: rest ? { type: 'sleep' } : { type: 'idle' },
    reason: 'Je cherche ' + needName[chosen.need] + '. ' + (rest ? 'Sans piste accessible, je reprends des forces ici.' :
      'Je ne repère plus de nouvelle piste accessible pour le moment.') }
}
