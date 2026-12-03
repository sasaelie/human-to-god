import type { Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY, RESOURCES, WILDLIFE } from '../constants'
import { humanMetabolicRates } from '../humanMetabolism'
import { SECONDS_PER_DAY } from '../worldUnits'
import { arrivalRisk, explorationRoute, routeTo, type KnownRoute } from './routes'

type Need = 'food' | 'water'
type Destination = Position & { id?: string }
interface CheckedSite extends Position { need: Need; at: number }

export interface SurvivalIntent {
  need: Need
  since: number
  destination?: Destination
  searching?: true
  lastLevel?: number
  rejected?: CheckedSite[]
  preparation?: Position & { steps: number; quality: number; startedAt: number }
  hunt?: { id: string; distance: number; progressAt: number; retryAt?: number }
}

export interface SurvivalChoice {
  intent: SurvivalIntent
  urgent: boolean
  decision: AgentDecision
  reason: string
}

interface Opportunity {
  target: Destination
  decision: AgentDecision
  seconds: number
  cost: number
  riskCost: number
  reason: string
  ready: boolean
}

interface Assessment {
  need: Need
  level: number
  remaining: number
  continuing: boolean
  option?: Opportunity
  due: boolean
  margin: number
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const needName = { water: 'de l’eau douce', food: 'de la nourriture' } as const
const placeName = { water: 'un point d’eau', food: 'un lieu où trouver à manger' } as const
const searchAllowance = SECONDS_PER_DAY / 5
const safetyReserve = SECONDS_PER_DAY / 10

function stillSame(a: Destination | undefined, b: Destination): boolean {
  if (!a) return false
  return a.id && b.id ? a.id === b.id : distance(a, b) < 1
}

function walk(route: KnownRoute): AgentDecision {
  return { type: 'move', direction: route.direction, waypoint: route.waypoint, reason: 'recall' }
}

/** Looking again can disprove a recollection. A ripe berry or a visible spring always supersedes this list. */
function checkedSites(view: AgentPerception, previous?: Readonly<SurvivalIntent>): CheckedSite[] {
  const sites = (previous?.rejected ?? []).filter(site => view.time - site.at < RESOURCES.regrowthSeconds)
  function check(need: Need, site: Position) {
    if (distance(view, site) > 1.5 || sites.some(s => s.need === need && distance(site, s) < 1)) return
    const relevant = view.nearby.some(e => distance(e, site) < 2 && (need === 'water'
      ? e.kind === 'fresh_water' : e.kind === 'prey' || e.kind === 'berry_safe'))
    if (!relevant) sites.push({ need, x: site.x, y: site.y, at: view.time })
  }
  for (const memory of view.spatialMemory) {
    if (memory.kind === 'water' || memory.kind === 'food') check(memory.kind, memory)
  }
  if (previous?.destination && !previous.searching) check(previous.need, previous.destination)
  return sites.slice(-6)
}

/** Measure the remaining known route, so the first steps of a useful detour still count as progress. */
function updateHunt(view: AgentPerception, previous?: Readonly<SurvivalIntent>): SurvivalIntent['hunt'] {
  const prior = previous?.hunt
  if (!prior) return
  const quarry = view.nearby.find(subject => subject.kind === 'prey' && subject.id === prior.id)
  if (prior.retryAt !== undefined) {
    if (view.time < prior.retryAt && !(quarry?.inReach && prior.distance > WILDLIFE.contactRange)) return { ...prior }
    return
  }
  if (!quarry || previous?.destination?.id !== prior.id) return
  const remaining = quarry.inReach ? 0 : routeTo(view, quarry, WILDLIFE.contactRange)?.distance ?? distance(view, quarry)
  if (remaining < prior.distance - 0.08) return { id: quarry.id, distance: remaining, progressAt: view.time }
  if (view.time - prior.progressAt >= 6 * DECISION_SECONDS) return { ...prior, retryAt: view.time + 12 * DECISION_SECONDS }
  return { ...prior }
}

function opportunities(view: AgentPerception, need: Need, checked: readonly CheckedSite[], huntState: SurvivalIntent['hunt'],
  previous?: Readonly<SurvivalIntent>): Opportunity | undefined {
  let best: Opportunity | undefined, fastest: Opportunity | undefined
  const riskHorizon = safetyReserve * (1 + view.dna.caution * 0.5 + (100 - view.health) / 100)
  function offer(target: Destination, decision: AgentDecision, seconds: number, extra: number, reason: string,
    riskCost = arrivalRisk(view, view) * DECISION_SECONDS) {
    // Staying with an identified target is worth one decision interval. A shorter safe alternative can still win.
    const committed = previous?.need === need && stillSame(previous.destination, target)
    const cost = seconds + extra + riskCost - (committed ? DECISION_SECONDS : 0)
    const option = { target, decision, seconds, cost, riskCost, reason, ready: decision.type !== 'move' }
    if (!fastest || seconds < fastest.seconds) fastest = option
    if (!best || cost < best.cost) best = option
  }
  function approach(target: Destination, reach: number, extra: number, reason: string) {
    let path = routeTo(view, target, reach)
    if (path && path.distance <= 0.001) path = routeTo(view, target, 0)
    if (!path || path.distance <= 0.001) return
    const uncertainty = path.complete ? 0 : safetyReserve / 2
    const riskCost = (path.dangerSeconds ?? 0) + riskHorizon * arrivalRisk(view, path.destination)
    offer(target, walk(path), path.seconds + DECISION_SECONDS, extra + uncertainty, reason, riskCost)
  }
  for (const subject of view.nearby) {
    const hunt = subject.kind === 'prey'
    if (need === 'water' ? subject.kind !== 'fresh_water' : subject.kind !== 'berry_safe' && !hunt) continue
    if (hunt && (view.energy < WILDLIFE.huntAttemptEnergy || (huntState?.id === subject.id && huntState.retryAt !== undefined))) continue
    const target = { x: subject.x, y: subject.y, id: subject.id }
    // A mobile prey can escape a hunt. Stationary food needs less time and energy at equal distance.
    const huntCost = hunt ? 4 * DECISION_SECONDS : 0
    if (subject.inReach && !subject.directPathBlocked) {
      offer(target, { type: 'interact', targetId: subject.id }, DECISION_SECONDS, huntCost,
        need === 'water' ? 'Je peux boire ici avant de repartir.' : hunt ? 'Cette proie est à ma portée. J’essaie de la capturer.' : 'Je peux manger cette baie maintenant.')
    } else {
      approach(target, hunt ? WILDLIFE.contactRange : need === 'water' ? HYDRATION.drinkRadius : RESOURCES.eatRadius, huntCost,
        need === 'water' ? 'Je rejoins la berge où j’ai repéré de l’eau douce.' : hunt ? 'J’essaie de rejoindre la proie que je vois.' : 'Je rejoins les baies comestibles que j’ai repérées.')
    }
  }
  if (need === 'food') {
    // Debits, cooking, spoilage and a hunt's outcome belong to the interaction system.
    if (view.basket?.berry === 'berry_safe') offer(view, { type: 'eatStored' }, DECISION_SECONDS, 0.1, 'Je mange la baie que j’avais gardée dans mon panier.')
    for (const portion of view.meals?.portions ?? []) {
      offer({ x: view.x, y: view.y, id: portion.id }, { type: 'eatMeat', targetId: portion.id }, DECISION_SECONDS,
        portion.stage === 'cooked' ? -0.2 : 0.2, portion.stage === 'cooked' ? 'Je mange la viande déjà cuite.' : 'Cette portion est comestible. Je peux manger sans attendre une cuisson.')
    }
    const body = view.meals?.bodyId
    if (body) offer({ x: view.x, y: view.y, id: body }, { type: 'cutMeat', targetId: body }, 2 * DECISION_SECONDS, 0, 'Je peux prélever une portion sur cette dépouille fraîche, puis la manger.')
  }
  // Following a report or the last known position cannot consume an unseen entity.
  // On arrival, the next decision has to find a real target to complete the action.
  function recall(point: Destination, evidence: number) {
    if (distance(view, point) <= 1.5 || checked.some(s => s.need === need && distance(s, point) < 1.5)) return
    if (view.nearby.some(s => (need === 'water' ? s.kind === 'fresh_water' : s.kind === 'berry_safe' || s.kind === 'prey') && distance(s, point) < 1)) return
    approach(point, 1, (2 - evidence) * 3, 'Je retourne vérifier ' + placeName[need] + ' que je connais.')
  }
  if (previous?.need === need && !previous.searching && previous.destination && (!previous.hunt || previous.hunt.id !== previous.destination.id)) recall(previous.destination, 1)
  for (const place of view.spatialMemory) {
    if (place.kind === need && place.strength > 0) recall({ x: place.x, y: place.y }, place.strength)
  }
  if (best && fastest && best !== fastest && fastest.riskCost > best.riskCost + DECISION_SECONDS && best.seconds > fastest.seconds) {
    best.reason += ' Le trajet le plus court m’exposerait davantage au loup.'
  }
  return best
}

function assess(view: AgentPerception, need: Need, option: Opportunity | undefined, other: Opportunity | undefined,
  excursionSeconds: number, previous?: Readonly<SurvivalIntent>): Assessment {
  const water = need === 'water'
  const level = water ? view.thirst ?? HYDRATION.initialThirst : view.hunger
  // Forecast the physical expense of walking in the conditions the traveller currently feels.
  const load = (view.thermalLoad ?? 0) / 100
  const rates = humanMetabolicRates('acting', Math.max(0, load), Math.max(0, -load))
  const rate = water ? rates.thirstRate : rates.hungerRate
  const remaining = (100 - level) / rate
  const travel = option?.seconds ?? searchAllowance
  const serving = water ? HYDRATION.freshRelief : RESOURCES.safeHungerRelief
  // Time for outward travel, obtaining the other resource or doing work, and return.
  const excursion = Math.max(excursionSeconds, other && (water ? view.hunger : view.thirst ?? HYDRATION.initialThirst) >= 35 ? other.seconds : 0)
  const margin = remaining - travel
  const continuing = previous?.need === need && level >= serving * 0.45 && level + 1 >= (previous.lastLevel ?? level)
  const due = continuing || level >= serving * 0.45 && (option?.ready && level >= serving ||
    level >= 60 || margin <= safetyReserve + 2 * excursion || !option && margin <= searchAllowance)
  return { need, level, remaining, continuing, option, due, margin }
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
  if (first.margin <= 0 && second.margin <= 0) {
    // Both gauges may already be causing damage. A more distant meal is not more urgent
    // merely because its journey is longer. Settle a reachable need, then reassess.
    if (!first.option && second.option) return second
    if (!second.option && first.option) return first
    if (first.option && second.option) {
      if (first.option.ready !== second.option.ready) return first.option.ready ? first : second
      const damageRate = (a: Assessment) => a.need === 'water' ? HYDRATION.dehydrationDamagePerSecond : PHYSIOLOGY.starvationDamagePerSecond
      const delayFirst = second.option.seconds * damageRate(first)
      const delaySecond = first.option.seconds * damageRate(second)
      return delayFirst >= delaySecond ? first : second
    }
  }
  if (canPauseFor(first, second)) return first
  if (canPauseFor(second, first)) return second
  // A known reachable meal need not be abandoned for a blind search for water (and vice versa).
  // Allow the detour only when the other budget covers it and an initial search afterwards.
  if (first.option && !second.option && first.option.seconds + safetyReserve < second.remaining) return first
  if (second.option && !first.option && second.option.seconds + safetyReserve < first.remaining) return second
  // Compare time to damage, not the numerical size of gauges that fill at different rates.
  const priority = (a: Assessment) => a.margin - (a.continuing ? DECISION_SECONDS : 0)
  return priority(first) <= priority(second) ? first : second
}

/** Revelation supplies physical knowledge. Destinations can only come from perception and individual memory. */
export function chooseSurvival(view: AgentPerception, previous?: Readonly<SurvivalIntent>, excursionSeconds = 0): SurvivalChoice | undefined {
  if (!view.illuminated || !view.navigation) return
  if (view.hunger < RESOURCES.safeHungerRelief * 0.45 && (view.thirst ?? HYDRATION.initialThirst) < HYDRATION.freshRelief * 0.45) return
  const checked = checkedSites(view, previous)
  const hunt = updateHunt(view, previous)
  const water = opportunities(view, 'water', checked, hunt, previous)
  const food = opportunities(view, 'food', checked, hunt, previous)
  const hydration = assess(view, 'water', water, food, excursionSeconds, previous)
  const nutrition = assess(view, 'food', food, water, excursionSeconds, previous)
  const chosen = morePressing(hydration, nutrition)
  if (!chosen.due) return
  const intent: SurvivalIntent = {
    need: chosen.need, since: previous?.need === chosen.need ? previous.since : view.time, lastLevel: chosen.level,
    ...(checked.length && { rejected: checked }),
    ...(hunt?.retryAt !== undefined && { hunt }),
  }
  const urgent = chosen.margin <= safetyReserve
  const changedHunt = chosen.need === 'food' && hunt?.retryAt !== undefined ? 'La chasse n’aboutit pas. ' : ''
  // At zero energy the traveller can still walk, but can neither hunt nor cut food.
  // When there is no attainable meal, a short real rest makes those actions possible again.
  const huntingReserve = WILDLIFE.huntAttemptEnergy + 4 * DECISION_SECONDS * PHYSIOLOGY.actionEnergyPerSecond
  if (chosen.need === 'food' && !chosen.option && !view.onBurningGround &&
      (view.energy < WILDLIFE.huntAttemptEnergy || (view.isSleeping && view.energy < huntingReserve))) {
    intent.searching = true
    return { intent, urgent, decision: { type: 'sleep' }, reason: 'Je suis trop épuisé pour chasser. Je reprends des forces avant de continuer ma recherche.' }
  }
  if (chosen.option) {
    const { target, decision, reason } = chosen.option
    // Detach coordinates even for a portion in hand. No perception or map is persisted.
    intent.destination = { x: target.x, y: target.y, ...(target.id && { id: target.id }) }
    const quarry = view.nearby.find(subject => subject.kind === 'prey' && subject.id === target.id)
    if (quarry) {
      intent.hunt = hunt?.id === quarry.id && hunt.retryAt === undefined ? hunt : {
        id: quarry.id, distance: quarry.inReach ? 0 : routeTo(view, quarry, WILDLIFE.contactRange)?.distance ?? distance(view, quarry), progressAt: view.time,
      }
    }
    return { intent, urgent, decision, reason: changedHunt + reason }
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
    if (action && view.energy >= WILDLIFE.huntAttemptEnergy + 2 && !hydration.due &&
        steps < 3 && view.time - startedAt < safetyReserve &&
        chosen.remaining + view.health / PHYSIOLOGY.starvationDamagePerSecond > safetyReserve) {
      intent.preparation = { x: view.x, y: view.y, steps: steps + 1, quality, startedAt }
      return { intent, urgent, decision: { type: 'manipulate', action },
        reason: 'Je n’ai repéré aucun repas. Je peux améliorer ici un outil pour ma prochaine chasse.' }
    }
  }
  const route = explorationRoute(view, previous?.need === chosen.need && previous.searching ? previous.destination : undefined)
  if (route && route.distance > 0.001) {
    intent.destination = { ...route.destination }
    return { intent, urgent, decision: walk(route), reason: changedHunt + 'Je cherche ' + needName[chosen.need] + ' dans une direction accessible.' }
  }
  return { intent, urgent, decision: view.energy < PHYSIOLOGY.fatigueThreshold ? { type: 'sleep' } : { type: 'idle' }, reason: 'Je cherche ' + needName[chosen.need] + '. Depuis ici, je ne vois aucun passage sûr.' }
}
