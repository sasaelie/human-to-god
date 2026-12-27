import type { Animal, Human, Position, World } from '../types/simulation'
import type { BurningTip } from './hearth'
import { rememberAnimalBurn } from './animalFire'
import { remember } from './brain/cognitiveMemory'
import { applyIntervalInjury, injuryBetween, injuryDuring, type TimedInjury } from './bodyHealth'
import { healthPointsLost, logInjury } from './islandJournal'
import { leaveRemains } from './remains'
import { walkTime } from './systems/humanMovement'
import { fractionAt, positionAt, proximityWindow, travelClock, type BodyPath, type TravelClock } from './bodyMotion'

type Body = Human | Animal
type Source = 'hearth' | 'wildfire' | 'torch'
export interface FlameInterval { duration: number; intensity: number; source: 'hearth' | 'wildfire' }
interface Start extends Position { body: Body }
interface MovingTip extends Position { end: Position; travel: TravelClock; duration: number; previousCarrier?: string; carrier?: string }
export interface ContactStep {
  dt: number
  cells: ReadonlyMap<number, FlameInterval>
  starts: Map<string, Start>
  tips: readonly BurningTip[]
}
interface Edge { time: number; change: number; source: Source }
interface FlameContact {
  path: BodyPath
  doses: TimedInjury[]
}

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
function indexTips(world: World, step: ContactStep, walks?: ReadonlyMap<Human, number>): Map<number, Set<MovingTip>> | undefined {
  if (!step.tips.length) return
  const bins = new Map<number, Set<MovingTip>>()
  for (const tip of step.tips) {
    const location = tip.object.location
    const carrier = location.kind === 'carried' ? step.starts.get(location.humanId)?.body : undefined
    const end = location.kind === 'ground' ? location : carrier ?? tip
    const moving: MovingTip = { x: tip.x, y: tip.y, end: { x: end.x, y: end.y }, duration: tip.duration,
      travel: travelClock(step.dt, carrier?.kind === 'human' && tip.carrier === carrier.id ? carrier : undefined, walks),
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

function torchSegment(edges: Edge[], from: number, to: number, x: number, y: number, dx: number, dy: number): void {
  const interval = proximityWindow(x, y, dx, dy, torchRadius)
  if (interval) addEdges(edges, from + (to - from) * interval[0], from + (to - from) * interval[1], torchIntensity, 'torch')
}

function torchEdges(edges: Edge[], tip: MovingTip, start: Start, travel: TravelClock, dt: number): void {
  if (tip.carrier === start.body.id || tip.previousCarrier === start.body.id) return
  const last = Math.min(dt, tip.duration)
  const changes = [travel.slowUntil, travel.stopsAt, tip.travel.slowUntil, tip.travel.stopsAt]
    .filter(time => time > 0 && time < last).sort((a, b) => a - b)
  changes.push(last)
  const dx = start.body.x - start.x, dy = start.body.y - start.y
  const tipDx = tip.end.x - tip.x, tipDy = tip.end.y - tip.y
  let from = 0, x = start.x - tip.x, y = start.y - tip.y
  for (const to of changes) {
    if (to <= from) continue
    const bodyPart = fractionAt(travel, to), tipPart = fractionAt(tip.travel, to)
    const nextX = start.x - tip.x + bodyPart * dx - tipPart * tipDx
    const nextY = start.y - tip.y + bodyPart * dy - tipPart * tipDy
    torchSegment(edges, from, to, x, y, nextX - x, nextY - y)
    from = to; x = nextX; y = nextY
  }
}

function contactFor(world: World, step: ContactStep, start: Start, bins?: Map<number, Set<MovingTip>>, walks?: ReadonlyMap<Human, number>) {
  const body = start.body
  const cell = Math.floor(start.y) * world.width + Math.floor(start.x)
  if (Math.floor(body.x) === Math.floor(start.x) && Math.floor(body.y) === Math.floor(start.y) &&
      !step.cells.has(cell) && !bins?.has(cell)) return
  const edges: Edge[] = []
  const travel = travelClock(step.dt, body.kind === 'human' ? body : undefined, walks)
  let nearby: Set<MovingTip> | undefined
  visitPath(world.width, start, body, (index, enter, leave) => {
    const fire = step.cells.get(index)
    if (fire) addEdges(edges, walkTime(enter * travel.normalTime, travel.slowUntil),
      Math.min(walkTime(leave * travel.normalTime, travel.slowUntil), fire.duration), fire.intensity, fire.source)
    const group = bins?.get(index)
    if (group) {
      nearby ??= new Set()
      for (const tip of group) nearby.add(tip)
    }
  })
  if (travel.stopsAt < step.dt) {
    const fire = step.cells.get(Math.floor(body.y) * world.width + Math.floor(body.x))
    if (fire) addEdges(edges, travel.stopsAt, Math.min(step.dt, fire.duration), fire.intensity, fire.source)
  }
  if (nearby) for (const tip of nearby) torchEdges(edges, tip, start, travel, step.dt)
  if (!edges.length) return
  edges.sort((a, b) => a.time - b.time)
  let hearth = 0, wildfire = 0, torch = 0, previous = edges[0].time
  const doses: TimedInjury[] = []
  for (const edge of edges) {
    // One skin surface receives the strongest contacting flame. Overlapping tips or a
    // branch lying in its hearth must not charge the same interval of contact twice.
    const tip = torch > 1e-8 ? torchIntensity : 0
    const intensity = Math.max(hearth, wildfire, tip)
    if (intensity > 1e-8 && edge.time > previous) {
      const source = intensity === wildfire ? 'wildfire' : intensity === hearth ? 'hearth' : 'torch'
      doses.push(injuryDuring(causes[source], intensity * damagePerSecond, previous, edge.time, source))
    }
    if (edge.source === 'hearth') hearth += edge.change
    else if (edge.source === 'wildfire') wildfire += edge.change
    else torch += edge.change
    previous = edge.time
  }
  if (!doses.length) return
  return { doses, path: { from: start, to: { x: body.x, y: body.y }, clock: travel } }
}

export function collectFlameContacts(world: World, step: ContactStep, walks?: ReadonlyMap<Human, number>): Map<Body, FlameContact> {
  const bins = indexTips(world, step, walks)
  const contacts = new Map<Body, FlameContact>()
  for (const group of [world.humans, world.animals]) for (const body of group) {
    const start = step.starts.get(body.id)
    if (!start || (body.health ?? 100) <= 0) continue
    const contact = contactFor(world, step, start, bins, walks)
    if (contact) contacts.set(body, contact)
  }
  return contacts
}

export function recordBurn(world: World, body: Body, damage: number, spot: Position, at: number): void {
  if (body.kind !== 'human') {
    rememberAnimalBurn(world, body, damage, spot, at)
    return
  }
  const recent = body.spatialMemory.some(memory => memory.kind === 'danger' && at - memory.timestamp < 5 &&
    Math.hypot(memory.x - spot.x, memory.y - spot.y) < 1)
  const injury = 'A été brûlé au contact des flammes'
  if (!recent || !body.logs.some(log => log.startsWith(injury))) {
    remember(body, { ...spot, kind: 'danger', timestamp: at, strength: 0.85 })
    body.nextDecisionAt = at
    logInjury(world, body, `${injury} et a perdu ${healthPointsLost(damage)}.`, at)
  }
}

/** When advanced on its own, the fire still transfers its full physical dose. */
export function finishFireStep(world: World, step: ContactStep): void {
  const contacts = collectFlameContacts(world, step)
  for (const group of [world.humans, world.animals]) {
    for (let i = group.length - 1; i >= 0; i--) {
      const body = group[i]
      const contact = contacts.get(body)
      if (!contact) continue
      const { dose, at, cause } = injuryBetween(contact.doses, body.health ?? 100, 0, step.dt)
      const first = contact.doses[0]
      const spot = positionAt(contact.path, cause ? at : (first.start + first.end) / 2)
      const damage = applyIntervalInjury(body, contact.doses, { dose, at }, 0)
      recordBurn(world, body, damage, spot, world.elapsedSeconds + at)
      if (body.health !== 0) continue
      Object.assign(body, spot)
      if (body.kind === 'human') body.fatalInjury = cause
      leaveRemains(world, body, cause, world.elapsedSeconds + at)
      group.splice(i, 1)
    }
  }
}
