import type { MaterialKind, MaterialOpportunity } from '../../types/materials'
import { DECISION_SECONDS, PHYSIOLOGY } from '../constants'
import { THERMAL_STRAIN_DAMAGE } from '../exposure'
import { humanMetabolicRates } from '../humanMetabolism'
import { routeToObservedPlace } from '../illumination/routes'
import { materialReach, MATERIAL_HAND_LIMIT } from '../materials'
import { SECONDS_PER_DAY } from '../worldUnits'
import type { AgentDecision, AgentPerception } from './AgentBrain'
import { samePractice } from './materialLearning'
import { availableLocationSighting, type LocationObservation, type LocationSighting } from './resourceSightings'

interface InvestigationChoice {
  decision: AgentDecision
  score: number
  trialWeight: number
}

type MaterialLocation = Extract<LocationObservation, { family: 'material' }>
const handlingPause = 8 * DECISION_SECONDS
const handlingByView = new WeakMap<AgentPerception, ReadonlySet<string>>()
const noRecentHandling: ReadonlySet<string> = new Set()
const materialKey = (id: string, kind: MaterialKind) => `${kind}/${id}`

function isMaterialSite(site: LocationObservation): site is MaterialLocation {
  // Edible portions already compete in the policy for meals.
  return site.family === 'material' && site.kind !== 'meat' && site.stock !== 'carried'
}

function reversal(view: AgentPerception, action: Readonly<MaterialOpportunity>): boolean {
  const previous = view.lastAction
  if (previous?.kind !== 'manipulate' || !previous.effect?.success || view.time - previous.at > 2 * DECISION_SECONDS) return false
  if (previous.action.targetId === action.targetId) {
    if (action.gesture === 'take' && previous.action.gesture === 'drop') return true
    if (action.gesture === 'drop' && previous.action.gesture === 'take') return true
  }
  return action.gesture === 'drop' && previous.action.gesture === 'detach' && previous.effect.material === action.material
}

function recentHandling(view: AgentPerception): ReadonlySet<string> {
  const cached = handlingByView.get(view)
  if (cached) return cached
  let handled: Set<string> | undefined
  for (const place of view.locationSightings ?? []) {
    if (place.family !== 'material' || !place.id || place.handledAt === undefined || !(view.time - place.handledAt < handlingPause)) continue
    handled ??= new Set()
    handled.add(materialKey(place.id, place.kind))
  }
  const result = handled ?? noRecentHandling
  handlingByView.set(view, result)
  return result
}

/** Repeatedly switching possession is only compelling when the individual learnt a benefit. */
export function usableOrdinaryMaterialTrial(view: AgentPerception, action: Readonly<MaterialOpportunity>): boolean {
  if (action.gesture === 'take' || action.gesture === 'detach') {
    const handled = recentHandling(view)
    if (handled.size && view.visibleResources?.some(site => site.family === 'material' && site.id &&
        (site.objectId ?? site.id) === action.targetId && site.kind === action.material && handled.has(materialKey(site.id, site.kind)))) return false
  }
  return !reversal(view, action) || !!view.materialKnowledge?.some(practice =>
    samePractice(practice, action) && practice.value > 0 && practice.confidence > 0)
}

function contactTrial(view: AgentPerception, site: MaterialLocation): InvestigationChoice | undefined {
  const objectId = site.objectId ?? site.id
  let best: InvestigationChoice | undefined
  for (const action of view.materialOptions ?? []) {
    if (!((action.gesture === 'take' || action.gesture === 'detach') && action.targetId === objectId ||
        action.gesture === 'rub' && action.otherId === objectId) || !usableOrdinaryMaterialTrial(view, action)) continue
    const known = view.materialKnowledge?.find(practice => samePractice(practice, action))
    if (known?.source === 'experience' && known.change === 0 && known.confidence >= 0.25) continue
    const score = 0.3 + 0.25 * view.dna.curiosity + (known?.confidence ?? 0) * (known?.change ?? 0) * 0.3
    if (!best || score > best.score) best = { decision: { type: 'manipulate', action }, score, trialWeight: 0 }
  }
  return best
}

function interestInMaterial(view: AgentPerception, kind: MaterialKind, attached: boolean): number {
  const held = view.heldMaterials ?? []
  const known = view.materialKnowledge ?? []
  const pairing = !held.length ? 0 : known.reduce((best, practice) => {
    if (practice.otherMaterial !== kind || !held.some(piece => piece.kind === practice.material)) return best
    return Math.max(best, practice.change * practice.confidence)
  }, 0)
  const sameType = held.some(piece => piece.kind === kind)
  const handled = known.some(practice => practice.material === kind &&
    practice.gesture === (attached ? 'detach' : 'take') && practice.source === 'experience')
  // An untried way to handle a material or a familiar combination supplies a reason to walk.
  // Seeing a material again after a pickup alone offers little reason to collect more of it.
  if (sameType || held.length >= MATERIAL_HAND_LIMIT) return pairing
  return Math.max(pairing, handled ? held.length ? 0.25 : 0 : 1)
}

/** A material sighting suggests an experiment, without claiming the gesture is possible until contact. */
export function chooseMaterialInvestigation(view: AgentPerception): InvestigationChoice | undefined {
  const { energy, hunger, health, dna, navigation } = view
  const thirst = view.thirst ?? 0, thermal = (view.thermalLoad ?? 0) / 100
  if (view.illuminated || !navigation || energy < PHYSIOLOGY.fatigueThreshold || health <= 25 ||
      Math.max(hunger, thirst) >= PHYSIOLOGY.criticalNeed || view.onBurningGround ||
      Math.abs(thermal * 100) >= THERMAL_STRAIN_DAMAGE || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  const visible = (view.visibleResources ?? []).filter(isMaterialSite)
  const last = view.lastAction
  const active = last?.kind === 'move' && last.state !== 'refused' && view.time - last.at <= 2 * DECISION_SECONDS ? last.materialSite : undefined
  if (active) for (const site of visible) {
    if (!site.inReach || site.id !== active.id || site.kind !== active.kind) continue
    const trial = contactTrial(view, site)
    if (trial) return trial
  }
  if (!visible.length && !view.locationSightings?.length) return

  const { thirstRate, hungerRate } = humanMetabolicRates('acting', Math.max(0, thermal), Math.max(0, -thermal))
  const budget = Math.min((PHYSIOLOGY.criticalNeed - thirst) / thirstRate, (PHYSIOLOGY.criticalNeed - hunger) / hungerRate,
    (energy - PHYSIOLOGY.fatigueThreshold) / PHYSIOLOGY.actionEnergyPerSecond)
  if (budget <= DECISION_SECONDS) return
  const curiosity = (0.11 + 0.45 * dna.curiosity) * (1 - 0.4 * dna.caution)
  // What remains before a pressing need limits optional excursions before it requires interruption.
  const reserves = 1 - Math.max(hunger, thirst) / PHYSIOLOGY.criticalNeed
  const speed = Math.max(0.01, navigation.speed)
  const idsInSight = new Set(visible.map(site => site.id))
  const interests = new Map<string, number>()
  let best: InvestigationChoice | undefined
  const consider = (site: MaterialLocation, recalled?: LocationSighting) => {
    if (!site.id || site.stock === 'depleted' || site.inReach) return
    const attached = site.form === 'attached'
    const category = `${site.kind}/${attached}`
    let interest = interests.get(category)
    if (interest === undefined) {
      interest = interestInMaterial(view, site.kind, attached)
      interests.set(category, interest)
    }
    if (interest <= 0) return
    const stale = recalled ? Math.max(0, view.time - recalled.seenAt) / SECONDS_PER_DAY : 0
    const attraction = energy / 100 * interest * curiosity * reserves
    const minimumTime = Math.max(0, Math.hypot(view.x - site.x, view.y - site.y) - materialReach) / speed
    if (minimumTime + DECISION_SECONDS > budget || attraction / (1 + 0.14 * minimumTime + stale) <= (best?.score ?? 0)) return
    if (recentHandling(view).has(materialKey(site.id, site.kind))) return
    const route = routeToObservedPlace(view, site, materialReach - 0.05)
    if (!route || route.distance < 0.01 || route.seconds + (route.dangerSeconds ?? 0) + DECISION_SECONDS > budget) return
    const score = attraction / (1 + 0.14 * route.seconds + (route.dangerSeconds ?? 0) * 0.55 + stale)
    if (score <= (best?.score ?? 0)) return
    const materialSite = { id: site.id, kind: site.kind, ...(recalled && { recalled: true as const }) }
    best = { decision: { type: 'move', reason: 'examineMaterial', materialSite,
      direction: route.direction, waypoint: route.waypoint }, score, trialWeight: score * dna.curiosity }
  }
  for (const site of visible) consider(site)
  for (const memory of view.locationSightings ?? []) {
    if (isMaterialSite(memory) && !idsInSight.has(memory.id) && availableLocationSighting(memory, view.time)) consider(memory, memory)
  }
  return best
}
