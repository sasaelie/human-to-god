import { travelValue } from './routeLearning'
import { animalSpecies, treeSpeciesKinds, type AnimalSpecies, type BerryKind, type Human, type Knowledge, type Position, type TreeSpecies, type WaterKind } from '../../types/simulation'
import { craftedImplementKinds, materialKinds, type CraftedImplementKind, type MaterialAction, type MaterialKind } from '../../types/materials'
import { HYDRATION, PHYSIOLOGY, RESOURCES } from '../constants'
import { observesCell, ordinaryRouteTo } from '../illumination/routes'
import { SECONDS_PER_DAY } from '../worldUnits'
import type { Landmark } from '../illumination/mind'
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
export const MAX_LOCATION_SIGHTINGS = 32

type LocationSubject =
  | { family: 'water'; kind: WaterKind }
  | { family: 'food'; kind: BerryKind }
  | { family: 'animal'; kind: AnimalSpecies }
  | { family: 'human'; kind: 'human' }
  | { family: 'tree'; kind: TreeSpecies }
  | { family: 'material'; kind: MaterialKind }
  | { family: 'remains'; kind: AnimalSpecies | 'human' }
  | { family: 'shelter'; kind: 'cave' | 'hut' }
  | { family: 'fire'; kind: 'fire' }
  | { family: 'canoe'; kind: 'canoe' }

const forms = ['loose', 'composite', 'tool', 'deposit', 'attached'] as const
const stocks = ['present', 'depleted', 'carried'] as const
const foodStages = ['raw', 'cooked', 'spoiled'] as const
const visibleTools = [...craftedImplementKinds, 'basket', 'barkGuard'] as const
type LocationFacts = LocationSubject & Position & {
  id?: string
  directPathBlocked?: true
  form?: typeof forms[number]
  stock?: typeof stocks[number]
  stockKg?: number
  tool?: CraftedImplementKind | 'basket' | 'barkGuard'
  foodStage?: typeof foodStages[number]
}

export type LocationObservation = LocationFacts & {
  objectId?: string
  inReach?: boolean
  contact?: Position
  gestures?: readonly MaterialAction['gesture'][]
}
export type LocationSighting = LocationFacts & { seenAt: number; checkedEmptyAt?: number; lastPresentAt?: number; handledAt?: number }

const kindsByFamily: Record<LocationSubject['family'], readonly LocationSubject['kind'][]> = {
  water: ['fresh_water', 'salt_water'], food: ['berry_safe', 'berry_toxic'], animal: animalSpecies,
  human: ['human'], tree: treeSpeciesKinds, material: materialKinds, remains: ['human', ...animalSpecies],
  shelter: ['cave', 'hut'], fire: ['fire'], canoe: ['canoe'],
}
const identity = (site: LocationFacts) => site.id && site.family !== 'water' ? `${site.family}/${site.id}` : undefined
const coordinates = (site: Position & { family: LocationSubject['family'] }) => `${site.family}/${site.x}/${site.y}`
const recentAt = (site: LocationSighting) => site.checkedEmptyAt ?? site.seenAt
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const maximumNewMobileByType = 4

/** Storage supplies the world bounds and clock checks for these same observations. */
export function isLocationObservation(value: unknown): value is LocationFacts {
  if (!value || typeof value !== 'object') return false
  const site = value as Partial<LocationFacts>
  const validId = site.id === undefined || typeof site.id === 'string' && site.id.length > 0 && site.id.length <= 160
  return typeof site.family === 'string' && Object.hasOwn(kindsByFamily, site.family) &&
    site.kind !== undefined && kindsByFamily[site.family].includes(site.kind) &&
    Number.isFinite(site.x) && Number.isFinite(site.y) && validId &&
    (site.directPathBlocked === undefined || site.directPathBlocked === true) &&
    (site.form === undefined || forms.includes(site.form)) &&
    (site.stock === undefined || stocks.includes(site.stock)) &&
    (site.tool === undefined || visibleTools.includes(site.tool)) &&
    (site.foodStage === undefined || site.family === 'material' && site.kind === 'meat' && foodStages.includes(site.foodStage)) &&
    (site.stockKg === undefined || Number.isFinite(site.stockKg) && site.stockKg >= 0)
}

function observationFromEntity(subject: PerceivedEntity): LocationObservation | undefined {
  const point = { id: subject.id, x: subject.x, y: subject.y, inReach: subject.inReach,
    ...(subject.contact && { contact: subject.contact }),
    ...(subject.directPathBlocked && { directPathBlocked: true as const }) }
  if (isWaterKind(subject.kind)) return { ...point, family: 'water', kind: subject.kind }
  if (subject.kind === 'berry_safe' || subject.kind === 'berry_toxic') return { ...point, family: 'food', kind: subject.kind, stock: 'present' }
  if (subject.kind === 'human') return { ...point, family: 'human', kind: 'human' }
  if (subject.species && (subject.kind === 'prey' || subject.kind === 'predator')) return { ...point, family: 'animal', kind: subject.species }
}

/** All input already passed the senses. The extra observations describe inspectable resources on the ground. */
export function visibleResourceLocations(view: AgentPerception, prior?: readonly Readonly<LocationSighting>[]): LocationObservation[] {
  const knownMobile = new Set<string>()
  for (const site of prior ?? []) {
    if ((site.family === 'human' || site.family === 'animal') && site.id) knownMobile.add(site.id)
  }
  const mobileCounts = new Map<'human' | AnimalSpecies, number>()
  const result = new Map<string, LocationObservation>()
  for (const entity of view.nearby) {
    const mobile = entity.kind === 'human' ? 'human' : entity.species
    if (mobile && !knownMobile.has(entity.id)) {
      const count = mobileCounts.get(mobile) ?? 0
      // The unabridged nearby view remains available for interaction. Refresh all identities already remembered.
      if (count >= maximumNewMobileByType) continue
      mobileCounts.set(mobile, count + 1)
    }
    const observed = observationFromEntity(entity)
    if (observed) result.set(identity(observed) ?? coordinates(observed), observed)
  }
  for (const observed of view.visibleResources ?? []) {
    result.set(identity(observed) ?? coordinates(observed), observed)
  }
  return [...result.values()]
}

function renewable(site: LocationFacts): number | undefined {
  if (site.family === 'food') return RESOURCES.regrowthSeconds
  if (site.family === 'water' || site.form === 'attached' && (site.kind === 'branch' || site.kind === 'fiber')) return SECONDS_PER_DAY
}

function retainedAt(site: LocationSighting, now: number): boolean {
  const stable = site.family === 'water' || site.family === 'food' || site.family === 'shelter' || site.family === 'tree' ||
    site.form === 'attached' || site.form === 'deposit'
  const shortLived = site.family === 'animal' || site.family === 'human' || site.family === 'fire'
  const lifetime = (stable ? 8 : shortLived ? 0.5 : 2) * SECONDS_PER_DAY
  return now - recentAt(site) < lifetime
}

export function availableLocationSighting(site: LocationSighting, now: number): boolean {
  if (!retainedAt(site, now) || site.stock === 'carried') return false
  const unavailableAt = site.checkedEmptyAt ?? (site.stock === 'depleted' ? site.seenAt : undefined)
  if (unavailableAt === undefined) return true
  const delay = renewable(site)
  return delay !== undefined && now - unavailableAt >= delay
}

/** Distribute a bounded memory among families and locations before retaining further items at identical spots. */
export function limitLocationSightings(sites: LocationSighting[]): LocationSighting[] {
  sites.sort((a, b) => recentAt(b) - recentAt(a))
  const mobile = new Map<string, number>()
  sites = sites.filter(site => {
    if (site.family !== 'human' && site.family !== 'animal') return true
    const count = mobile.get(site.kind) ?? 0
    if (count >= maximumNewMobileByType) return false
    mobile.set(site.kind, count + 1)
    return true
  })
  if (sites.length <= MAX_LOCATION_SIGHTINGS) return sites
  const groups = new Map<LocationSubject['family'], { types: LocationSighting[]; locations: LocationSighting[]; extra: LocationSighting[] }>()
  const classifications = new Set<string>()
  const clusters = new Set<string>()
  for (const site of sites) {
    let group = groups.get(site.family)
    if (!group) {
      group = { types: [], locations: [], extra: [] }
      groups.set(site.family, group)
    }
    const type = `${site.family}/${site.kind}/${site.tool ?? ''}`
    const location = `${type}/${Math.floor(site.x / 2)}/${Math.floor(site.y / 2)}`
    if (!classifications.has(type)) {
      classifications.add(type)
      clusters.add(location)
      group.types.push(site)
    } else if (!clusters.has(location)) {
      clusters.add(location)
      group.locations.push(site)
    } else group.extra.push(site)
  }
  const buckets = [...groups.values()].map(({ types, locations, extra }) => [...types, ...locations, ...extra])
  const kept: LocationSighting[] = []
  for (let i = 0; kept.length < MAX_LOCATION_SIGHTINGS; i++) {
    for (const bucket of buckets) if (bucket[i] && kept.length < MAX_LOCATION_SIGHTINGS) kept.push(bucket[i])
  }
  return kept.sort((a, b) => recentAt(b) - recentAt(a))
}

function observationFacts(observed: LocationObservation): LocationFacts {
  const { family, kind, id, x, y, stock, form, stockKg, tool, foodStage, directPathBlocked } = observed
  const facts = { family, kind, x, y } as LocationFacts
  if (id !== undefined) facts.id = id
  if (stock !== undefined) facts.stock = stock
  if (form !== undefined) facts.form = form
  if (stockKg !== undefined) facts.stockKg = stockKg
  if (tool !== undefined) facts.tool = tool
  if (foodStage !== undefined) facts.foodStage = foodStage
  if (directPathBlocked !== undefined) facts.directPathBlocked = directPathBlocked
  return facts
}

function waterBank(a: LocationFacts, b: LocationFacts): boolean {
  return a.family === 'water' && b.family === 'water' && a.kind === b.kind && distance(a, b) <= HYDRATION.drinkRadius
}

function canCheckSite(view: AgentPerception, site: LocationSighting): boolean {
  const reach = site.family === 'water' ? HYDRATION.drinkRadius : site.family === 'food' ? RESOURCES.eatRadius : 2
  return (view.x - site.x) ** 2 + (view.y - site.y) ** 2 <= reach * reach && observesCell(view, site)
}

/** Repeated observations of an identity move its pin. Absence can only be recorded on a checked site. */
export function observeLocationSites(view: AgentPerception, previous = view.locationSightings ?? []): LocationSighting[] | undefined {
  const visible = view.visibleResources ?? visibleResourceLocations(view, previous)
  if (!visible.length && !previous.length) return
  const priorById = new Map<string, LocationSighting>()
  const legacyByPlace = new Map<string, LocationSighting>()
  const oldWater = previous.filter(site => site.family === 'water')
  for (const site of previous) {
    const key = identity(site)
    if (key) priorById.set(key, site)
    else legacyByPlace.set(coordinates(site), site)
  }
  const revised = new Set<LocationSighting>()
  const deaths = new Set<string>()
  const sites: LocationSighting[] = []
  const newWater: LocationSighting[] = []
  for (const observed of visible) {
    if (observed.family === 'water' && newWater.some(site => waterBank(site, observed))) continue
    const key = identity(observed)
    const old = (key ? priorById.get(key) : undefined) ?? legacyByPlace.get(coordinates(observed)) ??
      (observed.family === 'water' ? oldWater.find(site => waterBank(site, observed)) : undefined)
    if (old) revised.add(old)
    if (observed.family === 'remains' && observed.id) deaths.add(observed.id)
    const unavailable = observed.stock === 'depleted' || observed.stock === 'carried'
    const lastPresentAt = unavailable && old ? old.lastPresentAt ?? (old.stock !== 'depleted' && old.stock !== 'carried' ? old.seenAt : undefined) : undefined
    const site: LocationSighting = { ...observationFacts(observed), seenAt: view.time }
    if (lastPresentAt !== undefined) site.lastPresentAt = lastPresentAt
    if (old?.handledAt !== undefined) site.handledAt = old.handledAt
    sites.push(site)
    if (observed.family === 'water') newWater.push(site)
  }
  for (const site of previous) {
    const bodySeen = (site.family === 'human' || site.family === 'animal') && site.id && deaths.has(site.id)
    if (revised.has(site) || bodySeen || !retainedAt(site, view.time) || newWater.some(bank => waterBank(bank, site))) continue
    sites.push(canCheckSite(view, site) && site.stock !== 'carried' ? { ...site, checkedEmptyAt: view.time } : { ...site })
  }
  return limitLocationSightings(sites)
}

function isStationaryResource(subject: PerceivedEntity): subject is PerceivedEntity & { kind: ResourceSighting['kind'] } {
  return isWaterKind(subject.kind) || subject.kind === 'berry_safe' || subject.kind === 'berry_toxic'
}

function sameSite(a: ResourceSighting, b: Position & { kind: ResourceSighting['kind'] }): boolean {
  if (a.kind !== b.kind) return false
  // Many neighbouring water cells may describe the same bank. A shrub has its own location.
  if (isWaterKind(a.kind)) return Math.hypot(a.x - b.x, a.y - b.y) <= HYDRATION.drinkRadius
  return a.x === b.x && a.y === b.y
}

export function legacyResourceLocation(place: Readonly<ResourceSighting>): LocationSighting {
  const { kind, x, y, seenAt, checkedEmptyAt, directPathBlocked } = place
  const facts = { x, y, seenAt, ...(checkedEmptyAt !== undefined && { checkedEmptyAt }), ...(directPathBlocked && { directPathBlocked }) }
  return isWaterKind(kind) ? { ...facts, family: 'water', kind } : { ...facts, family: 'food', kind }
}

/** Provision decisions still use the same typed facts and actionable limits as before. */
export function projectResourceSightings(atlas?: readonly Readonly<LocationSighting>[]): ResourceSighting[] | undefined {
  const sites: ResourceSighting[] = []
  for (const site of atlas ?? []) {
    if (site.family !== 'water' && site.family !== 'food') continue
    const { kind, x, y, directPathBlocked } = site
    const seenAt = site.lastPresentAt ?? site.seenAt
    const checkedEmptyAt = site.checkedEmptyAt ?? (site.stock === 'depleted' ? site.seenAt : undefined)
    sites.push({ kind, x, y, seenAt, ...(checkedEmptyAt !== undefined && { checkedEmptyAt }),
      ...(directPathBlocked && { directPathBlocked }) })
  }
  if (!sites.length) return
  if (sites.length <= MAX_RESOURCE_SIGHTINGS) return sites
  const protectedKinds = new Set<ResourceSighting['kind']>()
  const latest = new Set(sites.filter(site => {
    if (protectedKinds.has(site.kind)) return false
    protectedKinds.add(site.kind)
    return true
  }))
  const additional = sites.filter(site => !latest.has(site)).slice(0, MAX_RESOURCE_SIGHTINGS - latest.size)
  return sites.filter(site => latest.has(site) || additional.includes(site))
}

export function observeResourceSites(view: AgentPerception, prior = view.resourceSightings ?? []): ResourceSighting[] | undefined {
  return projectResourceSightings(view.locationSightings ?? observeLocationSites(view, prior.map(legacyResourceLocation)))
}

export function projectLandmarks(atlas?: readonly Readonly<LocationSighting>[]): Landmark[] | undefined {
  const result: Landmark[] = []
  for (const site of atlas ?? []) {
    if (site.checkedEmptyAt !== undefined || site.stock === 'depleted' || (site.kind !== 'fresh_water' && site.kind !== 'berry_safe')) continue
    const kind = site.kind === 'fresh_water' ? 'water' : 'food'
    const ofKind = result.filter(other => other.kind === kind)
    if (ofKind.length < 6 && !ofKind.some(other => distance(other, site) < 3)) {
      result.push({ kind, x: site.x, y: site.y, at: site.seenAt })
    }
  }
  return result.length ? result : undefined
}

/** An action that moved a piece permits updating its location even between two visual samples. */
export function recordLocationSightings(human: Human, view: AgentPerception, worked?: LocationSighting): void {
  const outcome = human.lastAction
  let shifted: Set<string> | undefined
  let stock: 'carried' | 'present' | undefined
  if (outcome?.kind === 'manipulate' && outcome.at === view.time && outcome.effect?.success) {
    const { gesture, targetId } = outcome.action
    if (gesture === 'take' || gesture === 'wear') stock = 'carried'
    else if (gesture === 'drop') stock = 'present'
    shifted = new Set()
    for (const site of view.visibleResources ?? []) {
      if (site.family === 'material' && site.objectId === targetId && site.id &&
        (gesture !== 'detach' || site.kind === outcome.effect.material)) shifted.add(site.id)
    }
  }
  human.locationSightings = view.locationSightings?.map(site => {
    if (worked && worked.id === site.id && site.family === 'material' && worked.kind === site.kind) {
      const lastGround = site.lastPresentAt ?? (site.stock === 'present' ? site.seenAt : undefined)
      return { ...worked, ...(worked.stock !== 'present' && lastGround !== undefined && { lastPresentAt: lastGround }) }
    }
    if (site.family !== 'material' || !site.id || !shifted?.has(site.id)) return { ...site }
    if (!stock) return { ...site, handledAt: view.time }
    const { checkedEmptyAt: _formerAbsence, directPathBlocked: _formerRoute, lastPresentAt, ...facts } = site
    const lastGround = stock === 'carried' ? lastPresentAt ?? site.seenAt : undefined
    return { ...facts, x: human.x, y: human.y, seenAt: view.time, stock, handledAt: view.time,
      ...(lastGround !== undefined && { lastPresentAt: lastGround }) }
  })
  delete human.resourceSightings
  if (human.illuminationMind) delete human.illuminationMind.landmarks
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
    const routeValue = route.complete && !route.dangerSeconds && need < PHYSIOLOGY.criticalNeed
      ? travelValue(view, route.direction) : 0
    const score = need * (0.5 + evidence + 0.25 * view.dna.curiosity) * (1 + 0.06 * routeValue) /
      ((1 + age / SECONDS_PER_DAY) * (1 + (route.seconds + (route.dangerSeconds ?? 0)) / 10 + delay))
    if (score <= best) continue
    best = score
    decision = { type: 'move', reason: 'recall', direction: route.direction, waypoint: route.waypoint,
      recalledResource: place.kind }
  }
  return decision
}
