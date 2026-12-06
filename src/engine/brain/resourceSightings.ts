import type { BerryKind, Knowledge, Position, WaterKind } from '../../types/simulation'
import { HYDRATION, PHYSIOLOGY, RESOURCES } from '../constants'
import { observesCell, ordinaryRouteTo } from '../illumination/routes'
import { SECONDS_PER_DAY } from '../worldUnits'
import type { AgentDecision, AgentPerception, PerceivedEntity } from './AgentBrain'
import { isWaterKind } from './waterKnowledge'
import { provisionDelay } from './provisionTravel'

export interface ResourceSighting extends Position {
  kind: WaterKind | BerryKind
  seenAt: number
  checkedEmptyAt?: number
  directPathBlocked?: true
}

export const MAX_RESOURCE_SIGHTINGS = 12

function isStationaryResource(subject: PerceivedEntity): subject is PerceivedEntity & { kind: ResourceSighting['kind'] } {
  return isWaterKind(subject.kind) || subject.kind === 'berry_safe' || subject.kind === 'berry_toxic'
}

function sameSite(a: ResourceSighting, b: Position & { kind: ResourceSighting['kind'] }): boolean {
  if (a.kind !== b.kind) return false
  // Many neighbouring water cells may describe the same bank. A shrub has its own location.
  if (isWaterKind(a.kind)) return Math.hypot(a.x - b.x, a.y - b.y) <= HYDRATION.drinkRadius
  return a.x === b.x && a.y === b.y
}

/** A sighting records where something was seen, without attributing an effect to it. */
export function observeResourceSites(view: AgentPerception, prior = view.resourceSightings ?? []): ResourceSighting[] | undefined {
  const visible = view.nearby.filter(isStationaryResource)
  if (!visible.length && !prior.length) return
  const sites: ResourceSighting[] = []
  const counts = new Map<ResourceSighting['kind'], number>()
  for (const subject of visible) {
    // Percepts are distance-ordered. A long coast or dense berry patch must leave room for other leads.
    const count = counts.get(subject.kind) ?? 0
    if (count >= 3 || sites.some(site => sameSite(site, subject))) continue
    counts.set(subject.kind, count + 1)
    sites.push({ kind: subject.kind, x: subject.x, y: subject.y, seenAt: view.time,
      ...(subject.directPathBlocked && { directPathBlocked: true }) })
  }
  for (const place of prior) {
    if (sites.some(site => sameSite(site, place))) continue
    const radius = isWaterKind(place.kind) ? HYDRATION.drinkRadius : RESOURCES.eatRadius
    const checked = Math.hypot(view.x - place.x, view.y - place.y) <= radius && observesCell(view, place)
    sites.push(checked && !visible.some(subject => sameSite(place, subject)) ? { ...place, checkedEmptyAt: view.time } : { ...place })
  }
  if (sites.length <= MAX_RESOURCE_SIGHTINGS) return sites
  // Keep the most recent lead of each kind even after passing many similar bushes.
  const protectedKinds = new Set<ResourceSighting['kind']>()
  const latest = new Set(sites.filter(site => {
    if (protectedKinds.has(site.kind)) return false
    protectedKinds.add(site.kind)
    return true
  }))
  const additional = sites.filter(site => !latest.has(site)).slice(0, MAX_RESOURCE_SIGHTINGS - latest.size)
  return sites.filter(site => latest.has(site) || additional.includes(site))
}

function stillEmpty(place: ResourceSighting, now: number): boolean {
  const interval = isWaterKind(place.kind) ? SECONDS_PER_DAY : RESOURCES.regrowthSeconds
  return place.checkedEmptyAt !== undefined && now - place.checkedEmptyAt < interval
}

export function checkedProvision(view: AgentPerception, position: Position, need: 'water' | 'food'): boolean {
  return !!view.resourceSightings?.some(place => isWaterKind(place.kind) === (need === 'water') && stillEmpty(place, view.time) &&
    Math.hypot(place.x - position.x, place.y - position.y) <= (need === 'water' ? HYDRATION.drinkRadius : RESOURCES.eatRadius))
}

function learnedEffect(view: AgentPerception, kind: ResourceSighting['kind']): Readonly<Knowledge> | undefined {
  return isWaterKind(kind) ? view.waterKnowledge?.[kind] : view.knowledge[kind]
}

/** Return to check a personally seen resource. Gathering or drinking requires a new percept and actual contact. */
export function revisitResource(view: AgentPerception): AgentDecision | undefined {
  if (view.illuminated || !view.resourceSightings?.length || !view.navigation ||
      view.onBurningGround || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  let best = 0, decision: AgentDecision | undefined
  for (const place of view.resourceSightings) {
    const water = isWaterKind(place.kind)
    const need = water ? view.thirst ?? 0 : view.hunger
    if (need < 50 || stillEmpty(place, view.time) || (need < PHYSIOLOGY.criticalNeed && view.energy < PHYSIOLOGY.fatigueThreshold)) continue
    if (view.nearby.some(subject => isStationaryResource(subject) && sameSite(place, subject))) continue
    const known = learnedEffect(view, place.kind)
    if ((known?.value ?? 0) < 0 || view.spatialMemory.some(memory => memory.kind === 'ingestionRisk' &&
        memory.consumedKind === place.kind && memory.strength >= 0.15 && Math.hypot(place.x - memory.x, place.y - memory.y) < 1)) continue
    const route = ordinaryRouteTo(view, place, water ? HYDRATION.drinkRadius : RESOURCES.eatRadius, !place.directPathBlocked)
    // A sighting across a barrier persists. Losing sight of it cannot turn that failed direct approach
    // into a viable shortcut; look for a connected route before committing to this lead again.
    if (!route || route.distance < 0.01 || (place.directPathBlocked && !route.complete)) continue
    const delay = provisionDelay(view, water ? 'water' : 'food', route.seconds)
    if (!Number.isFinite(delay)) continue
    const age = Math.max(0, view.time - place.seenAt)
    const evidence = Math.max(0, (known?.value ?? 0) * (known?.confidence ?? 0))
    const score = need * (0.5 + evidence + 0.25 * view.dna.curiosity) /
      ((1 + age / SECONDS_PER_DAY) * (1 + (route.seconds + (route.dangerSeconds ?? 0)) / 10 + delay))
    if (score <= best) continue
    best = score
    decision = { type: 'move', reason: 'recall', direction: route.direction, waypoint: route.waypoint,
      recalledResource: place.kind }
  }
  return decision
}
