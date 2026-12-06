import type { Human, Position, World } from '../../types/simulation'
import type { AgentPerception, PerceivedEntity } from '../brain/AgentBrain'
import { canEnterCave, worldCaves } from '../caves'
import { canEnterHut, HUT_RADIUS } from '../hutStructure'
import { PHYSIOLOGY } from '../constants'
import { effectiveSpeed } from '../humanLife'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { reportedWolf, threatPressure } from './protection'
import { headsIntoBlock, recentBlockedDirection } from '../actionOutcome'
import { recalledTerrain, rememberTerrain, terrainCell, terrainKey, type RememberedTerrain } from './explorationMemory'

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
}

interface SeenTerrain {
  x: number
  y: number
  tiles: World['tiles']
  hydrologyVersion: World['hydrologyVersion']
  craters: World['craters']
  cells: Uint8Array
}
const lastView = new WeakMap<Human, SeenTerrain>()

function visibleTerrain(world: World, human: Human, left: number, top: number, size: number): Uint8Array {
  const prior = lastView.get(human)
  if (prior && prior.x === human.x && prior.y === human.y && prior.tiles === world.tiles &&
      prior.hydrologyVersion === world.hydrologyVersion && prior.craters === world.craters) return prior.cells
  const cells = new Uint8Array(size * size)
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const x = col + left, y = row + top
      const center = { x: x + 0.5, y: y + 0.5 }
      if (distance(human, center) > SIGHT_RADIUS) continue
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
  lastView.set(human, { x: human.x, y: human.y, tiles: world.tiles, hydrologyVersion: world.hydrologyVersion, craters: world.craters, cells })
  return cells
}

export function perceiveNavigation(world: World, human: Human, _observed?: readonly PerceivedEntity[]): IlluminationNavigation {
  const size = SIGHT_RADIUS * 2 + 1
  const left = Math.floor(human.x) - SIGHT_RADIUS, top = Math.floor(human.y) - SIGHT_RADIUS
  const ground = visibleTerrain(world,human,left,top,size).slice()
  const cells = ground.slice()
  const nav = { left, top, size, cells, ground, speed: PHYSIOLOGY.walkSpeed * effectiveSpeed(human), slowSeconds: Math.max(0, human.slowRemaining) }
  for (const fire of world.fires ?? []) {
    if (fire.fuel <= 0 || fire.intensity <= 0) continue
    const index = indexOf(nav, { x: fire.cell % world.width, y: Math.floor(fire.cell / world.width) })
    if (cells[index] === open) cells[index] = closed
  }
  for (const cave of worldCaves(world)) {
    if (distance(human,cave) > SIGHT_RADIUS + cave.radius || canEnterCave(world,human,cave)) continue
    for (let y = Math.floor(cave.y - cave.radius); y <= Math.floor(cave.y + cave.radius); y++) {
      for (let x = Math.floor(cave.x - cave.radius); x <= Math.floor(cave.x + cave.radius); x++) {
        const point = { x: x + 0.5, y: y + 0.5 }, index = indexOf(nav,point)
        if (cells[index] === open && !canEnterCave(world,human,point)) cells[index] = closed
      }
    }
  }
  for (const hut of world.huts ?? []) {
    if (distance(human, hut) > SIGHT_RADIUS + HUT_RADIUS || canEnterHut(world, human, hut)) continue
    for (let y = Math.floor(hut.y - HUT_RADIUS); y <= Math.floor(hut.y + HUT_RADIUS); y++) {
      for (let x = Math.floor(hut.x - HUT_RADIUS); x <= Math.floor(hut.x + HUT_RADIUS); x++) {
        const point = { x: x + 0.5, y: y + 0.5 }, index = indexOf(nav, point)
        if (cells[index] === open && distance(hut, point) <= HUT_RADIUS) cells[index] = closed
      }
    }
  }
  // Standing in fire still leaves a starting node from which to escape.
  cells[SIGHT_RADIUS * size + SIGHT_RADIUS] = open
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
  const visible = view.nearby.filter(actor => actor.kind === 'predator' && actor.species !== 'fox')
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
  for (const actor of routeHazards(view)) {
    const pressure = threatPressure(view, actor, position)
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
  const tree = { nav, origin, parent, walked, costs, reached, hazards }
  trees.set(view, tree)
  return tree
}

function travelSeconds(view: AgentPerception, nav: IlluminationNavigation, length: number): number {
  const speed = view.travelSpeed ?? nav.speed
  if (!(speed > 0)) return length > 0 ? Infinity : 0
  const slowed = Math.min(length, speed * PHYSIOLOGY.toxicSpeedMultiplier * nav.slowSeconds)
  return slowed / (speed * PHYSIOLOGY.toxicSpeedMultiplier) + (length - slowed) / speed
}

function itinerary(view: AgentPerception, tree: Tree, node: number, end: Position, onward = 0): KnownRoute {
  const { nav, origin, parent } = tree
  const pivot = node === origin ? view : centerOf(nav,node)
  let waypoint = end
  if (node !== origin) {
    let child = node
    while (parent[child] !== origin) child = parent[child]
    waypoint = centerOf(nav,child)
    // On a safe straight stretch, one action can cover several tiles without crossing a planned turn.
    if (!tree.hazards.length && !headsIntoBlock(recentBlockedDirection(view), end.x - view.x, end.y - view.y) && clearSegment(nav, view, end)) waypoint = end
  }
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

export function routeTo(view: AgentPerception, target: Readonly<Position>, reach = 0): KnownRoute | undefined {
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
  const prior = view.illuminationMind?.terrain
  if (!known && prior && recalledTerrain(prior)(Math.floor(target.x), Math.floor(target.y)) !== unseen) {
    return recalledContact(view, tree, target, reach)
  }
  let best = Infinity, chosen = -1, end: Position | undefined, onward = 0
  for (const node of tree.reached) {
    const pos = node === origin ? { x: view.x, y: view.y } : centerOf(nav,node)
    const remaining = Math.max(0, distance(pos,target) - reach)
    if (!known) {
      if (node === origin || remaining + 0.5 >= distance(view,target) - reach) continue
      // Approximate only the unseen leg. The endpoint and first movement are on observed, connected ground.
      const estimate = tree.costs[node] + 1.5 * remaining
      if (estimate < best) { best = estimate; chosen = node; end = pos; onward = remaining }
      continue
    }
    // Final approach can begin from a bordering tile; do not jump over hazards by ray-casting from far away.
    if (remaining > 1.5) continue
    const finish = contactPoint(nav, pos, target, reach)
    if (!finish) continue
    if (node === origin && headsIntoBlock(blocked, finish.x - view.x, finish.y - view.y)) continue
    const risk = hazardsHere ? arrivalRisk(view,finish) : 0
    const estimate = tree.costs[node] + distance(pos,finish) * (1 + 8 * risk * risk)
    if (estimate < best) { best = estimate; chosen = node; end = finish; onward = 0 }
  }
  if (end) return itinerary(view,tree,chosen,end,onward)
  if (known && prior?.length) return recalledContact(view, tree, target, reach)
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

interface RememberedStep { x: number; y: number; via: number; cost: number }
interface RememberedPaths {
  at: Map<number | string, RememberedStep>
  firstFrontier?: RememberedStep
}
const pathsByTree = new WeakMap<Tree, RememberedPaths>()

/** Search only previously observed land beyond the local paths. All goals in this decision can reuse the result. */
function rememberedPaths(tree: Tree, terrain: RememberedTerrain): RememberedPaths {
  const cached = pathsByTree.get(tree)
  if (cached) return cached
  const { nav } = tree
  const queue: QueueEntry[] = [], steps: RememberedStep[] = []
  const graph: RememberedPaths = { at: new Map() }
  function offer(x: number, y: number, via: number, cost: number) {
    if (terrain(x, y) !== open) return
    const here = indexOf(nav, { x, y })
    // Present obstacles override memory. Visible land disconnected locally may be reached by going around.
    if (here >= 0 && nav.cells[here] !== unseen && (nav.cells[here] !== open || Number.isFinite(tree.costs[here]))) return
    const key = terrainKey(x, y)
    const prior = graph.at.get(key)
    if (prior && prior.cost <= cost) return
    const path = { x, y, via, cost }
    graph.at.set(key, path)
    push(queue, { index: steps.push(path) - 1, cost })
  }
  for (const node of tree.reached) {
    if (node === tree.origin) continue
    const x = nav.left + node % nav.size, y = nav.top + Math.floor(node / nav.size)
    for (const [dx, dy] of cardinal) offer(x + dx, y + dy, node, tree.costs[node] + 1)
  }
  while (queue.length) {
    const path = steps[pop(queue).index]
    if (graph.at.get(terrainKey(path.x, path.y)) !== path) continue
    if (!graph.firstFrontier && frontier(terrain, path.x, path.y)) graph.firstFrontier = path
    for (const [dx, dy] of cardinal) offer(path.x + dx, path.y + dy, path.via, path.cost + 1)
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
function recalledContact(view: AgentPerception, tree: Tree, target: Readonly<Position>, reach: number): KnownRoute | undefined {
  const memory = rememberTerrain(view, view.illuminationMind?.terrain)
  if (!memory) return
  const terrain = recalledTerrain(memory), x = Math.floor(target.x), y = Math.floor(target.y)
  const surface = terrain(x, y)
  if (surface === unseen) return
  const paths = rememberedPaths(tree, terrain)
  if (surface === open) {
    const path = paths.at.get(terrainKey(x, y))
    if (path) return followMemory(view, tree, path)
  } else if (reach > 0) {
    // At most the four actual banks can count. A second channel or intervening land cannot extend one's reach.
    let nearest: RememberedStep | undefined
    for (const [dx, dy] of cardinal) {
      const path = paths.at.get(terrainKey(x + dx, y + dy))
      if (path && distance({ x: path.x + 0.5, y: path.y + 0.5 }, target) <= reach && (!nearest || path.cost < nearest.cost)) nearest = path
    }
    if (nearest) return followMemory(view, tree, nearest)
  }
}

export function explorationRoute(view: AgentPerception, previous?: Readonly<Position>): KnownRoute | undefined {
  const tree = routes(view)
  const memory = rememberTerrain(view, view.illuminationMind?.terrain)
  if (!tree || !memory) return
  const terrain = recalledTerrain(memory)
  if (previous && distance(view, previous) > 0.4) {
    const node = indexOf(tree.nav, previous)
    if (node >= 0 && tree.parent[node] >= 0 && frontier(terrain, Math.floor(previous.x), Math.floor(previous.y))) {
      // A destination is absolute. Replacing it by a contact point slowly moves the goal back towards the traveller.
      return itinerary(view, tree, node, centerOf(tree.nav, node))
    }
  }
  let hash = 17 + Math.floor(view.time / 17)
  for (const letter of view.id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619)
  const angle = (hash >>> 0) * (2 * Math.PI / 4294967296)
  const heading = view.heading ?? { x: Math.cos(angle), y: Math.sin(angle) }
  let best = Infinity, chosen = -1
  const blocked = recentBlockedDirection(view)
  for (const node of tree.reached) {
    const point = centerOf(tree.nav, node)
    if (node === tree.origin && distance(view, point) < 0.15) continue
    if (node === tree.origin && headsIntoBlock(blocked, point.x - view.x, point.y - view.y)) continue
    if (!frontier(terrain, Math.floor(point.x), Math.floor(point.y))) continue
    const alignment = (point.x - view.x) * heading.x + (point.y - view.y) * heading.y
    const score = tree.costs[node] - 0.25 * alignment
    if (score < best) { best = score; chosen = node }
  }
  if (chosen >= 0) return itinerary(view, tree, chosen, centerOf(tree.nav, chosen))
  const next = rememberedPaths(tree, terrain).firstFrontier
  if (next) return followMemory(view, tree, next)
}
