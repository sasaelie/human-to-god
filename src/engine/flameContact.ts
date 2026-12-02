import type { Animal, Human, Position, World } from '../types/simulation'
import type { BurningTip } from './hearth'
import { rememberAnimalBurn } from './animalFire'
import { remember } from './brain/cognitiveMemory'
import { applyInjury } from './bodyHealth'
import { logHuman, recordIslandEvent } from './islandJournal'
import { leaveRemains } from './remains'

type Body = Human | Animal
type Source = 'hearth' | 'wildfire' | 'torch'
export interface FlameInterval { duration: number; intensity: number; source: 'hearth' | 'wildfire' }
interface Start extends Position { body: Body }
interface MovingTip extends Position { end: Position; duration: number; previousCarrier?: string; carrier?: string }
interface ContactStep {
  dt: number
  cells: ReadonlyMap<number, FlameInterval>
  starts: Map<string, Start>
  tips: readonly BurningTip[]
}
interface Edge { time: number; change: number; source: Source }

const torchRadius = 0.18
const torchIntensity = 0.6
const damagePerSecond = 12
const causes: Record<Source, string> = {
  wildfire: 'aux brûlures de l’incendie', hearth: 'aux brûlures du feu de camp', torch: 'aux brûlures de la branche enflammée',
}

export function startFlameContact(world: World, dt: number, cells: ReadonlyMap<number, FlameInterval>, tips: readonly BurningTip[]): ContactStep | undefined {
  if (!cells.size && !tips.length) return
  const starts = new Map<string, Start>()
  for (const group of [world.humans, world.animals]) for (const body of group) {
    starts.set(body.id, { body, x: body.x, y: body.y })
  }
  return { dt, cells, starts, tips }
}

/** Visit only positive-duration intervals. A corner grazed at a single instant transfers no heat. */
function visitPath(width: number, from: Position, to: Position, visit: (cell: number, enter: number, leave: number) => void): void {
  let x = Math.floor(from.x), y = Math.floor(from.y)
  const dx = to.x - from.x, dy = to.y - from.y
  const sx = Math.sign(dx), sy = Math.sign(dy)
  const strideX = dx ? 1 / Math.abs(dx) : Infinity, strideY = dy ? 1 / Math.abs(dy) : Infinity
  let nextX = dx ? ((sx > 0 ? x + 1 : x) - from.x) / dx : Infinity
  let nextY = dy ? ((sy > 0 ? y + 1 : y) - from.y) / dy : Infinity
  let enter = 0
  while (enter < 1) {
    const leave = Math.min(nextX, nextY, 1)
    if (leave > enter) visit(y * width + x, enter, leave)
    if (leave >= 1) break
    if (nextX <= leave) { x += sx; nextX += strideX }
    if (nextY <= leave) { y += sy; nextY += strideY }
    enter = leave
  }
}

/** Bin the swept tip once; its carrier's body is never considered a contact with its own flame. */
function indexTips(world: World, step: ContactStep): Map<number, Set<MovingTip>> | undefined {
  if (!step.tips.length) return
  const bins = new Map<number, Set<MovingTip>>()
  for (const tip of step.tips) {
    const location = tip.object.location
    const end = location.kind === 'ground' ? location : step.starts.get(location.humanId)?.body
    const moving: MovingTip = { x: tip.x, y: tip.y, end: end ?? tip, duration: tip.duration,
      previousCarrier: tip.carrier, carrier: location.kind === 'carried' ? location.humanId : undefined }
    visitPath(world.width, tip, moving.end, cell => {
      const col = cell % world.width, row = Math.floor(cell / world.width)
      for (let y = Math.max(0, row - 1); y <= Math.min(row + 1, world.height - 1); y++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(col + 1, world.width - 1); x++) {
          const key = y * world.width + x, group = bins.get(key)
          if (group) group.add(moving)
          else bins.set(key, new Set([moving]))
        }
      }
    })
  }
  return bins
}

function addEdges(edges: Edge[], start: number, end: number, intensity: number, source: Source): void {
  if (end > start && intensity > 0) edges.push({ time: start, change: intensity, source }, { time: end, change: -intensity, source })
}

function torchEdges(edges: Edge[], tip: MovingTip, start: Start, dt: number): void {
  const end = start.body
  if (tip.carrier === end.id || tip.previousCarrier === end.id) return
  const x = start.x - tip.x, y = start.y - tip.y
  const dx = (end.x - start.x) - (tip.end.x - tip.x), dy = (end.y - start.y) - (tip.end.y - tip.y)
  const a = dx * dx + dy * dy, c = x * x + y * y - torchRadius ** 2
  if (!a) {
    if (c < 0) addEdges(edges, 0, Math.min(dt, tip.duration), torchIntensity, 'torch')
    return
  }
  const b = x * dx + y * dy, determinant = b * b - a * c
  if (determinant <= 0) return
  const half = Math.sqrt(determinant)
  addEdges(edges, Math.max(0, dt * (-b - half) / a), Math.min(tip.duration, dt, dt * (-b + half) / a), torchIntensity, 'torch')
}

function contactFor(world: World, step: ContactStep, start: Start, bins?: Map<number, Set<MovingTip>>) {
  const body = start.body
  const cell = Math.floor(start.y) * world.width + Math.floor(start.x)
  if (Math.floor(body.x) === Math.floor(start.x) && Math.floor(body.y) === Math.floor(start.y) &&
      !step.cells.has(cell) && !bins?.has(cell)) return
  const edges: Edge[] = []
  let nearby: Set<MovingTip> | undefined
  visitPath(world.width, start, body, (index, enter, leave) => {
    const fire = step.cells.get(index)
    if (fire) addEdges(edges, enter * step.dt, Math.min(leave * step.dt, fire.duration), fire.intensity, fire.source)
    const group = bins?.get(index)
    if (group) {
      nearby ??= new Set()
      for (const tip of group) nearby.add(tip)
    }
  })
  if (nearby) for (const tip of nearby) torchEdges(edges, tip, start, step.dt)
  if (!edges.length) return
  edges.sort((a, b) => a.time - b.time)
  let hearth = 0, wildfire = 0, torch = 0, dose = 0, previous = edges[0].time
  let at = previous, source: Source = edges[0].source
  const health = body.health ?? 100
  for (const edge of edges) {
    // One skin surface receives the strongest contacting flame. Overlapping tips or a
    // branch lying in its hearth must not charge the same interval of contact twice.
    const tip = torch > 1e-8 ? torchIntensity : 0
    const intensity = Math.max(hearth, wildfire, tip)
    const rate = intensity * damagePerSecond
    const amount = rate * (edge.time - previous)
    if (amount > 0) {
      if (!dose || dose + amount >= health) {
        source = intensity === wildfire ? 'wildfire' : intensity === hearth ? 'hearth' : 'torch'
        at = dose + amount >= health ? previous + (health - dose) / rate : (previous + edge.time) / 2
      }
      dose += amount
      if (dose >= health) break
    }
    if (edge.source === 'hearth') hearth += edge.change
    else if (edge.source === 'wildfire') wildfire += edge.change
    else torch += edge.change
    previous = edge.time
  }
  if (!(dose > 0)) return
  const fraction = at / step.dt
  return { dose, startsAfter: edges[0].time, cause: causes[source], at: world.elapsedSeconds + at,
    spot: { x: start.x + (body.x - start.x) * fraction, y: start.y + (body.y - start.y) * fraction } }
}

/** Resolve contact after actual motion, even for an animal that retreated or a human who stayed still. */
export function finishFireStep(
  world: World, step: ContactStep,
  priorDeath?: (human: Human, before: number, from: Position) => { after: number; cause: string } | undefined,
): ReadonlySet<Human> | undefined {
  let burned: Set<Human> | undefined
  const bins = indexTips(world, step)
  for (const group of [world.humans, world.animals]) {
    for (let i = group.length - 1; i >= 0; i--) {
      const body = group[i], start = step.starts.get(body.id)
      if (!start || (body.health ?? 100) <= 0) continue
      const contact = contactFor(world, step, start, bins)
      if (!contact) continue
      if (body.kind === 'human' && contact.startsAfter > 0 && priorDeath) {
        const earlier = priorDeath(body, contact.startsAfter, start)
        if (earlier) {
          const fraction = earlier.after / step.dt
          body.x = start.x + (body.x - start.x) * fraction
          body.y = start.y + (body.y - start.y) * fraction
          applyInjury(body, body.health)
          body.fatalInjury = earlier.cause
          leaveRemains(world, body, earlier.cause, world.elapsedSeconds + earlier.after)
          group.splice(i, 1)
          continue
        }
      }
      const { at, spot, cause } = contact
      const damage = applyInjury(body, contact.dose)
      if (body.kind === 'human') {
        burned ??= new Set()
        burned.add(body)
        const recent = body.spatialMemory.some(memory => memory.kind === 'danger' && at - memory.timestamp < 5 &&
          Math.hypot(memory.x - spot.x, memory.y - spot.y) < 1)
        const injury = 'Les flammes lui ont brûlé la peau.'
        if (!recent || !body.logs.includes(injury)) {
          remember(body, { ...spot, kind: 'danger', timestamp: at, strength: 0.85 })
          logHuman(body, injury)
          body.nextDecisionAt = at
          recordIslandEvent(world, 'human', `${body.name} a été pris dans les flammes.`, body.id, at)
        }
      } else rememberAnimalBurn(world, body, damage, spot, at)
      if (body.health !== 0) continue
      body.x = spot.x
      body.y = spot.y
      if (body.kind === 'human') body.fatalInjury = cause
      leaveRemains(world, body, cause, at)
      group.splice(i, 1)
    }
  }
  return burned
}
