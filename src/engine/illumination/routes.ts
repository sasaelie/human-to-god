import { bearing, canAdjustRoute, surveyCost } from '../brain/routeLearning'
import { deliveryPreference, type DeliveryTarget } from '../brain/deliveries'
import { effectiveCuriosity } from '../brain/cognition'
import type { Human, Position, World } from '../../types/simulation'
import type { AgentDecision, AgentPerception, PerceivedEntity } from '../brain/AgentBrain'
import { canEnterCave, worldCaves } from '../caves'
import { canEnterHut, HUT_RADIUS } from '../hutStructure'
import { PHYSIOLOGY } from '../constants'
import { effectiveSpeed } from '../humanLife'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { reportedWolf, threatPressure } from './protection'
import { headsIntoBlock, recentBlockedDirection } from '../actionOutcome'
import { recalledTerrain, rememberTerrain, terrainCell, terrainKey, type ExplorationMemory, type RememberedTerrain } from './explorationMemory'

// Cell observations only. The brain never receives the world, entity index or undiscovered resources.
const { unseen, open, water, closed, outside } = terrainCell
const cardinal = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const
const around = [[1,0],[0,1],[-1,0],[0,-1],[1,1],[-1,1],[-1,-1],[1,-1]] as const
const distance = (a: Readonly<Position>, b: Readonly<Position>) => Math.hypot(a.x - b.x, a.y - b.y)

export interface IlluminationNavigation {
  readonly left: number
  readonly top: number
  readonly size: number
  readonly cells: Uint8Array
  readonly ground?: Uint8Array
  readonly speed: number
  readonly slowSeconds: number
}
export const ordinaryNavigationRadius = 3

export interface KnownRoute {
  direction: Position
  waypoint: Position
  /** Length/time to the goal, including estimated onward travel for a distant remembered place. */
  distance: number
  seconds: number
  /** Additional travel-time cost of observed danger along this route, independent of actual elapsed time. */
  dangerSeconds?: number
  destination: Position
  complete: boolean
  /** Only on the decision where an actual prior attempt changed the preferred exit. */
  recalledPassage?: true
}

export function surveyMove(route: KnownRoute): Extract<AgentDecision, { type: 'move' }> {
  return { type: 'move', reason: 'explore', direction: route.direction, waypoint: route.waypoint,
    ...(route.recalledPassage && { recalledPassage: true }) }
}

interface SeenTerrain {
  x: number
  y: number
  size: number
  tiles: World['tiles']
  hydrologyVersion: World['hydrologyVersion']
  craters: World['craters']
  cells: Uint8Array
}
const lastView = new WeakMap<Human, SeenTerrain>()

function visibleTerrain(world: World, human: Human, left: number, top: number, size: number): Uint8Array {
  const prior = lastView.get(human)
  if (prior && prior.x === human.x && prior.y === human.y && prior.size === size && prior.tiles === world.tiles &&
      prior.hydrologyVersion === world.hydrologyVersion && prior.craters === world.craters) return prior.cells
  const cells = new Uint8Array(size * size)
  const radiusSquared = ((size - 1) / 2) ** 2
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const x = col + left, y = row + top
      const center = { x: x + 0.5, y: y + 0.5 }
      if ((human.x - center.x) ** 2 + (human.y - center.y) ** 2 > radiusSquared) continue
      if (x < 0 || y < 0 || x >= world.width || y >= world.height) {
        // The visible outer boundary is an obstacle, not an unexplored continuation of the shore.
        if (x >= -1 && x <= world.width && y >= -1 && y <= world.height) {
          const shore = { x: Math.max(0.5, Math.min(world.width - 0.5, center.x)), y: Math.max(0.5, Math.min(world.height - 0.5, center.y)) }
          if (canSeeAcrossRelief(world, human, shore)) cells[row * size + col] = outside
        }
        continue
      }
      if (!canSeeAcrossRelief(world, human, center)) continue
      const tile = world.tiles[y * world.width + x]
      cells[row * size + col] = tile.biome === 'deep_water' || tile.freshwater === 'lake' ? water : open
    }
  }
  lastView.set(human, { x: human.x, y: human.y, size, tiles: world.tiles, hydrologyVersion: world.hydrologyVersion, craters: world.craters, cells })
  return cells
}

export function perceiveNavigation(world: World, human: Human, _observed?: readonly PerceivedEntity[],
  radius = SIGHT_RADIUS, avoidFire = true): IlluminationNavigation {
  const size = radius * 2 + 1
  const left = Math.floor(human.x) - radius, top = Math.floor(human.y) - radius
  const ground = visibleTerrain(world,human,left,top,size).slice()
  const cells = ground.slice()
  const nav = { left, top, size, cells, ground, speed: PHYSIOLOGY.walkSpeed * effectiveSpeed(human), slowSeconds: Math.max(0, human.slowRemaining) }
  for (const fire of avoidFire ? world.fires ?? [] : []) {
    if (fire.fuel <= 0 || fire.intensity <= 0) continue
    const index = indexOf(nav, { x: fire.cell % world.width, y: Math.floor(fire.cell / world.width) })
    if (cells[index] === open) cells[index] = closed
  }
  for (const cave of worldCaves(world)) {
    if (distance(human,cave) > radius + cave.radius || canEnterCave(world,human,cave)) continue
    for (let y = Math.floor(cave.y - cave.radius); y <= Math.floor(cave.y + cave.radius); y++) {
      for (let x = Math.floor(cave.x - cave.radius); x <= Math.floor(cave.x + cave.radius); x++) {
        const point = { x: x + 0.5, y: y + 0.5 }, index = indexOf(nav,point)
        if (cells[index] === open && !canEnterCave(world,human,point)) cells[index] = closed
      }
    }
  }
  for (const hut of world.huts ?? []) {
    if (distance(human, hut) > radius + HUT_RADIUS || canEnterHut(world, human, hut)) continue
    for (let y = Math.floor(hut.y - HUT_RADIUS); y <= Math.floor(hut.y + HUT_RADIUS); y++) {
      for (let x = Math.floor(hut.x - HUT_RADIUS); x <= Math.floor(hut.x + HUT_RADIUS); x++) {
        const point = { x: x + 0.5, y: y + 0.5 }, index = indexOf(nav, point)
        if (cells[index] === open && distance(hut, point) <= HUT_RADIUS) cells[index] = closed
      }
    }
  }
  // Standing in fire still leaves a starting node from which to escape.
  cells[radius * size + radius] = open
  return nav
}

function indexOf(nav: IlluminationNavigation, point: Readonly<Position>): number {
  const x = Math.floor(point.x) - nav.left, y = Math.floor(point.y) - nav.top
  return x < 0 || x >= nav.size || y < 0 || y >= nav.size ? -1 : y * nav.size + x
}

export function observesCell(view: AgentPerception, point: Readonly<Position>): boolean {
  const nav = view.navigation
  if (!nav) return false
  const i = indexOf(nav, point)
  if (i < 0) return false
  const observed = (nav.ground ?? nav.cells)[i]
  return observed !== unseen && observed !== outside
}

function centerOf(nav: IlluminationNavigation, index: number): Position {
  return { x: nav.left + index % nav.size + 0.5, y: nav.top + Math.floor(index / nav.size) + 0.5 }
}

/** Supercover line on detached observations; crossing a closed corner is forbidden by physical movement too. */
function clearSegment(nav: IlluminationNavigation, a: Readonly<Position>, b: Readonly<Position>): boolean {
  const dx = b.x - a.x, dy = b.y - a.y
  let x = Math.floor(a.x), y = Math.floor(a.y)
  const endX = Math.floor(b.x), endY = Math.floor(b.y)
  const sx = Math.sign(dx), sy = Math.sign(dy)
  const free = (cx: number, cy: number) => cx >= nav.left && cy >= nav.top && cx < nav.left + nav.size &&
    cy < nav.top + nav.size && nav.cells[(cy - nav.top) * nav.size + cx - nav.left] === open
  if (!free(x,y) || !free(endX,endY)) return false
  let tx = sx ? (x + (sx > 0 ? 1 : 0) - a.x) / dx : Infinity
  let ty = sy ? (y + (sy > 0 ? 1 : 0) - a.y) / dy : Infinity
  while (x !== endX || y !== endY) {
    const nextX = x === endX ? Infinity : tx, nextY = y === endY ? Infinity : ty
    const t = Math.min(nextX,nextY)
    const crossX = nextX <= t + 1e-10, crossY = nextY <= t + 1e-10
    if (crossX && !free(x + sx, y) || crossY && !free(x, y + sy)) return false
    if (crossX) { x += sx; tx += 1 / Math.abs(dx) }
    if (crossY) { y += sy; ty += 1 / Math.abs(dy) }
    if (!free(x,y)) return false
  }
  return true
}

const hazardsByView = new WeakMap<AgentPerception, PerceivedEntity[]>()
function routeHazards(view: AgentPerception): readonly PerceivedEntity[] {
  const cached = hazardsByView.get(view)
  if (cached) return cached
  const wolf = view.knowledge.predator
  const aware = view.illuminated || -wolf.value * wolf.confidence > 0
  const visible = aware ? view.nearby.filter(actor => actor.kind === 'predator' && (!view.illuminated || actor.species !== 'fox')) : []
  const reported = reportedWolf(view, true)
  if (reported) visible.push(reported)
  hazardsByView.set(view,visible)
  return visible
}

/** Only observed water along the line counts as a barrier. Unexplored terrain gives no protection. */
function waterBetween(nav: IlluminationNavigation, from: Readonly<Position>, to: Readonly<Position>): boolean {
  const dx = to.x - from.x, dy = to.y - from.y
  const samples = Math.ceil(3 * Math.max(Math.abs(dx), Math.abs(dy)))
  for (let i = 1; i < samples; i++) {
    const t = i / samples
    if (nav.cells[indexOf(nav, { x: from.x + t * dx, y: from.y + t * dy })] === water) return true
  }
  return false
}

export function arrivalRisk(view: AgentPerception, position: Readonly<Position>): number {
  let worst = 0
  const evidence = view.illuminated ? 1 : Math.max(0, -view.knowledge.predator.value * view.knowledge.predator.confidence)
  for (const actor of routeHazards(view)) {
    const pressure = evidence * threatPressure(view, actor, position)
    if (pressure <= worst) continue
    const separated = view.navigation && waterBetween(view.navigation, actor, position)
    // A visible barrier buys time, but the animal might reach a bank or find a way around.
    worst = Math.max(worst, separated ? 0.30 * pressure : pressure)
  }
  return Math.min(1, worst)
}

export function dangerousPredators(view: AgentPerception): PerceivedEntity[] {
  return routeHazards(view).filter(actor => threatPressure(view, actor) > 0.10)
}

interface Tree {
  nav: IlluminationNavigation
  origin: number
  parent: Int32Array
  walked: Float64Array
  costs: Float64Array
  reached: number[]
  hazards: readonly PerceivedEntity[]
  memoryRange: number
}

interface QueueEntry { index: number; cost: number }
function push(queue: QueueEntry[], entry: QueueEntry): void {
  let i = queue.length
  queue.push(entry)
  while (i) {
    const parent = (i - 1) >> 1
    if (queue[parent].cost <= entry.cost) break
    queue[i] = queue[parent]; i = parent
  }
  queue[i] = entry
}
function pop(queue: QueueEntry[]): QueueEntry {
  const top = queue[0], last = queue.pop()!
  if (!queue.length) return top
  let i = 0, child = 1
  while (child < queue.length) {
    if (child + 1 < queue.length && queue[child + 1].cost < queue[child].cost) child++
    if (last.cost <= queue[child].cost) break
    queue[i] = queue[child]; i = child; child = i * 2 + 1
  }
  queue[i] = last
  return top
}

// A perception belongs to a single decision. Water, meals, retreat and shelter share one search.
const trees = new WeakMap<AgentPerception, Tree>()
function routes(view: AgentPerception): Tree | undefined {
  const nav = view.navigation
  if (!nav) return
  const known = trees.get(view)
  if (known) return known
  const origin = indexOf(nav, view), count = nav.cells.length
  if (origin < 0 || nav.cells[origin] !== open) return
  const parent = new Int32Array(count).fill(-1), walked = new Float64Array(count)
  const costs = new Float64Array(count).fill(Infinity), reached: number[] = []
  const hazards = routeHazards(view)
  const blocked = recentBlockedDirection(view)
  const risk = new Float64Array(count).fill(-1)
  const queue: QueueEntry[] = [{ index: origin, cost: 0 }]
  costs[origin] = 0
  while (queue.length) {
    const {index, cost} = pop(queue)
    if (cost !== costs[index]) continue
    reached.push(index)
    const col = index % nav.size, row = Math.floor(index / nav.size)
    const from = index === origin ? view : centerOf(nav,index)
    for (const [dx,dy] of around) {
      const x = col + dx, y = row + dy
      if (x < 0 || y < 0 || x >= nav.size || y >= nav.size) continue
      const next = y * nav.size + x
      if (nav.cells[next] !== open) continue
      if (dx && dy && (nav.cells[row * nav.size + x] !== open || nav.cells[y * nav.size + col] !== open)) continue
      const to = centerOf(nav,next)
      if (index === origin && (headsIntoBlock(blocked, to.x - from.x, to.y - from.y) || !clearSegment(nav, from, to))) continue
      if (risk[next] < 0) {
        const pressure = hazards.length ? arrivalRisk(view,to) : 0
        risk[next] = 8 * pressure * pressure
      }
      const step = distance(from,to)
      const score = cost + step * (1 + risk[next])
      if (score >= costs[next] - 1e-8) continue
      parent[next] = index; costs[next] = score; walked[next] = walked[index] + step
      push(queue, { index: next, cost: score })
    }
  }
  const tree = { nav, origin, parent, walked, costs, reached, hazards, memoryRange: view.illuminated ? Infinity : 24 }
  trees.set(view, tree)
  return tree
}

function travelSeconds(view: AgentPerception, nav: IlluminationNavigation, length: number): number {
  const speed = view.travelSpeed ?? nav.speed
  if (!(speed > 0)) return length > 0 ? Infinity : 0
  const slowed = Math.min(length, speed * PHYSIOLOGY.toxicSpeedMultiplier * nav.slowSeconds)
  return slowed / (speed * PHYSIOLOGY.toxicSpeedMultiplier) + (length - slowed) / speed
}

function firstStep(view: AgentPerception, tree: Tree, node: number, end: Position): Position {
  const { nav, origin, parent } = tree
  if (node === origin || (!tree.hazards.length && !headsIntoBlock(recentBlockedDirection(view), end.x - view.x, end.y - view.y) &&
      clearSegment(nav, view, end))) return end
  let child = node
  while (parent[child] !== origin) child = parent[child]
  return centerOf(nav, child)
}

function itinerary(view: AgentPerception, tree: Tree, node: number, end: Position, onward = 0): KnownRoute {
  const { nav, origin } = tree
  const pivot = node === origin ? view : centerOf(nav,node)
  const waypoint = firstStep(view, tree, node, end)
  const last = distance(pivot,end)
  const length = tree.walked[node] + last + onward
  const exposure = tree.costs[node] - tree.walked[node] + last * 8 * arrivalRisk(view,end) ** 2
  const seconds = travelSeconds(view, nav, length)
  const dangerSeconds = exposure > 0 && Number.isFinite(seconds) ? travelSeconds(view, nav, length + exposure) - seconds : 0
  return { direction: { x: waypoint.x - view.x, y: waypoint.y - view.y }, waypoint: { ...waypoint },
    destination: { ...end }, distance: length, seconds, dangerSeconds, complete: onward === 0 }
}

function contactPoint(nav: IlluminationNavigation, from: Position, target: Position, reach: number): Position | undefined {
  const d = distance(from,target)
  // Reaching into water is allowed only from its bank, just as in nearbyDrinkSites.
  let check = target
  const surface = nav.cells[indexOf(nav,target)]
  if (surface === water || surface === closed) {
    if (reach <= 0) return
    const span = Math.max(Math.abs(from.x - target.x),Math.abs(from.y - target.y))
    if (span === 0) return
    const f = Math.max(0, 1 - 0.500001 / span)
    check = { x: from.x + (target.x - from.x) * f, y: from.y + (target.y - from.y) * f }
  }
  if (!clearSegment(nav, from, check)) return
  if (d <= reach) return { x: from.x, y: from.y }
  const f = (d - reach) / d
  const end = { x: from.x + (target.x - from.x) * f, y: from.y + (target.y - from.y) * f }
  if (clearSegment(nav,from,end)) return end
}

export function routeTo(view: AgentPerception, target: Readonly<Position>, reach = 0, delivery?: DeliveryTarget): KnownRoute | undefined {
  return findRoute(view, target, reach, view.illuminationMind?.terrain, false, delivery)
}

export function ordinaryRouteTo(view: AgentPerception, target: Readonly<Position>, reach = 0, allowFrontier = false): KnownRoute | undefined {
  return findRoute(view, target, reach, view.exploration?.terrain, allowFrontier)
}

/** A remembered place beyond the local map can justify a safe next step while the full path is still unknown. */
export function routeToObservedPlace(view: AgentPerception, site: Readonly<Position> & { directPathBlocked?: true }, reach: number): KnownRoute | undefined {
  const knownTerrain = view.illuminated ? view.illuminationMind?.terrain : view.exploration?.terrain
  const path = findRoute(view, site, reach, knownTerrain, !site.directPathBlocked)
  if (path && (path.complete || !site.directPathBlocked)) return path
}

function findRoute(view: AgentPerception, target: Readonly<Position>, reach: number, prior?: ExplorationMemory,
  allowFrontier = false, delivery?: DeliveryTarget): KnownRoute | undefined {
  const nav = view.navigation
  if (!nav || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return
  const blocked = recentBlockedDirection(view)
  const targetCell = indexOf(nav,target), known = targetCell >= 0 && nav.cells[targetCell] !== unseen
  const direct = known ? contactPoint(nav, view, target, reach) : undefined
  if (direct) {
    const length = distance(view,direct)
    const wolfInSight = routeHazards(view).length > 0
    if ((!wolfInSight && !headsIntoBlock(blocked, direct.x - view.x, direct.y - view.y)) || length < 0.001) return { direction: { x: direct.x - view.x, y: direct.y - view.y },
      waypoint: direct, destination: direct, distance: length, seconds: travelSeconds(view, nav, length), complete: true }
  }
  const tree = routes(view)
  if (!tree) return
  const { origin } = tree
  const hazardsHere = tree.hazards.length > 0
  // Only personal observations justify a longer detour via land outside current sight.
  const remembered = prior && recalledTerrain(prior)
  let missingLink = false
  if (!known && remembered && prior && remembered(Math.floor(target.x), Math.floor(target.y)) !== unseen) {
    const route = recalledContact(view, tree, target, reach, prior)
    if (route || !allowFrontier) return route
    missingLink = true
  }
  // A local estimate may end inside the field of view only if it can continue beyond it.
  // Each step decreases squared distance to the lead. Cache shared branches of the search.
  let extensions: Uint8Array | undefined
  function opensBeyondSight(pos: Position): boolean {
    if (!nav || !remembered) return true
    for (const [dx, dy] of cardinal) {
      if (dx * (target.x - pos.x) + dy * (target.y - pos.y) <= 0.5) continue
      const next = { x: pos.x + dx, y: pos.y + dy }
      const cell = indexOf(nav, next)
      if (cell < 0 || nav.cells[cell] === unseen) {
        const ground = remembered(Math.floor(next.x), Math.floor(next.y))
        if (ground === unseen || (!missingLink && ground === open)) return true
      } else if (!missingLink && nav.cells[cell] === open && cell !== origin) {
        extensions ??= new Uint8Array(nav.cells.length)
        if (!extensions[cell]) extensions[cell] = opensBeyondSight(next) ? 1 : 2
        if (extensions[cell] === 1) return true
      }
    }
    return false
  }
  let best = Infinity, chosen = -1, end: Position | undefined, onward = 0
  for (const node of tree.reached) {
    const pos = node === origin ? { x: view.x, y: view.y } : centerOf(nav,node)
    const remaining = Math.max(0, distance(pos,target) - reach)
    if (!known) {
      if (node === origin || remaining + 0.5 >= distance(view,target) - reach) continue
      const estimate = tree.costs[node] + 1.5 * remaining
      if (estimate >= best) continue
      // A partial route must lead beyond sight. An already surveyed cul-de-sac is not progress
      // just because it is closer to a rumoured resource on the far side of the water.
      if (remembered && !opensBeyondSight(pos)) continue
      // Approximate only the unseen leg. The endpoint and first movement are on observed, connected ground.
      best = estimate; chosen = node; end = pos; onward = remaining
      continue
    }
    // Final approach can begin from a bordering tile; do not jump over hazards by ray-casting from far away.
    if (remaining > 1.5) continue
    const finish = contactPoint(nav, pos, target, reach)
    if (!finish) continue
    if (node === origin && headsIntoBlock(blocked, finish.x - view.x, finish.y - view.y)) continue
    const risk = hazardsHere ? arrivalRisk(view,finish) : 0
    // A previous delivery may only break near ties. Keep the direct path, escape routes,
    // incomplete approaches and the physical distance and duration of each option untouched.
    const preference = !hazardsHere && delivery && view.deliveryEstimates
      ? deliveryPreference(view, delivery, firstStep(view, tree, node, finish)) : 0
    const estimate = tree.costs[node] + distance(pos,finish) * (1 + 8 * risk * risk) - preference
    if (estimate < best) { best = estimate; chosen = node; end = finish; onward = 0 }
  }
  if (end) {
    const path = itinerary(view, tree, chosen, end, onward)
    if (!known) path.complete = false
    return path
  }
  if (known && prior?.length) return recalledContact(view, tree, target, reach, prior)
}

export function escapeRoute(view: AgentPerception, threats: readonly PerceivedEntity[] = dangerousPredators(view)): KnownRoute | undefined {
  const tree = routes(view)
  if (!tree || !threats.length) return
  const {nav, origin} = tree
  const safeDistance = (point: Readonly<Position>) => Math.min(...threats.map(actor => {
    const range = distance(point,actor)
    return range + (clearSegment(nav, point, actor) ? 0 : 2)
  }))
  const initial = safeDistance(view)
  let best = 0, chosen = -1
  for (const node of tree.reached) {
    if (node === origin) continue
    const point = centerOf(nav,node)
    // Compare the end of each retreat and the exposure on the way, so an initially adverse turn can still win.
    const gain = safeDistance(point) - initial
    const exposure = tree.costs[node] - tree.walked[node]
    const score = gain - 0.10 * tree.walked[node] - 0.16 * exposure
    if (score > best) { best = score; chosen = node }
  }
  if (chosen >= 0) return itinerary(view,tree,chosen,centerOf(nav,chosen))
}

export function routeOffFire(view: AgentPerception): KnownRoute | undefined {
  const tree = routes(view)
  if (!tree) return
  const nearest = tree.reached.find(node => node !== tree.origin)
  if (nearest !== undefined) return itinerary(view, tree, nearest, centerOf(tree.nav, nearest))
}

function frontier(terrain: RememberedTerrain, x: number, y: number): boolean {
  return cardinal.some(([dx, dy]) => terrain(x + dx, y + dy) === unseen)
}

/** Estimate the next view using this individual's chart. Count the second cell only behind an unseen edge. */
export function frontierGain(terrain: RememberedTerrain, x: number, y: number): number {
  let gain = 0
  for (const [dx, dy] of cardinal) {
    if (terrain(x + dx, y + dy) !== unseen) continue
    gain += terrain(x + 2 * dx, y + 2 * dy) === unseen ? 1.5 : 1
  }
  return gain
}

interface RememberedStep { x: number; y: number; via: number; cost: number; settled?: true }
interface RememberedPaths {
  pathTo(x: number, y: number): RememberedStep | undefined
  firstFrontier(): RememberedStep | undefined
  all(): IterableIterator<RememberedStep>
}
const pathsByTree = new WeakMap<Tree, RememberedPaths>()

/** Search only previously observed land beyond the local paths. All goals in this decision can reuse the result. */
function rememberedPaths(tree: Tree, terrain: RememberedTerrain): RememberedPaths {
  const cached = pathsByTree.get(tree)
  if (cached) return cached
  const { nav } = tree
  const queue: QueueEntry[] = [], steps: RememberedStep[] = []
  const at = new Map<number | string, RememberedStep>()
  let firstFrontier: RememberedStep | undefined
  function canUseMemory(x: number, y: number): boolean {
    const here = indexOf(nav, { x, y })
    // Present obstacles override memory. Visible land disconnected locally may be reached by going around.
    const observed = nav.cells[here]
    return (here < 0 || observed === unseen || (observed === open && !Number.isFinite(tree.costs[here]))) &&
      terrain(x, y) === open
  }
  function offer(x: number, y: number, via: number, cost: number) {
    if (cost > tree.memoryRange || !canUseMemory(x, y)) return
    const key = terrainKey(x, y)
    const prior = at.get(key)
    if (prior && prior.cost <= cost) return
    const path = { x, y, via, cost }
    at.set(key, path)
    push(queue, { index: steps.push(path) - 1, cost })
  }
  for (const node of tree.reached) {
    if (node === tree.origin) continue
    const x = nav.left + node % nav.size, y = nav.top + Math.floor(node / nav.size)
    for (const [dx, dy] of cardinal) offer(x + dx, y + dy, node, tree.costs[node] + 1)
  }
  // Finish expanding a settled step before yielding so later goals resume
  // the same queue, including the original order of equally costly paths.
  function advance(until?: (path: RememberedStep) => boolean): void {
    while (queue.length) {
      const path = steps[pop(queue).index]
      if (at.get(terrainKey(path.x, path.y)) !== path) continue
      path.settled = true
      if (!firstFrontier && frontier(terrain, path.x, path.y)) firstFrontier = path
      for (const [dx, dy] of cardinal) offer(path.x + dx, path.y + dy, path.via, path.cost + 1)
      if (until?.(path)) return
    }
  }
  const graph: RememberedPaths = {
    pathTo(x, y) {
      const key = terrainKey(x, y)
      const path = at.get(key)
      if (path?.settled) return path
      if (!path && !canUseMemory(x, y)) return
      advance(step => step.x === x && step.y === y)
      return at.get(key)
    },
    firstFrontier() {
      if (!firstFrontier) advance(() => firstFrontier !== undefined)
      return firstFrontier
    },
    all() {
      advance()
      return at.values()
    },
  }
  pathsByTree.set(tree, graph)
  return graph
}

function followMemory(view: AgentPerception, tree: Tree, path: RememberedStep): KnownRoute {
  const via = centerOf(tree.nav, path.via)
  const route = itinerary(view, tree, path.via, via, path.cost - tree.costs[path.via])
  return { ...route, complete: true, destination: { x: path.x + 0.5, y: path.y + 0.5 } }
}

/** A confirmed dry cell or a remembered bank gives a plausible journey, never a remote interaction. */
function recalledContact(view: AgentPerception, tree: Tree, target: Readonly<Position>, reach: number,
  prior: ExplorationMemory): KnownRoute | undefined {
  const memory = rememberTerrain(view, prior)
  if (!memory) return
  const terrain = recalledTerrain(memory), x = Math.floor(target.x), y = Math.floor(target.y)
  const surface = terrain(x, y)
  if (surface === unseen) return
  const paths = rememberedPaths(tree, terrain)
  if (surface === open) {
    const path = paths.pathTo(x, y)
    if (path) return followMemory(view, tree, path)
  } else if (reach > 0) {
    // At most the four actual banks can count. A second channel or intervening land cannot extend one's reach.
    let nearest: RememberedStep | undefined
    for (const [dx, dy] of cardinal) {
      const nx = x + dx, ny = y + dy
      if (distance({ x: nx + 0.5, y: ny + 0.5 }, target) > reach) continue
      const path = paths.pathTo(nx, ny)
      if (path && (!nearest || path.cost < nearest.cost)) nearest = path
    }
    if (nearest) return followMemory(view, tree, nearest)
  }
}

type RankFrontier = (point: Position, gain: number, cost: number, step: Position) => number

/** Compare only new, locally reachable destinations. Commitments, remote routes and known resources
 * never enter this comparison. The normal route is the fixed reference for every alternative. */
function localFrontier(view: AgentPerception, tree: Tree, terrain: RememberedTerrain,
  rank: RankFrontier, rejected?: (point: Position) => boolean): KnownRoute | undefined {
  const counts = view.passageCounts
  const critical = Math.max(view.hunger, view.thirst ?? 0) >= PHYSIOLOGY.criticalNeed
  const compare = counts && critical && !view.onBurningGround && (view.senses?.air?.pressure ?? 0) < 0.16
  const options: { node: number; gain: number; score: number }[] | undefined = compare ? [] : undefined
  const rankSteps = view.routeEstimates || (counts && canAdjustRoute(view))
  const blocked = recentBlockedDirection(view)
  let best = Infinity, chosen = -1, expectedGain = 0
  for (const node of tree.reached) {
    const point = centerOf(tree.nav, node)
    if (node === tree.origin && (!view.illuminated || distance(view, point) < 0.15 ||
      headsIntoBlock(blocked, point.x - view.x, point.y - view.y))) continue
    const gain = frontierGain(terrain, Math.floor(point.x), Math.floor(point.y))
    if (!gain || rejected?.(point)) continue
    const score = rank(point, gain, tree.costs[node], rankSteps ? firstStep(view, tree, node, point) : point)
    if (score < best) { best = score; chosen = node; expectedGain = gain }
    options?.push({ node, gain, score })
  }
  if (chosen < 0) return
  const normal = itinerary(view, tree, chosen, centerOf(tree.nav, chosen))
  if (!options || !counts || normal.dangerSeconds || !Number.isFinite(normal.seconds)) return normal
  const tried = counts[bearing(normal.direction.x, normal.direction.y)]
  if (!tried) return normal

  // Keep the benefit of a continuing walk. A different compass sector can still lead straight back.
  const last = view.lastAction
  const previous = last?.kind === 'move' && last.distance > 0 && last.state !== 'blocked' ? last.position : undefined
  let alternative: KnownRoute | undefined, fewest = tried, bestScore = Infinity
  for (const { node, gain, score } of options) {
    if (node === chosen || gain < expectedGain || tree.walked[node] > normal.distance + 1e-8) continue
    const route = itinerary(view, tree, node, centerOf(tree.nav, node))
    if (route.dangerSeconds || route.seconds > normal.seconds + 1e-8 || route.distance < 0.001) continue
    const { x, y } = route.direction
    const attempts = counts[bearing(x, y)] ?? 0
    if (attempts >= tried || attempts > fewest || (attempts === fewest && score >= bestScore)) continue
    if (previous && (view.x - previous.x) * x + (view.y - previous.y) * y < -1e-8) continue
    alternative = route
    fewest = attempts
    bestScore = score
  }
  return alternative ? { ...alternative, recalledPassage: true } : normal
}

/** Short-range prospecting uses the same legal path and observed frontier as longer journeys. */
export function chooseKnownFrontier(view: AgentPerception, memory: ExplorationMemory, previous: Readonly<Position> | undefined,
  rank: RankFrontier, rejected: (point: Position) => boolean): KnownRoute | undefined {
  const tree = routes(view)
  if (!tree) return
  const terrain = recalledTerrain(memory)
  if (previous && distance(view, previous) > 0.4 && !rejected(previous)) {
    const node = indexOf(tree.nav, previous)
    if (node >= 0 && tree.parent[node] >= 0 && frontierGain(terrain, Math.floor(previous.x), Math.floor(previous.y))) {
      return itinerary(view, tree, node, centerOf(tree.nav, node))
    }
    if (frontierGain(terrain, Math.floor(previous.x), Math.floor(previous.y))) {
      const step = rememberedPaths(tree, terrain).pathTo(Math.floor(previous.x), Math.floor(previous.y))
      if (step) return followMemory(view, tree, step)
    }
  }
  const local = localFrontier(view, tree, terrain, rank, rejected)
  if (local) return local
  let best = Infinity
  const rankSteps = view.routeEstimates || (view.passageCounts && canAdjustRoute(view))
  let distant: RememberedStep | undefined
  for (const step of rememberedPaths(tree, terrain).all()) {
    const novelty = frontierGain(terrain, step.x, step.y)
    const point = { x: step.x + 0.5, y: step.y + 0.5 }
    if (!novelty || rejected(point)) continue
    const cost = rank(point, novelty, step.cost, rankSteps ? firstStep(view, tree, step.via, centerOf(tree.nav, step.via)) : point)
    if (cost < best) { best = cost; distant = step }
  }
  if (distant) return followMemory(view, tree, distant)
}

export function explorationRoute(view: AgentPerception, previous?: Readonly<Position>): KnownRoute | undefined {
  const tree = routes(view)
  const memory = rememberTerrain(view, view.illuminationMind?.terrain)
  if (!tree || !memory) return
  const terrain = recalledTerrain(memory)
  if (previous && distance(view, previous) > 0.4) {
    const x = Math.floor(previous.x), y = Math.floor(previous.y)
    const node = indexOf(tree.nav, previous)
    if (frontier(terrain, x, y)) {
      // The next point of a detour moves during the walk, but the frontier that justifies it does not.
      if (node >= 0 && tree.parent[node] >= 0) return itinerary(view, tree, node, centerOf(tree.nav, node))
      const recalled = rememberedPaths(tree, terrain).pathTo(x, y)
      if (recalled) return followMemory(view, tree, recalled)
    }
  }
  let hash = 17 + Math.floor(view.time / 17)
  for (const letter of view.id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619)
  const angle = (hash >>> 0) * (2 * Math.PI / 4294967296)
  const heading = view.heading ?? { x: Math.cos(angle), y: Math.sin(angle) }
  const recentPlaces = view.illuminationMind?.visited?.slice(-4) ?? []
  const curiosity = effectiveCuriosity(view.dna, view.illuminated)
  const discretionary = view.passageCounts && canAdjustRoute(view)
  const local = localFrontier(view, tree, terrain, (point, gain, cost, step) => {
    // When comparing actual attempts, heading is a tie-breaker, independent of sight range.
    const alignment = ((point.x - view.x) * heading.x + (point.y - view.y) * heading.y) /
      (discretionary ? Math.max(1, distance(view, point)) : 1)
    const revisiting = recentPlaces.reduce((cost, place) => Math.max(cost, 1 - distance(place, point) / 3), 0)
    return cost - 0.25 * alignment + surveyCost(view, step, 1.5 * revisiting, (0.25 + 0.95 * curiosity) * gain)
  })
  if (local) return local
  const next = rememberedPaths(tree, terrain).firstFrontier()
  if (next) return followMemory(view, tree, next)
}
