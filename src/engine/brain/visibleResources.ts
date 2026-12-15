import type { MaterialKind, MaterialObject, MaterialOpportunity } from '../../types/materials'
import type { Human, Position, Remains, Resource, World } from '../../types/simulation'
import { canEnterCave, worldCaves } from '../caves'
import { canHarvestMeat, foodStage, meatServingKg } from '../cooking'
import { RESOURCES } from '../constants'
import { cellAt } from '../disasterTerrain'
import { availableBranchKg, forestTreeById, forestTrees, woodcutState, type ForestTree } from '../forest'
import { isExposedGround } from '../groundSurface'
import { canEnterHut } from '../hutStructure'
import { functionalImplement } from '../implementUse'
import { availableBones, boneMassKg, hideMassKg, materialReach, type MaterialVicinity } from '../materials'
import { decayStage, hasAvailableHide } from '../remains'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS, type PerceptionIndex } from '../systems/perceptionIndex'
import { availableShrubFiber, canHarvestBerry, plantStage } from '../systems/resourceSystem'
import { approachContact, traversableFraction } from '../terrainMovement'
import type { LocationObservation, LocationSighting } from './resourceSightings'
import type { AgentPerception } from './AgentBrain'

const sightSquared = SIGHT_RADIUS ** 2
// Memory verifies a missing thing only in this small observed neighbourhood.
const completeRangeSquared = 2 ** 2
const maximumPerKind = 4
const squaredDistance = (a: Position, b: Position) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

/** Recheck only the piece this person just handled. A partial delivery can leave a remainder in hand. */
export function workedPiece(world: World, human: Human, view: AgentPerception): LocationSighting | undefined {
  const result = human.lastAction
  if (!result || result.at !== view.time || result.kind !== 'work' && result.kind !== 'contact' ||
      result.state !== 'performed' || !result.targetId) return
  if (result.kind === 'contact' ? result.action !== 'eatMeat' :
    result.effect !== 'equipped' && (result.massKg === undefined || result.action === 'workTree' || result.action === 'cutMeat')) return
  const observed = view.visibleResources?.find(place => place.family === 'material' && place.objectId === result.targetId)
  if (!observed?.id || observed.family !== 'material') return
  const piece = world.objects?.find(item => item.id === result.targetId)
  const part = piece?.parts.find(item => item.id === observed.id)
  const location = piece?.location
  const position = location?.kind === 'ground' ? location : human
  const tool = piece?.implement?.kind
  return { family: 'material', kind: observed.kind, id: observed.id, seenAt: view.time, handledAt: view.time,
    x: position.x, y: position.y, stockKg: part?.mass ?? 0,
    stock: !part ? 'depleted' : location?.kind === 'carried' ? 'carried' : 'present',
    ...(tool ? { form: 'tool', tool } : { form: observed.form }),
    ...(part && observed.foodStage && { foodStage: observed.foodStage }) }
}

interface ResourceAccess extends Position {
  inReach: boolean
  directPathBlocked?: true
  contact?: Position
}

function visibleAccess(world: World, human: Human, point: Position, reach: number, dry = true,
  index?: PerceptionIndex): ResourceAccess | undefined {
  const distance = squaredDistance(human, point)
  if (distance > sightSquared || !(index ? index.canSee(human, point) : canSeeAcrossRelief(world, human, point))) return
  const inRange = distance <= reach ** 2
  const contact = inRange ? undefined : approachContact(human, point, reach)
  const direct = (!dry || isExposedGround(world, cellAt(world, point))) &&
    (index?.walkableRectangle(human, point) || traversableFraction(world, human, point) === 1) &&
    (!contact || canEnterCave(world, human, contact) && canEnterHut(world, human, contact))
  return { x: point.x, y: point.y, inReach: direct && inRange,
    ...(!direct ? { directPathBlocked: true as const } : contact && { contact }) }
}

/** Revalidate a sighting used as a visible target. Quieter recalled positions have no target ID. */
export function visibleMaterialSite(world: World, human: Human, id: string, kind?: MaterialKind): ResourceAccess | undefined {
  const object = world.objects?.find(item => item.id === id || item.parts.some(part => part.id === id))
  if (object) {
    if (object.location.kind !== 'ground' || kind && !object.parts.some(part => part.kind === kind && (object.id === id || part.id === id))) return
    return visibleAccess(world, human, object.location, materialReach)
  }
  const suffix = kind && `:${kind}`
  const sourceId = suffix && id.endsWith(suffix) ? id.slice(0, -suffix.length) : id
  const plant = world.resources.find(candidate => candidate.id === sourceId)
  if (plant) {
    if (kind && (kind !== 'fiber' || availableShrubFiber(world, plant) <= 0)) return
    return visibleAccess(world, human, plant, materialReach)
  }
  const body = world.remains?.find(candidate => candidate.sourceId === sourceId)
  if (body) {
    const stock = kind === 'bone' ? availableBones(body) : kind === 'hide' ? hasAvailableHide(body) : kind === 'meat' && canHarvestMeat(body)
    if (kind && !stock) return
    return visibleAccess(world, human, body, materialReach)
  }
  if (kind && kind !== 'branch') return
  const tree = forestTreeById(world, sourceId)
  if (tree && (!kind || harvestableWoodKg(world, tree) > 0)) return visibleAccess(world, human, tree, materialReach)
}

function harvestableWoodKg(world: World, tree: ForestTree): number {
  const trunk = woodcutState(world, tree.id)
  return trunk?.fallenAt !== undefined ? trunk.remainingKg : availableBranchKg(world, tree)
}

interface SightBuckets<T extends Position> {
  columns: number
  locations: Map<number, T[]>
}

function indexPosition<T extends Position>(buckets: SightBuckets<T>, point: T): void {
  const key = Math.floor(point.y / SIGHT_RADIUS) * buckets.columns + Math.floor(point.x / SIGHT_RADIUS)
  const bin = buckets.locations.get(key)
  if (bin) bin.push(point)
  else buckets.locations.set(key, [point])
}

function visitSightBuckets<T extends Position>(buckets: SightBuckets<T>, point: Position, visit: (target: T) => void): void {
  const column = Math.floor(point.x / SIGHT_RADIUS), row = Math.floor(point.y / SIGHT_RADIUS)
  for (let y = Math.max(0, row - 1); y <= row + 1; y++) {
    for (let x = Math.max(0, column - 1); x <= Math.min(buckets.columns - 1, column + 1); x++) {
      const bin = buckets.locations.get(y * buckets.columns + x)
      if (bin) for (const target of bin) visit(target)
    }
  }
}

const treeBuckets = new WeakMap<readonly ForestTree[], SightBuckets<ForestTree>>()
function visitTrees(world: World, observer: Position, visit: (tree: ForestTree) => void): void {
  const trees = forestTrees(world)
  if (!trees.length) return
  let index = treeBuckets.get(trees)
  if (!index) {
    index = { columns: Math.ceil(world.width / SIGHT_RADIUS), locations: new Map() }
    for (const tree of trees) indexPosition(index, tree)
    treeBuckets.set(trees, index)
  }
  visitSightBuckets(index, observer, visit)
}

interface BodyIndex extends SightBuckets<Remains> {
  width: number
  length: number
  last?: Remains
}
const bodyIndexes = new WeakMap<Remains[], BodyIndex>()

/** Corpses keep their position. Append new bodies and rebuild when decomposition compacts the array. */
function visitBodies(world: World, human: Human, visit: (body: Remains) => void): void {
  const bodies = world.remains
  if (!bodies?.length) return
  let index = bodyIndexes.get(bodies)
  if (!index || index.width !== world.width || index.length > bodies.length || bodies[index.length - 1] !== index.last) {
    index = { columns: Math.ceil(world.width / SIGHT_RADIUS), locations: new Map(), width: world.width, length: 0 }
    bodyIndexes.set(bodies, index)
  }
  for (let i = index.length; i < bodies.length; i++) indexPosition(index, bodies[i])
  index.length = bodies.length
  index.last = bodies[bodies.length - 1]
  visitSightBuckets(index, human, visit)
}

type Gesture = MaterialOpportunity['gesture']
type ResourceCandidate = { observation: LocationObservation; distance: number }

function compareCandidates(a: ResourceCandidate, b: ResourceCandidate): number {
  const delta = a.distance - b.distance
  if (delta) return delta
  const first = a.observation.id ?? ''
  const second = b.observation.id ?? ''
  return first < second ? -1 : first > second ? 1 : 0
}

/** Physical appearances supplement the nearby animals, water cells and ripe bushes already observed. */
export function perceiveVisibleResources(world: World, human: Human, vicinity: MaterialVicinity,
  shrubs: readonly Resource[], opportunities: readonly MaterialOpportunity[], index?: PerceptionIndex): LocationObservation[] {
  const groups = new Map<string, ResourceCandidate[]>()
  const nearby: ResourceCandidate[] = []
  const carried: LocationObservation[] = []
  const gestures = new Map<string, Set<Gesture>>()
  const detachable = new Map<string, Set<MaterialKind>>()
  function rememberGesture(id: string, gesture: Gesture) {
    const known = gestures.get(id)
    if (known) known.add(gesture)
    else gestures.set(id, new Set([gesture]))
  }
  for (const action of opportunities) {
    rememberGesture(action.targetId, action.gesture)
    if ('otherId' in action) rememberGesture(action.otherId, action.gesture)
    if (action.gesture === 'detach') {
      const kinds = detachable.get(action.targetId)
      if (kinds) kinds.add(action.material)
      else detachable.set(action.targetId, new Set([action.material]))
    }
  }
  function offer(observation: LocationObservation): void {
    const candidate = { observation, distance: squaredDistance(human, observation) }
    if (candidate.distance <= completeRangeSquared) { nearby.push(candidate); return }
    const key = `${observation.family}:${observation.kind}:${observation.form ?? ''}:${observation.tool ?? ''}:${observation.stock ?? ''}:${observation.foodStage ?? ''}:${observation.directPathBlocked ?? ''}`
    const group = groups.get(key)
    if (!group) { groups.set(key, [candidate]); return }
    const after = group.findIndex(existing => compareCandidates(existing, candidate) > 0)
    if (after < 0) {
      if (group.length < maximumPerKind) group.push(candidate)
      return
    }
    for (let i = Math.min(group.length, maximumPerKind - 1); i > after; i--) group[i] = group[i - 1]
    group[after] = candidate
  }
  function options(id: string) {
    const actions = gestures.get(id)
    return actions && { gestures: [...actions] }
  }
  function offerObject(object: MaterialObject): void {
    const location = object.location
    const held = location.kind === 'carried'
    const access = held ? { x: human.x, y: human.y, inReach: true } : visibleAccess(world, human, location, materialReach, true, index)
    if (!access) return
    const tool = functionalImplement(object) ? object.implement?.kind : location.tool
    for (const part of object.parts) {
      const deposit = !held && (part.kind === 'clay' || part.kind === 'mineral') && part.sourceId === `terrain-${cellAt(world, location)}`
      const form = tool || object.implement ? 'tool' : object.parts.length > 1 ? 'composite' : deposit ? 'deposit' : 'loose'
      const meatStage = part.kind === 'meat' && object.parts.length === 1 ? foodStage(object) ?? 'spoiled' : undefined
      const observation = { ...access, family: 'material', kind: part.kind, id: part.id, objectId: object.id,
        form, ...(tool && { tool }), ...(meatStage && { foodStage: meatStage }),
        stock: held ? 'carried' : 'present', stockKg: part.mass, ...options(object.id) } satisfies LocationObservation
      if (held) carried.push(observation)
      else offer(observation)
    }
  }
  for (const object of vicinity.held) offerObject(object)
  for (const object of vicinity.equipped) offerObject(object)
  for (const { object } of vicinity.groundWithinSight ?? vicinity.ground) offerObject(object)

  function attached(access: ResourceAccess, id: string, kind: MaterialKind, stockKg: number, meatStage?: 'raw' | 'spoiled') {
    offer({ ...access, family: 'material', kind, id: `${id}:${kind}`, objectId: id, stock: stockKg > 0 ? 'present' : 'depleted', stockKg,
      form: 'attached', ...(detachable.get(id)?.has(kind) && { gestures: ['detach'] }), ...(meatStage && { foodStage: meatStage }) })
  }

  for (const bush of shrubs) {
    const stage = plantStage(bush, world.elapsedSeconds)
    // At germination only the generic seed is visible, before a shrub can be recognised.
    if (stage === 'seed') continue
    if (!canHarvestBerry(world, bush)) {
      const access = visibleAccess(world, human, bush, RESOURCES.eatRadius, true, index)
      if (access) offer({ ...access, family: 'food', kind: bush.kind, id: bush.id, stock: 'depleted' })
    }
    if (stage !== 'sapling') {
      const fibres = visibleAccess(world, human, bush, materialReach, true, index)
      if (fibres) attached(fibres, bush.id, 'fiber', availableShrubFiber(world, bush))
    }
  }
  visitTrees(world, human, tree => {
    const access = visibleAccess(world, human, tree, materialReach, true, index)
    if (!access) return
    offer({ ...access, family: 'tree', kind: tree.species, id: tree.id })
    const trunk = woodcutState(world, tree.id)
    if (trunk?.fallenAt !== undefined || tree.size !== 'sapling') {
      attached(access, tree.id, 'branch', trunk?.fallenAt !== undefined ? trunk.remainingKg : availableBranchKg(world, tree))
    }
  })
  visitBodies(world, human, body => {
    const access = visibleAccess(world, human, body, materialReach, true, index)
    if (!access) return
    offer({ ...access, family: 'remains', kind: body.species, id: body.sourceId })
    const stage = decayStage(body.decay)
    if (stage === 'bones') {
      attached(access, body.sourceId, 'bone', boneMassKg[body.species] * availableBones(body))
    }
    if (body.species !== 'human') {
      attached(access, body.sourceId, 'hide', hasAvailableHide(body) ? hideMassKg[body.species] : 0)
      const edibleStock = canHarvestMeat(body)
      const meatStage = edibleStock ? 'raw' : stage === 'decaying' && !body.meatTaken ? 'spoiled' : undefined
      attached(access, body.sourceId, 'meat', edibleStock ? meatServingKg : 0, meatStage)
    }
  })
  for (const cave of worldCaves(world)) {
    const access = visibleAccess(world, human, cave, materialReach, false, index)
    if (access) offer({ ...access, family: 'shelter', kind: 'cave', id: cave.id })
  }
  for (const hut of world.huts ?? []) {
    const access = visibleAccess(world, human, hut, materialReach, true, index)
    if (access) offer({ ...access, family: 'shelter', kind: 'hut', id: hut.id })
  }
  for (const fire of world.fires ?? []) {
    if (fire.intensity <= 0 || fire.fuel <= 0) continue
    const point = { x: fire.cell % world.width + 0.5, y: Math.floor(fire.cell / world.width) + 0.5 }
    const access = visibleAccess(world, human, point, materialReach, true, index)
    if (access) offer({ ...access, family: 'fire', kind: 'fire', id: `fire:${fire.cell}` })
  }
  for (const boat of world.canoes ?? []) {
    const access = visibleAccess(world, human, boat, materialReach, false, index)
    if (access) offer({ ...access, family: 'canoe', kind: 'canoe', id: boat.id })
  }
  const visible = nearby.concat(...groups.values()).sort(compareCandidates).map(entry => entry.observation)
  return [...carried, ...visible]
}
