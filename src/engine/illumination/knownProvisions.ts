import { travelValue } from '../brain/routeLearning'
import { bodySignals, injuryForecast, walkingDuration } from '../brain/bodySignals'
import { preparationDelay } from '../brain/outlook'
import { foragingClues } from '../brain/foragingMemory'
import type { Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { CONTACT_LIMIT, DECISION_SECONDS, HYDRATION, RESOURCES, WILDLIFE } from '../constants'
import { materialReach } from '../materials'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { SECONDS_PER_DAY } from '../worldUnits'
import { resourcePassages } from './canoes'
import { arrivalRisk, observesCell, routeTo } from './routes'

export type Need = 'food' | 'water'
type Destination = Position & { id?: string }
interface CheckedSite extends Position { need: Need; at: number }

export interface SurvivalIntent {
  need: Need
  since: number
  destination?: Destination
  evidence?: Opportunity['evidence']
  searching?: true
  lastLevel?: number
  rejected?: CheckedSite[]
  preparation?: Position & { steps: number; quality: number; startedAt: number }
  hunt?: { id: string; distance: number; progressAt: number; retryAt?: number }
}

export interface Opportunity {
  target: Destination
  decision: AgentDecision
  seconds: number
  cost: number
  riskCost: number
  complete: boolean
  reason: string
  ready: boolean
  evidence: 'seen' | 'remembered' | 'reported'
  mode: 'land' | 'canoe'
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
export const pursuitAllowance = 4 * DECISION_SECONDS
const placeName = { water: 'un point d’eau', food: 'un lieu où trouver à manger' } as const
export const safetyReserve = SECONDS_PER_DAY / 10

export function sameProvision(a: Destination | undefined, b: Destination): boolean {
  if (!a) return false
  return a.id && b.id ? a.id === b.id : distance(a, b) < 1
}

/** Food sightings cover visible entities. Water sightings group distant banks, so only verify emptiness at contact. */
export function disprovedResource(view: AgentPerception, need: Need, site: Readonly<Position>): boolean {
  const radius = need === 'water' ? 1.5 : SIGHT_RADIUS - RESOURCES.eatRadius
  if (distance(view, site) > radius || !observesCell(view, site)) return false
  return !supplySeenAt(view, need, site)
}

function supplySeenAt(view: AgentPerception, need: Need, site: Readonly<Position>): boolean {
  if (need === 'food' && view.campCooking?.supplies.some(s => !s.held && (s.kind === 'body' || s.kind === 'raw' || s.kind === 'cooked') &&
      distance(s, site) <= RESOURCES.eatRadius)) return true
  return view.nearby.some(e => distance(e, site) <= (need === 'water' ? HYDRATION.drinkRadius : RESOURCES.eatRadius) &&
    (need === 'water' ? e.kind === 'fresh_water' : e.kind === 'berry_safe' || e.kind === 'prey'))
}

function checkedSites(view: AgentPerception, previous?: Readonly<SurvivalIntent>): CheckedSite[] {
  const prior = view.illuminationMind?.checkedSites ?? previous?.rejected ?? []
  const sites = prior.filter(site => view.time - site.at < RESOURCES.regrowthSeconds)
  function check(need: Need, site: Position) {
    if (!sites.some(s => s.need === need && distance(site, s) < 1) && disprovedResource(view, need, site))
      sites.push({ need, x: site.x, y: site.y, at: view.time })
  }
  for (const site of view.illuminationMind?.landmarks ?? []) check(site.kind, site)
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
    if (view.time < prior.retryAt && !(quarry?.inReach && prior.distance > CONTACT_LIMIT.wildlife)) return { ...prior }
    return
  }
  if (!quarry || previous?.destination?.id !== prior.id) return
  const remaining = quarry.inReach ? 0 : routeTo(view, quarry, WILDLIFE.contactRange)?.distance ?? distance(view, quarry)
  if (remaining < prior.distance - 0.08) return { id: quarry.id, distance: remaining, progressAt: view.time }
  if (view.time - prior.progressAt >= 6 * DECISION_SECONDS) return { ...prior, retryAt: view.time + 12 * DECISION_SECONDS }
  return { ...prior }
}

function opportunities(view: AgentPerception, need: Need, checked: readonly CheckedSite[], huntState: SurvivalIntent['hunt'],
  previous?: Readonly<SurvivalIntent>): { best?: Opportunity; returnSupply?: Opportunity; huntReserve?: number } {
  let best: Opportunity | undefined, fastest: Opportunity | undefined, returnSupply: Opportunity | undefined
  let huntReserve: number | undefined, bestRank = Infinity
  const state = bodySignals(view)
  const riskHorizon = safetyReserve * (1 + view.dna.caution * 0.5 + (100 - view.health) / 100)
  function offer(target: Destination, decision: AgentDecision, seconds: number, extra: number, reason: string,
    riskCost = arrivalRisk(view, view) * DECISION_SECONDS, canBudget = true, evidence: Opportunity['evidence'] = 'seen',
    mode: Opportunity['mode'] = 'land', complete = true) {
    // Staying with an identified target is worth one decision interval. A shorter safe alternative can still win.
    const committed = previous?.need === need && !previous.searching && sameProvision(previous.destination, target)
    const learned = decision.type === 'move' && mode === 'land' && complete && riskCost === 0 && !committed
      ? 0.45 * travelValue(view, decision.direction) : 0
    // The estimated value can decide between routes. It cannot change a vital deadline or reserve.
    const harm = decision.type === 'move' ? injuryForecast(state, seconds) : undefined
    // A fatal projection cannot finance an outing. A visible last resort can still be
    // approached when no safer choice exists, but do not chase a lethal, unverified lead.
    const fatal = harm && harm.total >= view.health
    // At the current pace, even filling the other reserve at its source
    // may not cover one outbound leg. Do not send the observer back to
    // refill forever for an unverified lead. This is only a cost estimate,
    // never a claim that the remembered place is empty or inaccessible.
    const otherRate = need === 'water' ? state.hungerRate : state.thirstRate
    if (evidence !== 'seen' && (fatal || seconds * otherRate > 100)) return
    const cost = seconds + extra + riskCost + (harm?.total ?? 0) - (committed ? DECISION_SECONDS : 0)
    const rank = cost - learned
    const option = { target, decision, seconds, cost, riskCost, complete, reason,
      ready: mode === 'land' && decision.type !== 'move' && decision.type !== 'sleep', evidence, mode }
    if (!fastest || seconds < fastest.seconds) fastest = option
    if (!best || rank < bestRank) { best = option; bestRank = rank }
    if (canBudget && !fatal && (!returnSupply || cost < returnSupply.cost)) returnSupply = option
  }
  function canPursue(id: string | undefined, seconds: number): boolean {
    // The remaining path still costs energy after the first step, especially if the prey fled.
    const expected = WILDLIFE.huntAttemptEnergy + seconds * state.energyRate
    if (view.energy >= expected) return true
    // A sighting is a lead. It cannot force the traveller to wait for an animal they cannot see.
    if (id !== undefined) huntReserve = Math.min(huntReserve ?? Infinity, expected)
    return false
  }
  function approach(target: Destination, reach: number, extra: number, reason: string,
    options: { hunt?: boolean; recall?: Opportunity['evidence']; subjectId?: string; cutting?: boolean; uncertainFood?: boolean; contact?: Readonly<Position> } = {}) {
    const direct = options.contact && routeTo(view, options.contact)
    // The local contact comes from the same observation as drinking or harvesting. A detour can
    // still provide a safer bank when the direct approach ends near danger.
    let path = direct?.complete && !direct.dangerSeconds && !arrivalRisk(view, direct.destination)
      ? direct : routeTo(view, target, reach)
    if (path && path.distance <= 0.001) path = routeTo(view, target, 0)
    if (!path || path.distance <= 0.001) return
    const travel = walkingDuration(state, path.seconds)
    if (options.hunt && !canPursue(target.id, travel)) return
    const wait = options.cutting ? preparationDelay(view, state, travel, view.campCooking?.cutEnergy ?? 0) : 0
    if (!Number.isFinite(wait)) return
    const uncertainty = path.complete ? 0 : safetyReserve / 2
    const riskCost = (path.dangerSeconds ?? 0) + riskHorizon * arrivalRisk(view, path.destination)
    const decision: AgentDecision = { type: 'move', direction: path.direction, waypoint: path.waypoint,
      reason: options.recall ? 'recall' : 'approach', ...(options.subjectId && { targetId: options.subjectId }) }
    const acquisition = DECISION_SECONDS + (options.hunt ? pursuitAllowance : options.cutting ? DECISION_SECONDS : 0)
    // A thirsty person may inspect an unconfirmed bank on terrain already in sight.
    // Planning an optional outing cannot reserve water there just because of that old report.
    // A meal that still requires resting can be a survival goal. It cannot
    // underwrite a separate outing before the required energy is available.
    const canBudget = wait === 0 && path.complete && !options.uncertainFood && (!options.recall || !observesCell(view, target))
    offer(target, decision, travel + wait + acquisition, extra + uncertainty, reason, riskCost, canBudget, options.recall, 'land', path.complete)
  }
  for (const subject of view.nearby) {
    const hunt = subject.kind === 'prey'
    if (need === 'water' ? subject.kind !== 'fresh_water' : subject.kind !== 'berry_safe' && !hunt) continue
    if (hunt && huntState?.id === subject.id && huntState.retryAt !== undefined) continue
    const target = { x: subject.x, y: subject.y, id: subject.id }
    // A mobile prey can escape a hunt. Stationary food needs less time and energy at equal distance.
    const huntCost = hunt ? pursuitAllowance : 0
    if (subject.inReach && !subject.directPathBlocked) {
      if (hunt && !canPursue(subject.id, 0)) continue
      offer(target, { type: 'interact', targetId: subject.id }, DECISION_SECONDS + huntCost, 0,
        need === 'water' ? 'Je peux boire ici avant de repartir.' : hunt ? 'Cette proie est à ma portée. J’essaie de la capturer.' : 'Je peux manger cette baie maintenant.')
    } else {
      approach(target, hunt ? WILDLIFE.contactRange : (need === 'water' ? HYDRATION.drinkRadius : RESOURCES.eatRadius) - 0.05, 0,
        need === 'water' ? 'Je rejoins la berge où j’ai repéré de l’eau douce.' : hunt ? 'J’essaie de rejoindre la proie que je vois.' : 'Je rejoins les baies comestibles que j’ai repérées.',
        { hunt, subjectId: subject.id, contact: subject.contact })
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
    const camp = view.campCooking
    if (camp) for (const piece of camp.supplies) {
      if (piece.held || (piece.kind !== 'body' && piece.kind !== 'cooked' && piece.kind !== 'raw')) continue
      if (piece.kind === 'body' && camp.freeKg < piece.mass) continue
      if (piece.atHand) {
        if (piece.kind === 'body' && !body && view.energy < camp.cutEnergy) {
          const wait = preparationDelay(view, state, 0, camp.cutEnergy)
          if (Number.isFinite(wait)) offer(piece, { type: 'sleep' }, wait + 2 * DECISION_SECONDS, 0,
            'Je reprends juste assez de forces pour prélever une portion sur la dépouille à portée.',
            arrivalRisk(view, view) * wait, false)
        }
        continue
      }
      approach(piece, materialReach * 0.95, 0,
        piece.kind === 'body' ? 'Je vais prélever de quoi manger sur la dépouille que je vois.' : 'Je rejoins la portion comestible que je vois au sol.',
        { cutting: piece.kind === 'body' })
    }
  }
  // Following a report or the last known position cannot consume an unseen entity.
  // On arrival, the next decision has to find a real target to complete the action.
  function recall(point: Destination, confidence: number, source: Opportunity['evidence']) {
    if (distance(view, point) <= 1.5 || disprovedResource(view, need, point) || checked.some(s => s.need === need && distance(s, point) < 1.5)) return
    // Visible supplies already competed above with their actual routes and requirements.
    // A report near an inaccessible or exhausted prey must not offer a second, cheaper route to the same area.
    if (supplySeenAt(view, need, point)) return
    approach(point, 1, (2 - confidence) * 3, 'Je retourne vérifier ' + placeName[need] +
      (source === 'reported' ? ' qu’on m’a indiqué.' : ' que je connais.'), { recall: source })
  }
  // A mobile animal or perishable portion is a lead, never a reserve for a later expedition.
  if (need === 'food') for (const { site, subject, confidence } of foragingClues(view)) {
    const hunt = subject === 'prey'
    if (hunt && (view.energy < WILDLIFE.huntAttemptEnergy || (huntState?.retryAt !== undefined && huntState.id === site.id))) continue
    // Keep only the seen position. Walking and acquisition cost the same energy as for a visible prey.
    const uncertainty = DECISION_SECONDS + (1 - confidence) * (hunt ? pursuitAllowance : DECISION_SECONDS)
    approach({ x: site.x, y: site.y }, hunt ? WILDLIFE.contactRange : materialReach * 0.95, uncertainty,
      hunt ? 'Je vais vérifier le dernier endroit où j’ai vu du gibier.' : 'Je vais vérifier la viande que j’ai vue.',
      { recall: 'remembered', uncertainFood: true, hunt })
  }
  if (previous?.need === need && previous.evidence !== 'remembered' && !previous.searching && previous.destination && (!previous.hunt || previous.hunt.id !== previous.destination.id)) {
    recall(previous.destination, 1, previous.evidence === 'reported' ? 'reported' : 'remembered')
  }
  for (const place of view.spatialMemory) {
    if (place.kind === need && place.strength > 0) recall(place, place.strength, place.source === 'reported' ? 'reported' : 'remembered')
  }
  for (const landmark of view.illuminationMind?.landmarks ?? []) {
    if (landmark.kind === need) recall(landmark, 0.75, 'remembered')
  }
  for (const crossing of resourcePassages(view, need)) {
    offer(crossing.target, crossing.decision, crossing.seconds, 0, crossing.reason, crossing.dangerSeconds, true, 'seen', 'canoe')
  }
  if (best && fastest && best !== fastest && fastest.riskCost > best.riskCost + DECISION_SECONDS && best.seconds > fastest.seconds) {
    best.reason += ' Le trajet le plus court m’exposerait davantage au loup.'
  }
  return { best, returnSupply, huntReserve }
}

interface Provisions {
  previous?: Readonly<SurvivalIntent>
  checked: CheckedSite[]
  hunt: SurvivalIntent['hunt']
  food: ReturnType<typeof opportunities>
  water: ReturnType<typeof opportunities>
}

// The same perception serves social projects, exploration and the final physiological decision.
const estimates = new WeakMap<AgentPerception, Provisions>()

export function provisionOptions(view: AgentPerception, previous = view.illuminationMind?.survival): Provisions {
  const cached = estimates.get(view)
  if (cached && cached.previous === previous) return cached
  const checked = checkedSites(view, previous)
  const hunt = updateHunt(view, previous)
  const options = { previous, checked, hunt,
    food: opportunities(view, 'food', checked, hunt, previous),
    water: opportunities(view, 'water', checked, hunt, previous) }
  estimates.set(view, options)
  return options
}

/** Time until the provision can be used, excluding the final act of eating or drinking. */
export function travelTimeToProvision(view: AgentPerception, need: Need): number | undefined {
  const option = provisionOptions(view)[need].returnSupply
  return option && option.seconds - DECISION_SECONDS
}
