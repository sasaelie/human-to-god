import type { MaterialAction, MaterialObject } from '../../types/materials'
import type { Human, Position, Tile, World } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { bodySignals, injuryForecast } from '../brain/bodySignals'
import { canEnterCave, settleCaveOccupant } from '../caves'
import { canEnterHut } from '../hutStructure'
import { isFlooded } from '../disasterTerrain'
import { nearbyTreeBranches } from '../forest'
import { isExposedGround } from '../groundSurface'
import { useImplement } from '../implementUse'
import { logHuman } from '../islandJournal'
import { materialProperties, materialReach } from '../materials'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { availableShrubFiber } from '../systems/resourceSystem'
import { traversableFraction } from '../terrainMovement'
import { SECONDS_PER_DAY } from '../worldUnits'
import { arrivalRisk, routeTo } from './routes'
import { deliveryTarget } from '../brain/deliveries'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY, RESOURCES } from '../constants'
import { chooseWoodSupply, type BuildingChoice } from './woodSupply'
import { refused, type WorkRefusal, type WorkResult } from '../workResult'
import { refreshWorkFeedback } from '../actionOutcome'

/** These are stocks on the island's material scale: three wood portions and two fibre portions. */
export const CANOE_WOOD = 1.35
export const CANOE_FIBER = 0.18
const workRange = 1.4
const maxPassage = 32
const paddleEnergyPerCell = 0.18
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
type Stock = 'branch' | 'fiber'

export interface Canoe extends Position {
  id: string
  builderId: string
  home: Position
  wood: number
  fiber: number
  formed: number
  heading: number
  pilotId?: string
  departure?: number
  trail?: number[]
  leg?: number
  lastLandingAt?: number
  returning?: true
  destinationBank?: number
}

export type CanoeAction =
  | { type: 'canoe'; verb: 'supply'; bank: Position; objectId: string }
  | { type: 'canoe'; verb: 'shape' | 'wait'; boatId: string }
  | { type: 'canoe'; verb: 'embark'; boatId: string; destinationBank?: number }
  | { type: 'canoe'; verb: 'paddle' | 'land'; boatId: string; cell: number; returning?: true }

const point = (p: Position): Position => ({ x: p.x, y: p.y })
function cellAt(world: Pick<World, 'width' | 'height'>, p: Position): number {
  return p.x >= 0 && p.x < world.width && p.y >= 0 && p.y < world.height ? Math.floor(p.y) * world.width + Math.floor(p.x) : -1
}
function center(world: Pick<World, 'width'>, cell: number): Position {
  return { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
}
function neighbors(world: Pick<World, 'width' | 'height'>, cell: number): number[] {
  const x = cell % world.width, y = Math.floor(cell / world.width), result: number[] = []
  if (x + 1 < world.width) result.push(cell + 1)
  if (x > 0) result.push(cell - 1)
  if (y + 1 < world.height) result.push(cell + world.width)
  if (y > 0) result.push(cell - world.width)
  return result
}
function floats(tile: Tile | undefined): boolean {
  return !!tile && (tile.biome === 'deep_water' || tile.biome === 'shallow_water' || tile.freshwater === 'lake' || tile.freshwater === 'river')
}
function activeHazard(world: World, cell: number): boolean {
  return isFlooded(world, cell) || !!world.fires?.some(fire => fire.cell === cell && fire.intensity > 0 && fire.fuel > 0)
}
function clearWater(world: World, cell: number): boolean {
  return floats(world.tiles[cell]) && !activeHazard(world, cell)
}
function landingRefusal(world: World, human: Human, cell: number): WorkRefusal | undefined {
  if (!isExposedGround(world, cell) || activeHazard(world, cell)) return 'unsafe'
  const p = center(world, cell)
  if (!canEnterCave(world, human, p) || !canEnterHut(world, human, p)) return 'capacity'
}
function safeLanding(world: World, human: Human, cell: number): boolean {
  return landingRefusal(world, human, cell) === undefined
}
function accessibleBank(world: World, human: Human, cell: number): boolean {
  return safeLanding(world, human, cell) && neighbors(world, cell).some(c => clearWater(world, c))
}
function dryBank(world: World, cell: number): boolean {
  return isExposedGround(world, cell) && !activeHazard(world, cell) && neighbors(world, cell).some(c => clearWater(world, c))
}
function worksiteRefusal(world: World, human: Human, p: Position): WorkRefusal | undefined {
  if (!(distance(human, p) <= workRange)) return 'outOfReach'
  if (traversableFraction(world, human, p) !== 1) return 'blocked'
}
const near = (world: World, human: Human, p: Position) => worksiteRefusal(world, human, p) === undefined
export const canoeReady = (boat: Canoe) => boat.formed >= 1
export const aboardCanoe = (world: World, humanId: string) => world.canoes?.find(b => b.pilotId === humanId)

type Ingredient = Position & { id: string; kind: Stock; held?: boolean; action?: MaterialAction }
interface Landing { cell: number; way: number; steps: number; novelty: number; fromHome: number; useful: boolean }
interface WaterView { current: number; landings: Landing[]; open?: number; retreat?: number; stranded?: boolean; legAllowed?: boolean }
interface Embarkation {
  boat: Canoe
  bank: Position
  seconds: number
  dangerSeconds: number
}
interface Passage extends Embarkation {
  need: 'food' | 'water'
  target: Position & { id: string }
  landing: number
  energyCost: number
}
export interface CanoePerception {
  aboard: boolean
  boat?: Canoe
  bank?: Position
  supplies?: Ingredient[]
  freeHand?: string
  chart?: WaterView
  passages?: Passage[]
  embarkations?: Embarkation[]
}

function visibleBank(world: World, human: Human, view: AgentPerception): Position | undefined {
  const candidates: Position[] = []
  for (let y = Math.max(0, Math.floor(human.y) - SIGHT_RADIUS); y <= Math.min(world.height - 1, Math.floor(human.y) + SIGHT_RADIUS); y++) {
    for (let x = Math.max(0, Math.floor(human.x) - SIGHT_RADIUS); x <= Math.min(world.width - 1, Math.floor(human.x) + SIGHT_RADIUS); x++) {
      const spot = { x: x + 0.5, y: y + 0.5 }
      if (distance(human, spot) <= SIGHT_RADIUS && dryBank(world, y * world.width + x) && canSeeAcrossRelief(world, human, spot)) candidates.push(spot)
    }
  }
  candidates.sort((a, b) => distance(human, a) - distance(human, b))
  return candidates.find(bank => near(world, human, bank) || !!routeTo(view, bank, workRange * 0.8)?.complete)
}

function stockOf(piece: MaterialObject): Stock | undefined {
  const part = piece.parts[0]
  if (piece.implement || piece.location.tool || piece.parts.length !== 1 || part.lit || part.mass <= 0) return
  return part.kind === 'branch' || part.kind === 'fiber' ? part.kind : undefined
}

function shipSupplies(world: World, human: Human, view: AgentPerception): Ingredient[] {
  const seen: Ingredient[] = []
  const visible = (p: Position) => distance(human, p) <= SIGHT_RADIUS && canSeeAcrossRelief(world, human, p)
  function add(p: Position, id: string, kind: Stock, held = false) {
    if (!held && (!visible(p) || !isExposedGround(world, cellAt(world, p)))) return
    const action = view.materialOptions?.find(a => a.targetId === id && (a.gesture === 'take' || a.gesture === 'detach'))
    seen.push({ ...point(p), id, kind, held, action })
  }
  for (const piece of world.objects ?? []) {
    const kind = stockOf(piece)
    if (!kind) continue
    const loc = piece.location
    if (loc.kind === 'ground') add(loc, piece.id, kind)
    else if (loc.humanId === human.id && !loc.worn) add(human, piece.id, kind, true)
  }
  for (const tree of nearbyTreeBranches(world, human.x, human.y, SIGHT_RADIUS)) {
    if (tree.availableKg >= materialProperties.branch.mass) add(tree, tree.id, 'branch')
  }
  for (const bush of world.resources) {
    if (distance(human, bush) <= SIGHT_RADIUS && availableShrubFiber(world, bush) >= materialProperties.fiber.mass) add(bush, bush.id, 'fiber')
  }
  return seen
}

function chartFromBoat(world: World, human: Human, view: AgentPerception, boat: Canoe): WaterView {
  const current = cellAt(world, boat), landings: Landing[] = []
  if (!floats(world.tiles[current])) {
    const reachable = [current, ...neighbors(world, current)]
    for (const cell of reachable) if (safeLanding(world, human, cell)) {
      landings.push({ cell, way: current, steps: 0, novelty: 0, fromHome: 0, useful: false })
    }
    const open = neighbors(world, current).find(c => clearWater(world, c))
    return { current, landings, open, stranded: true }
  }
  const departure = boat.departure ?? current, from = center(world, departure)
  // The first water cell and the bank of departure give an observable direction across the channel.
  const launch = center(world, boat.trail?.[0] ?? current)
  const acrossX = launch.x - from.x, acrossY = launch.y - from.y
  const queue = [{ cell: current, first: current, steps: 0 }], visited = new Set([current])
  const trail = new Set(boat.trail)
  let open: number | undefined, best = -Infinity
  for (let i = 0; i < queue.length; i++) {
    const here = queue[i], pos = center(world, here.cell)
    if (here.steps) {
      const projection = (pos.x - boat.x) * Math.cos(boat.heading) + (pos.y - boat.y) * Math.sin(boat.heading)
      const score = projection + 0.45 * distance(pos, from) - (trail.has(here.cell) ? SIGHT_RADIUS * 2 : 0)
      if (score > best) { best = score; open = here.first }
    }
    for (const cell of neighbors(world, here.cell)) {
      if (visited.has(cell)) continue
      visited.add(cell)
      const place = center(world, cell)
      if (distance(human, place) > SIGHT_RADIUS || !canSeeAcrossRelief(world, human, place) || activeHazard(world, cell)) continue
      if (floats(world.tiles[cell])) {
        queue.push({ cell, first: here.steps ? here.first : cell, steps: here.steps + 1 })
      } else if (safeLanding(world, human, cell)) {
        const useful = view.nearby.some(e => (e.kind === 'fresh_water' || e.kind === 'berry_safe' || e.kind === 'human') && distance(e, place) <= 4)
        const beyond = (place.x - from.x) * acrossX + (place.y - from.y) * acrossY
        landings.push({
          cell, way: here.first, steps: here.steps, fromHome: distance(from, place),
          novelty: beyond >= 2 ? 2 : 1, useful
        })
      }
    }
  }
  const back = boat.trail?.indexOf(current) ?? -1
  const previous = back > 0 ? boat.trail?.[back - 1] : undefined
  const retreat = previous !== undefined && clearWater(world, previous) ? previous : undefined
  return { current, landings, open, retreat, legAllowed: boat.leg !== undefined && clearWater(world, boat.leg) }
}

function accessibleEmbarkations(world: World, human: Human, view: AgentPerception): Embarkation[] {
  const result: Embarkation[] = []
  for (const boat of world.canoes ?? []) {
    if (boat.pilotId || !canoeReady(boat) || distance(boat, human) > SIGHT_RADIUS || !canSeeAcrossRelief(world, human, boat)) continue
    const cell = cellAt(world, boat)
    const banks = floats(world.tiles[cell]) ? neighbors(world, cell) : [cell]
    let best: Embarkation | undefined
    for (const shore of banks) {
      if (!accessibleBank(world, human, shore) || launchCell(world, boat, shore) === undefined) continue
      const bank = center(world, shore)
      const route = routeTo(view, bank, 0.2)
      if (!route?.complete) continue
      const dangerSeconds = route.dangerSeconds ?? 0
      if (!best || route.seconds + dangerSeconds < best.seconds + best.dangerSeconds) {
        best = { boat: structuredClone(boat), bank, seconds: route.seconds, dangerSeconds }
      }
    }
    if (best) result.push(best)
  }
  return result.sort((a, b) => a.seconds + a.dangerSeconds - b.seconds - b.dangerSeconds ||
    Number(b.boat.builderId === human.id) - Number(a.boat.builderId === human.id) || a.boat.id.localeCompare(b.boat.id))
}

/** Only one leg can start per decision. Landing itself also takes a decision. */
function secondsToLand(steps: number, energy: number): number {
  const pace = paddlePace(Math.max(0, energy - steps * paddleEnergyPerCell))
  return (1 + steps * Math.ceil(1 / pace / DECISION_SECONDS)) * DECISION_SECONDS
}

function visiblePassages(world: World, human: Human, view: AgentPerception, embarkations: readonly Embarkation[]): Passage[] {
  const offshore = view.nearby.filter(s => (s.kind === 'fresh_water' || s.kind === 'berry_safe') && s.directPathBlocked)
  const passages: Passage[] = []
  for (const embarkation of embarkations) {
    if (!offshore.length) break
    const { boat, bank } = embarkation
    const departure = cellAt(world, bank)
    const water = launchCell(world, boat, departure)
    if (water === undefined) continue
    const start = center(world, water)
    const chart = chartFromBoat(world, human, view, { ...boat, ...start, heading: Math.atan2(start.y - bank.y, start.x - bank.x),
      departure, trail: [water] })
    const shoreViews = new Map<number, AgentPerception>()
    for (const target of offshore) {
      const need = target.kind === 'fresh_water' ? 'water' : 'food'
      const reach = need === 'water' ? HYDRATION.drinkRadius : RESOURCES.eatRadius
      let best: Passage | undefined
      for (const shore of chart.landings) {
        if (shore.cell === departure) continue
        const spot = center(world, shore.cell)
        if (distance(spot, target) > reach + 1 || arrivalRisk(view, spot) >= 0.3) continue
        let shoreView = shoreViews.get(shore.cell)
        if (!shoreView) {
          shoreView = { ...view, ...spot }
          shoreViews.set(shore.cell, shoreView)
        }
        const lastLeg = routeTo(shoreView, target, reach)
        if (!lastLeg?.complete) continue
        const walkSeconds = embarkation.seconds + lastLeg.seconds
        const walkingCost = walkSeconds * PHYSIOLOGY.actionEnergyPerSecond
        const energyCost = walkingCost + shore.steps * paddleEnergyPerCell
        const seconds = walkSeconds + DECISION_SECONDS + secondsToLand(shore.steps, view.energy - walkingCost)
        const dangerSeconds = embarkation.dangerSeconds + (lastLeg.dangerSeconds ?? 0)
        if (!best || seconds + dangerSeconds < best.seconds + best.dangerSeconds) {
          best = { ...embarkation, need, target: { ...point(target), id: target.id }, landing: shore.cell,
            seconds, dangerSeconds, energyCost }
        }
      }
      if (best) passages.push(best)
    }
  }
  return passages
}

export function perceiveCanoe(world: World, human: Human, view: AgentPerception): CanoePerception | undefined {
  const occupied = aboardCanoe(world, human.id)
  if (occupied) return { aboard: true, boat: structuredClone(occupied), chart: chartFromBoat(world, human, view, occupied) }
  if (!view.illuminated || view.onBurningGround) return
  const embarkations = accessibleEmbarkations(world, human, view)
  if (embarkations.length) {
    const best = embarkations[0]
    return { aboard: false, boat: best.boat, bank: best.bank, passages: visiblePassages(world, human, view, embarkations), embarkations }
  }
  const candidate = world.canoes?.find(b => b.builderId === human.id)
  if (candidate && (candidate.pilotId || canoeReady(candidate) || distance(candidate, human) > SIGHT_RADIUS ||
      !canSeeAcrossRelief(world, human, candidate) || !dryBank(world, cellAt(world, candidate)) || !routeTo(view, candidate, 0)?.complete)) return
  if (human.health < 40 || view.energy < 28 || view.hunger > 72 || (view.thirst ?? 0) > 68) return
  if (!candidate && !view.nearby.some(site => site.kind === 'salt_water' || site.kind === 'fresh_water')) return
  const site = candidate?.home ?? visibleBank(world, human, view)
  if (!site) return
  const supplies = shipSupplies(world, human, view)
  if (!candidate) {
    const accessible = (s: Ingredient) => s.held || s.action || routeTo(view, s, materialReach * 0.8)?.complete
    if (!supplies.some(s => s.kind === 'fiber' && accessible(s)) ||
        !view.woodcutting?.sites.length && !supplies.some(s => s.kind === 'branch' && accessible(s))) return
  }
  const hands = (world.objects ?? []).filter(o => o.location.kind === 'carried' && o.location.humanId === human.id && !o.location.worn && !o.location.tool && !o.implement)
  const spare = hands.length >= 2 ? hands.find(o => !o.implement && !stockOf(o) && !o.parts.some(p => p.kind === 'meat' || p.lit)) : undefined
  return { aboard: false, boat: candidate && structuredClone(candidate), bank: point(site), supplies, freeHand: spare?.id }
}

type Choice = BuildingChoice

function walk(view: AgentPerception, point: Position, reach: number, thought: string, delivering = false): Choice | undefined {
  const delivery = delivering ? deliveryTarget('canoe', point) : undefined
  const path = routeTo(view, point, reach, delivery)
  if (!path?.complete || path.distance < 0.001) return
  return { decision: { type: 'move', reason: 'approach', direction: path.direction, waypoint: path.waypoint, ...(delivery && { delivery }) }, thought, excursionSeconds: path.seconds }
}

function voyage(view: AgentPerception, boat: Canoe, chart: WaterView): Choice {
  const act = (verb: 'paddle' | 'land', cell: number, thought: string): Choice => ({ decision: { type: 'canoe', verb, boatId: boat.id, cell }, thought })
  const wait = (): Choice => ({ decision: { type: 'canoe', verb: 'wait', boatId: boat.id }, thought: 'Je garde la pirogue sur place et j’observe les rives.' })
  if (chart.stranded) {
    if (chart.landings.length) return act('land', chart.landings[0].cell, 'Ma coque touche terre. Je peux descendre ici.')
    if (chart.open !== undefined) return act('paddle', chart.open, 'Je repousse la coque vers une eau dégagée.')
    return wait()
  }
  if (boat.leg !== undefined && chart.legAllowed) return act('paddle', boat.leg, 'Je poursuis mon mouvement sur l’eau.')
  const state = bodySignals(view)
  const turns = boat.trail?.length ?? 0
  const worn = state.alarm || boat.returning || view.energy < 32 + turns * 0.45 || (view.thirst ?? 0) + turns * 1.3 > 78 || view.hunger + turns > 82 || turns >= maxPassage
  const scored = chart.landings.filter(l => worn || l.novelty === 2 || l.fromHome >= 6 && l.useful)
  const score = (l: Landing) => worn ? -l.steps + (l.useful ? 0.5 : 0) : l.novelty * 14 + (l.useful ? 4 : 0) - l.steps * 0.4
  // Only a provisioning trip commits to a destination. Sleep pressure alone must
  // not reverse a viable crossing towards the water or food that prompted it.
  const remembered = chart.landings.find(l => l.cell === boat.destinationBank &&
    injuryForecast(state, secondsToLand(l.steps, view.energy)).total < view.health)
  const shore = remembered ?? scored.sort((a, b) => score(b) - score(a))[0]
  if (shore) {
    if (worn && !remembered) {
      const motive = state.thermalLoss > 0 ? ((view.thermalLoad ?? 0) < 0 ? 'Je souffre du froid.' : 'Je souffre de la chaleur.') :
        state.sleepPressure ? 'Je manque de sommeil.' : state.alarm ? 'Je dois écourter la traversée.' : 'Je dois garder des forces.'
      if (shore.steps === 0) return act('land', shore.cell, motive + ' Je débarque ici.')
      return { decision: { type: 'canoe', verb: 'paddle', boatId: boat.id, cell: shore.way, returning: true }, thought: motive + ' Je rejoins la berge accessible la plus proche.' }
    }
    if (shore.steps === 0) return act('land', shore.cell, remembered ? 'Je débarque près de la ressource repérée.' : 'Je débarque sur la rive pour explorer à pied.')
    return act('paddle', shore.way, remembered ? 'Je traverse vers la ressource que j’ai vue sur l’autre rive.' : 'Je navigue vers la rive que je distingue.')
  }
  if (worn && chart.retreat !== undefined) return { decision: { type: 'canoe', verb: 'paddle', boatId: boat.id, cell: chart.retreat, returning: true }, thought: 'Je reviens par le passage que je viens de parcourir.' }
  if (chart.open !== undefined) return act('paddle', chart.open, worn ? 'Je cherche une rive où débarquer.' : 'Je sonde un passage ouvert pour découvrir une autre rive.')
  return wait()
}

export function resourcePassages(view: AgentPerception, need: 'food' | 'water') {
  if (view.canoe?.aboard || !view.canoe?.passages?.length || view.energy < 5) return []
  const state = bodySignals(view)
  const result: { target: Passage['target']; seconds: number; dangerSeconds: number; decision: AgentDecision; reason: string }[] = []
  for (const passage of view.canoe.passages) {
    if (passage.need !== need || passage.energyCost > view.energy) continue
    // At critical thirst, a full gauge still gives a finite amount of time while health lasts.
    if (injuryForecast(state, passage.seconds).total >= view.health) continue
    const bankWalk = distance(view, passage.bank) > 0.4
      ? walk(view, passage.bank, 0.2, 'Je rejoins la pirogue pour gagner la ressource visible sur l’autre rive.') : undefined
    if (distance(view, passage.bank) > 0.4 && !bankWalk) continue
    result.push({ target: passage.target, seconds: passage.seconds, dangerSeconds: passage.dangerSeconds,
      decision: bankWalk?.decision ?? { type: 'canoe', verb: 'embark', boatId: passage.boat.id, destinationBank: passage.landing },
      reason: bankWalk?.thought ?? (need === 'water' ? 'Je traverse pour rejoindre une source visible sur l’autre rive.' :
        'Je traverse pour gagner les baies visibles sur l’autre rive.') })
  }
  return result
}

export function chooseCanoe(view: AgentPerception): Choice | undefined {
  const seen = view.canoe
  if (!seen) return
  let boat = seen.boat
  if (seen.aboard && boat && seen.chart) return voyage(view, boat, seen.chart)
  if (bodySignals(view).alarm) return
  const available = seen.embarkations?.find(option => option.boat.lastLandingAt === undefined ||
    view.time - option.boat.lastLandingAt >= SECONDS_PER_DAY / 3)
  if (seen.embarkations?.length && !available) return
  const bank = available?.bank ?? seen.bank
  boat = available?.boat ?? boat
  if (!bank || !view.illuminated || view.energy < 28 || view.health < 40) return
  const approach = distance(view, bank) <= workRange ? routeTo(view, bank, 0) : undefined
  const beside = !!approach?.complete && approach.distance <= workRange
  if (boat && canoeReady(boat)) {
    if (boat.lastLandingAt !== undefined && view.time - boat.lastLandingAt < SECONDS_PER_DAY / 3) return
    if (view.energy < 50 || (view.thirst ?? 0) > 42 || view.hunger > 48) return
    if (distance(view, bank) > 0.4) return walk(view, bank, 0.2, 'Je rejoins la pirogue disponible avant de reconnaître une autre rive.')
    return { decision: { type: 'canoe', verb: 'embark', boatId: boat.id }, thought: 'Mes réserves me permettent d’explorer. Je mets la pirogue à l’eau.', excursionSeconds: 12 }
  }
  const needed = (k: Stock) => k === 'branch' ? (boat?.wood ?? 0) < CANOE_WOOD - 1e-8 : (boat?.fiber ?? 0) < CANOE_FIBER - 1e-8
  if (!needed('branch') && !needed('fiber') && boat) {
    if (!beside) return walk(view, bank, workRange * 0.8, 'Je retrouve ma coque sur la berge.')
    return { decision: { type: 'canoe', verb: 'shape', boatId: boat.id }, thought: 'Je façonne et consolide la coque sur la rive.' }
  }
  const stock = (seen.supplies ?? []).filter(s => needed(s.kind))
  const freeWood = view.illuminationProject?.buildingStock?.frameKg ?? 0
  const cutting = chooseWoodSupply(view, 'pirogue', CANOE_WOOD - (boat?.wood ?? 0), freeWood)
  if (!boat && !cutting && !seen.supplies?.some(s => s.kind === 'branch')) return
  const held = stock.find(s => s.held)
  if (held) {
    if (!beside) return walk(view, bank, workRange * 0.8, 'Je transporte les matériaux jusqu’au chantier de la pirogue.', true)
    return { decision: { type: 'canoe', verb: 'supply', objectId: held.id, bank }, thought: 'J’incorpore cette matière à la pirogue sur la berge.' }
  }
  if (cutting?.preparingCutter || cutting && freeWood <= 1e-8) return cutting
  const immediate = stock.find(s => s.action)
  if (immediate?.action) return { decision: { type: 'manipulate', action: immediate.action }, thought: 'Je prélève les matériaux dont la coque a encore besoin.' }
  if (beside && seen.freeHand) return { decision: { type: 'manipulate', action: { gesture: 'drop', targetId: seen.freeHand } }, thought: 'Je pose cet objet au chantier pour libérer une main.' }
  for (const source of stock.sort((a, b) => distance(a, view) - distance(b, view))) {
    const path = walk(view, source, materialReach * 0.8, 'Je rejoins un matériau visible pour construire ma pirogue.')
    if (path) return path
  }
  return cutting
}

function clearPilot(boat: Canoe): void {
  delete boat.pilotId
  delete boat.departure
  delete boat.trail
  delete boat.leg
  delete boat.returning
  delete boat.destinationBank
}
export function releaseCanoe(world: World, humanId: string): void {
  const boat = aboardCanoe(world, humanId)
  if (boat) clearPilot(boat)
}

function launchCell(world: World, boat: Canoe, shore: number): number | undefined {
  const at = cellAt(world, boat)
  const waters = (floats(world.tiles[at]) ? [at] : neighbors(world, at)).filter(c => clearWater(world, c) && neighbors(world, shore).includes(c))
  return waters.sort((a, b) => neighbors(world, b).filter(c => floats(world.tiles[c])).length - neighbors(world, a).filter(c => floats(world.tiles[c])).length)[0]
}
function launch(world: World, human: Human, boat: Canoe): WorkResult {
  if (boat.pilotId || aboardCanoe(world, human.id)) return refused('occupied')
  if (!canoeReady(boat)) return refused('unavailable')
  if (distance(boat, human) > 1.8) return refused('outOfReach')
  const shore = cellAt(world, human)
  const obstacle = landingRefusal(world, human, shore)
  if (obstacle) return refused(obstacle)
  // Prefer water extending outwards from the bank, giving an uninformed expedition a consistent first bearing.
  const water = launchCell(world, boat, shore)
  if (water === undefined) return refused('blocked')
  const p = center(world, water), anchor = center(world, shore)
  boat.departure = shore
  boat.trail = [water]
  boat.heading = Math.atan2(p.y - anchor.y, p.x - anchor.x)
  boat.x = human.x = p.x
  boat.y = human.y = p.y
  boat.pilotId = human.id
  settleCaveOccupant(world, human)
  logHuman(human, 'Met sa pirogue à l’eau et embarque.', world)
  return { state: 'performed', effect: 'embarked' }
}

export function resolveCanoe(world: World, human: Human, action: CanoeAction): WorkResult {
  if (human.health <= 0 || !world.humans.includes(human)) return refused('unavailable')
  if (human.illuminatedAtAge === undefined) return refused('incompatible')
  if (action.verb === 'supply') {
    if (aboardCanoe(world, human.id)) return refused('occupied')
    if (human.energy < 1) return refused('exhausted')
    const access = worksiteRefusal(world, human, action.bank)
    if (access) return refused(access)
    const shore = cellAt(world, action.bank)
    const obstacle = landingRefusal(world, human, shore)
    if (obstacle) return refused(obstacle)
    if (!dryBank(world, shore)) return refused('blocked')
    const objects = world.objects ?? []
    const index = objects.findIndex(o => o.id === action.objectId)
    const object = objects[index]
    if (!object) return refused('unavailable')
    if (object.location.kind !== 'carried' || object.location.humanId !== human.id || object.location.worn) return refused('notHeld')
    const kind = stockOf(object)
    if (!kind) return refused('incompatible')
    let boat = world.canoes?.find(b => b.builderId === human.id)
    if (boat && canoeReady(boat)) return refused('complete')
    if (boat && cellAt(world, boat) !== shore) return refused('unavailable')
    const field = kind === 'branch' ? 'wood' : 'fiber'
    const limit = kind === 'branch' ? CANOE_WOOD : CANOE_FIBER
    const remaining = limit - (boat?.[field] ?? 0)
    const massKg = Math.min(object.parts[0].mass, remaining)
    if (remaining <= 1e-8) return refused('complete')
    if (!Number.isFinite(massKg) || massKg <= 1e-8) return refused('incompatible')
    if (!boat) {
      const site = center(world, shore)
      boat = { ...site, id: 'canoe-' + human.id, builderId: human.id, home: site, heading: 0, wood: 0, fiber: 0, formed: 0 }
      const boats = world.canoes ??= []
      boats.push(boat)
      logHuman(human, 'Commence un chantier de pirogue sur la berge.', world)
    }
    boat[field] = Math.min(limit, boat[field] + massKg)
    object.parts[0].mass -= massKg
    if (object.parts[0].mass <= 0) objects.splice(index, 1)
    human.energy -= 1
    human.activity = 'acting'
    return { state: 'performed', effect: kind === 'branch' ? 'hullWood' : 'hullFiber', massKg, energySpent: 1 }
  }
  const boat = world.canoes?.find(b => b.id === action.boatId)
  if (!boat) return refused('unavailable')
  if (action.verb === 'shape') {
    if (aboardCanoe(world, human.id) || boat.pilotId) return refused('occupied')
    if (boat.builderId !== human.id) return refused('incompatible')
    const access = worksiteRefusal(world, human, boat)
    if (access) return refused(access)
    if (human.energy < 1.5) return refused('exhausted')
    if (canoeReady(boat)) return refused('complete')
    if (boat.wood + 1e-8 < CANOE_WOOD || boat.fiber + 1e-8 < CANOE_FIBER) return refused('unavailable')
    if (!dryBank(world, cellAt(world, boat))) return refused('unsafe')
    boat.formed = Math.min(1, boat.formed + (useImplement(world, human, 'mallet') ? 0.5 : 0.25))
    human.energy -= 1.5
    human.activity = 'acting'
    if (canoeReady(boat)) logHuman(human, 'Achève sa pirogue de bois et de fibres sur la berge.', world)
    return { state: 'performed', effect: canoeReady(boat) ? 'hullReady' : 'hullShaped', progress: boat.formed, energySpent: 1.5 }
  }
  if (action.verb === 'embark') {
    const result = launch(world, human, boat)
    if (result.state === 'performed') {
      human.activity = 'acting'
      if (action.destinationBank !== undefined && accessibleBank(world, human, action.destinationBank) &&
        distance(human, center(world, action.destinationBank)) <= SIGHT_RADIUS + 1) boat.destinationBank = action.destinationBank
    }
    return result
  }
  if (boat.pilotId !== human.id) return refused(boat.pilotId ? 'occupied' : 'unavailable')
  if (!canoeReady(boat)) return refused('unavailable')
  const here = cellAt(world, boat)
  if (action.verb === 'wait') {
    if (boat.leg !== undefined) finishLeg(boat, here)
    human.activity = 'idle'
    return { state: 'performed', effect: 'waiting' }
  }
  if (action.verb === 'land') {
    if (here !== action.cell && !neighbors(world, here).includes(action.cell)) return refused('outOfReach')
    const obstacle = landingRefusal(world, human, action.cell)
    if (obstacle) return refused(obstacle)
    const at = center(world, action.cell)
    if (distance(boat, at) > 1.51) return refused('outOfReach')
    Object.assign(human, at)
    settleCaveOccupant(world, human)
    clearPilot(boat)
    boat.lastLandingAt = world.elapsedSeconds
    human.activity = 'acting'
    logHuman(human, 'Amarre la pirogue et débarque sur la terre ferme.', world)
    return { state: 'performed', effect: 'landed' }
  }
  if (action.verb === 'paddle') {
    if ((action.cell !== here || boat.leg !== here) && !neighbors(world, here).includes(action.cell)) return refused('outOfReach')
    if (!clearWater(world, action.cell)) return refused('unsafe')
    if (distance(boat, center(world, action.cell)) === 0) return refused('complete')
    if (action.returning) boat.returning = true
    boat.leg = action.cell
    human.activity = 'acting'
    return { state: 'pending', effect: 'paddling' }
  }
  return refused('incompatible')
}

function paddlePace(energy: number): number {
  return 1.8 * (0.5 + 0.5 * Math.min(1, energy / 35))
}

function finishLeg(boat: Canoe, cell: number): void {
  const trail = boat.trail ??= []
  const prior = trail.indexOf(cell)
  if (prior >= 0) trail.length = prior + 1
  else {
    trail.push(cell)
    if (trail.length > maxPassage + 20) trail.shift()
  }
  delete boat.leg
}

function recordPaddling(human: Human, boatId: string, effect: 'paddling' | 'paddled' | 'paddleInterrupted', moved = 0, spent = 0): void {
  const previous = human.lastAction
  if (previous?.kind !== 'work' || previous.action !== 'canoe' || previous.state === 'refused' || previous.effect !== 'paddling' ||
      previous.targetId !== undefined && previous.targetId !== boatId ||
      effect === 'paddling' && moved <= 0) return
  const distance = (previous.distance ?? 0) + moved
  const energySpent = (previous.energySpent ?? 0) + spent
  const result: WorkResult = distance > 0 ? { state: 'performed', effect, distance, energySpent } :
    refused(effect === 'paddleInterrupted' ? 'blocked' : 'complete')
  human.lastAction = { kind: 'work', action: 'canoe', at: previous.at, targetId: previous.targetId, ...result }
  refreshWorkFeedback(human, previous)
}

export function updateCanoes(world: World, dt: number): void {
  if (!(dt > 0) || !Number.isFinite(dt)) return
  for (const boat of world.canoes ?? []) {
    if (!boat.pilotId) continue
    const human = world.humans.find(h => h.id === boat.pilotId && h.health > 0)
    if (!human) { clearPilot(boat); continue }
    if (boat.leg === undefined) continue
    if (!clearWater(world, boat.leg)) {
      // The hull may already have crossed the tile boundary when a wave arrives.
      finishLeg(boat, cellAt(world, boat))
      human.activity = 'idle'
      human.nextDecisionAt = 0
      recordPaddling(human, boat.id, 'paddleInterrupted')
      continue
    }
    const to = center(world, boat.leg)
    const span = distance(boat, to)
    const pace = paddlePace(human.energy)
    const step = Math.min(dt * pace, span)
    const { x, y } = boat
    const energyBefore = human.energy
    if (span > 0) {
      // Only a checked four-neighbour water segment is ever advanced; there is no shortcut across headlands.
      boat.heading = Math.atan2(to.y - boat.y, to.x - boat.x)
      boat.x += (to.x - boat.x) * step / span
      boat.y += (to.y - boat.y) * step / span
      human.x = boat.x; human.y = boat.y
    }
    const moved = Math.hypot(boat.x - x, boat.y - y)
    human.energy = Math.max(0, human.energy - paddleEnergyPerCell * moved)
    const finished = span - step < 1e-8
    if (finished) finishLeg(boat, boat.leg)
    recordPaddling(human, boat.id, finished ? 'paddled' : 'paddling', moved, energyBefore - human.energy)
  }
}

export function validCanoes(value: unknown, world: Pick<World, 'width' | 'height' | 'tiles' | 'humans'> & Partial<Pick<World, 'elapsedSeconds'>>): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value) || value.length > world.tiles.length) return false
  const ids = new Set<string>(), pilots = new Set<string>()
  const validPoint = (p: unknown): p is Position => !!p && typeof p === 'object' && 'x' in p && typeof p.x === 'number' && 'y' in p && typeof p.y === 'number' && cellAt(world, { x: p.x, y: p.y }) >= 0
  const bounded = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
  const validCell = (v: unknown): v is number => bounded(v, 0, world.tiles.length - 1) && Number.isInteger(v)
  return Array.from(value).every((raw: unknown) => {
    if (!validPoint(raw)) return false
    const b = raw as Partial<Canoe>
    if (!validPoint(b.home) || typeof b.id !== 'string' || typeof b.builderId !== 'string' || !b.builderId || b.id !== 'canoe-' + b.builderId ||
      ids.has(b.id) || !bounded(b.wood, 0, CANOE_WOOD) || !bounded(b.fiber, 0, CANOE_FIBER) || !bounded(b.formed, 0, 1) ||
      !Number.isFinite(b.heading) || b.lastLandingAt !== undefined && !bounded(b.lastLandingAt, 0, world.elapsedSeconds ?? Number.MAX_VALUE)) return false
    ids.add(b.id)
    if ((b.formed ?? 0) > 0 && ((b.wood ?? 0) + 1e-8 < CANOE_WOOD || (b.fiber ?? 0) + 1e-8 < CANOE_FIBER)) return false
    if (!b.pilotId) return b.pilotId === undefined && b.destinationBank === undefined && b.returning === undefined && b.trail === undefined && b.departure === undefined && b.leg === undefined
    const human = world.humans.find(h => h.id === b.pilotId && h.health > 0 && h.illuminatedAtAge !== undefined)
    if (b.returning !== undefined && b.returning !== true || b.destinationBank !== undefined && !validCell(b.destinationBank)) return false
    if (!human || distance(human, raw) > 1e-6 || pilots.has(b.pilotId) || b.formed !== 1 || !validCell(b.departure) ||
      !Array.isArray(b.trail) || !b.trail.length || b.trail.length > maxPassage + 20 || !Array.from(b.trail).every(validCell)) return false
    const current = cellAt(world, raw)
    if (new Set(b.trail).size !== b.trail.length || b.trail.some((cell, i, visited) => i > 0 && !neighbors(world, visited[i - 1]).includes(cell))) return false
    const last = b.trail[b.trail.length - 1]
    if (last !== current && (b.leg !== current || !neighbors(world, last).includes(current))) return false
    pilots.add(b.pilotId)
    return b.leg === undefined || validCell(b.leg) && (b.leg === cellAt(world, raw) || neighbors(world, cellAt(world, raw)).includes(b.leg))
  })
}
