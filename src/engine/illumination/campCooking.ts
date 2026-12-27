import type { Human, Position, World } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { bodySignals, walkingDuration, workWindow, type BodySignals } from '../brain/bodySignals'
import { DECISION_SECONDS } from '../constants'
import { canHarvestMeat, cookingExposure, foodStage, meatCutEnergy, meatServingKg } from '../cooking'
import { caveAt } from '../caves'
import { cellAt } from '../disasterTerrain'
import { nearbyTreeBranches } from '../forest'
import { HEARTH_BURN_KG_PER_SECOND, hearthIngredient } from '../hearth'
import { humanMetabolicRates } from '../humanMetabolism'
import { HUT_RADIUS } from '../hutStructure'
import { isExposedGround } from '../hydrology'
import { functionalImplement } from '../implementUse'
import { logHuman } from '../islandJournal'
import { availableCarryMass, materialMass, materialProperties, materialReach, type MaterialVicinity } from '../materials'
import { settledAnimalCount } from '../remains'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { traversableFraction } from '../terrainMovement'
import { refused, type WorkResult } from '../workResult'
import { routeTo } from './routes'
import { deliveryTarget, type DeliveryTarget } from '../brain/deliveries'
import { safetyReserve, sameProvision, travelTimeToProvision } from './knownProvisions'
import type { SurvivalChoice } from './survival'

export interface SparkSite extends Position { id: string }
export interface CampPlan { cell: number; fetchId?: string }
export type CampAction = { type: 'setHearthPiece'; targetId: string; cell: number }
type SupplyKind = 'stone' | 'wood' | 'tree' | 'body' | 'raw' | 'cooked'
interface Supply extends Position { kind: SupplyKind; id: string; held: boolean; atHand: boolean; mass: number; cell: number }
interface Site extends Position { cell: number; adjacent: boolean; margin: Position[]; fire?: { fuel: number; hearth: boolean } }
export interface CampCookingView {
  /** Only individual sightings and the few sites the observer still remembers. */
  flints: SparkSite[]
  rememberedCamp?: Position
  supplies: Supply[]
  sites: Site[]
  freeKg: number
  cutEnergy: number
  disposable?: string
}
interface Choice { decision: AgentDecision; thought: string; camp: CampPlan }

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const offsets = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const
const center = (w: number, cell: number) => ({ x: cell % w + 0.5, y: Math.floor(cell / w) + 0.5 })
const inReach = (world: World, person: Human, point: Position) => distance(person, point) <= materialReach &&
  traversableFraction(world, person, point) === 1

export function validCampPlan(value: unknown, width: number, height: number): value is CampPlan {
  return !!value && typeof value === 'object' && 'cell' in value && typeof value.cell === 'number' &&
    Number.isSafeInteger(value.cell) && value.cell >= 0 && value.cell < width * height &&
    (!('fetchId' in value) || (typeof value.fetchId === 'string' && value.fetchId.length > 0 && value.fetchId.length <= 160))
}

/** A placement moves an existing loose part from the hand to a reachable cell. Only the hearth system lights it. */
export function resolveHearthWork(world: World, person: Human, action: CampAction): WorkResult {
  if (person.health <= 0 || !world.humans.includes(person) || !validCampPlan(action, world.width, world.height)) return refused('unavailable')
  const site = center(world.width, action.cell)
  if (distance(person, site) > materialReach) return refused('outOfReach')
  if (!isExposedGround(world, action.cell) || caveAt(world, site.x, site.y) ||
      world.huts?.some(hut => distance(hut, site) <= HUT_RADIUS)) return refused('unsafe')
  if (traversableFraction(world, person, site) !== 1) return refused('blocked')
  if (world.humans.some(h => h.health > 0 && cellAt(world, h) === action.cell) ||
      world.animals.some(a => (a.health ?? 100) > 0 && cellAt(world, a) === action.cell)) return refused('occupied')
  const piece = world.objects?.find(o => o.id === action.targetId)
  if (!piece) return refused('unavailable')
  if (piece.location.kind !== 'carried' || piece.location.humanId !== person.id) return refused('notHeld')
  const ingredient = hearthIngredient(piece)
  if (!ingredient) return refused('incompatible')
  piece.location = { kind: 'ground', ...site }
  person.activity = 'acting'
  logHuman(person, ingredient === 'wood' ? 'A déposé du bois sec au foyer depuis son bord.' : 'A placé une pierre à feu sur le sol du camp.', world)
  return { state: 'performed', effect: ingredient === 'wood' ? 'hearthWood' : 'hearthStone', massKg: materialMass(piece) }
}

export function placeHearthPiece(world: World, person: Human, action: CampAction): boolean {
  return resolveHearthWork(world, person, action).state === 'performed'
}

export function perceiveCampCooking(world: World, person: Human, view: AgentPerception, vicinity: MaterialVicinity): CampCookingView | undefined {
  if (!view.illuminated || view.onBurningGround) return
  const previous = view.illuminationMind?.camp
  const cooking = !!previous?.fetchId || view.hunger >= 15 || (view.thermalLoad ?? 0) <= -25
  const visible = (p: Position) => distance(person, p) <= SIGHT_RADIUS && canSeeAcrossRelief(world, person, p)
  const supplies: Supply[] = []
  for (const o of world.objects ?? []) {
    if (!cooking && !o.parts[0]?.fireStone && o.parts[0]?.kind !== 'meat') continue
    const loc = o.location, held = loc.kind === 'carried'
    if (o.implement || loc.tool || (held && (loc.humanId !== person.id || loc.worn))) continue
    const kind = foodStage(o) ?? hearthIngredient(o)
    if (!kind || (!held && !visible(loc))) continue
    const pos = held ? person : loc
    const cell = cellAt(world, pos)
    if (!held && !isExposedGround(world, cell)) continue
    supplies.push({ id: o.id, kind, held, cell, x: pos.x, y: pos.y, atHand: held || inReach(world, person, pos), mass: o.parts[0].mass })
  }
  const rememberedCamp = previous && center(world.width, previous.cell)
  const flints: SparkSite[] = supplies.filter(s => s.kind === 'stone' && !s.held)
    .sort((a, b) => distance(a, person) - distance(b, person) || a.id.localeCompare(b.id))
    .map(s => ({ id: s.id, x: s.x, y: s.y }))
  for (const stone of view.illuminationMind?.flints ?? []) {
    // Rechecking an empty site invalidates it. A stone carried by this person also has no ground location.
    if (!visible(stone) && !supplies.some(s => s.id === stone.id)) flints.push({ ...stone })
  }
  flints.splice(6)
  const bodies = world.remains ?? []
  for (let i = settledAnimalCount(bodies); i < bodies.length; i++) {
    const body = bodies[i]
    if (!canHarvestMeat(body) || !visible(body) || !isExposedGround(world, cellAt(world, body))) continue
    supplies.push({ kind: 'body', id: body.sourceId, x: body.x, y: body.y, held: false, atHand: inReach(world, person, body), mass: meatServingKg, cell: cellAt(world, body) })
  }
  const freeKg = availableCarryMass(world, person, vicinity.held, vicinity.equipped)
  const cutEnergy = meatCutEnergy(vicinity.equipped.some(o => o.implement?.kind === 'scraper' && functionalImplement(o)))
  const sightingsOnly: CampCookingView = { flints, rememberedCamp, supplies, sites: [], freeKg, cutEnergy }
  // Satiated travellers can see food without choosing a hearth or inspecting firewood.
  if (!cooking || (!previous?.fetchId && (view.thermalLoad ?? 0) > -25 &&
      !supplies.some(s => s.kind === 'body' || s.kind === 'raw' || s.kind === 'cooked'))) return sightingsOnly
  const { width, height } = world
  const sites: Site[] = []
  const occupied = (cell: number) => world.humans.some(h => h.health > 0 && cellAt(world, h) === cell) ||
    world.animals.some(a => (a.health ?? 100) > 0 && cellAt(world, a) === cell)
  const safe = (p: Position) => p.x >= 0 && p.y >= 0 && p.x < width && p.y < height && isExposedGround(world, cellAt(world, p))
  function offer(cell: number) {
    if (sites.some(site => site.cell === cell)) return
    const pos = center(width, cell)
    if (!safe(pos) || !visible(pos)) return
    const fire = world.fires?.find(f => f.cell === cell && f.fuel > 0 && f.intensity > 0)
    if (!fire && (caveAt(world, pos.x, pos.y) || occupied(cell) || world.huts?.some(hut => distance(hut, pos) <= HUT_RADIUS))) return
    const margin = offsets.map(([x, y]) => ({ x: pos.x + x, y: pos.y + y })).filter(p => safe(p) && visible(p) &&
      !world.fires?.some(f => f.cell === cellAt(world, p) && f.fuel > 0))
    if (!margin.length) return
    sites.push({ ...pos, cell, margin, adjacent: cellAt(world, person) !== cell && inReach(world, person, pos),
      ...(fire && { fire: { fuel: fire.fuel, hearth: fire.hearth === true } }) })
  }
  for (const f of world.fires ?? []) offer(f.cell)
  if (view.illuminationMind?.camp) offer(view.illuminationMind.camp.cell)
  // Reuse a dry place with real supplies already gathered before proposing a new empty patch.
  for (const supply of supplies) if (supply.kind === 'stone' && !supply.held) offer(supply.cell)
  for (const [dx, dy] of offsets) {
    const p = { x: Math.floor(person.x) + 0.5 + dx, y: Math.floor(person.y) + 0.5 + dy }
    if (safe(p)) offer(cellAt(world, p))
  }
  if (!sites.length && !previous?.fetchId) return sightingsOnly
  for (const tree of nearbyTreeBranches(world, person.x, person.y, SIGHT_RADIUS)) {
    if (tree.availableKg < materialProperties.branch.mass || !visible(tree)) continue
    supplies.push({ kind: 'tree', id: tree.id, x: tree.x, y: tree.y, cell: cellAt(world, tree), held: false,
      atHand: inReach(world, person, tree), mass: materialProperties.branch.mass })
  }
  supplies.sort((a, b) => distance(person, a) - distance(person, b) || a.id.localeCompare(b.id))
  const disposable = vicinity.held.find(o => !o.implement && !hearthIngredient(o) && !foodStage(o) && o.parts.length === 1)
  return { ...sightingsOnly, sites, disposable: disposable?.id }
}

function canReachWarmth(view: AgentPerception, heating: BodySignals, seen: CampCookingView, site: Site,
  stoneCount: number, hasWood: boolean, wood?: Supply): boolean {
  // A cold observer cannot count on an unseen ingredient or on the fire
  // appearing after the very first placement. Count each pickup and return.
  const stones = seen.supplies.filter(s => s.kind === 'stone' && (s.held || s.cell !== site.cell))
  const missing = Math.max(0, 2 - stoneCount)
  if (!site.fire && (stones.length < missing || (!hasWood && !wood))) return false
  const parts = site.fire ? [] : stones.slice(0, missing)
  if (!site.fire && !hasWood && wood) parts.push(wood)
  const speed = Math.max(0.1, view.travelSpeed ?? 1)
  let walking = 0, gestures = 0
  let start: Position = view
  for (const part of parts) {
    if (!part.held) {
      if (part.mass > seen.freeKg && !seen.disposable && !parts.some(p => p.held)) return false
      const path = routeTo(view, part, materialReach - 0.18)
      if (!part.atHand && (!path?.complete || path.dangerSeconds)) return false
      walking += start === view ? (part.atHand ? 0 : path?.seconds ?? Infinity) : distance(start, part) / speed
      gestures++
    }
    walking += Math.max(0, distance(part.held ? start : part, site) - materialReach) / speed
    gestures++
    start = site
  }
  if (!parts.length && !site.adjacent) walking += distance(view, site) / speed
  const back = distance(view, site) / speed
  const budget = workWindow(heating, travelTimeToProvision(view, 'food') ?? safetyReserve,
    travelTimeToProvision(view, 'water') ?? safetyReserve)
  return walkingDuration(heating, walking + back) + (gestures + 1) * DECISION_SECONDS <= budget
}

/** All logistics have physical actions. Releasing the plan for an emergency leaves the pieces where they are. */
export function chooseCampCooking(view: AgentPerception, survival?: SurvivalChoice, heating?: BodySignals): Choice | undefined {
  const seen = view.campCooking
  if (!view.illuminated || !seen || (view.senses?.air?.pressure ?? 0) >= 0.16 || (view.smokeLoad ?? 0) >= 0.16 ||
      (!heating && (view.energy < 25 || view.health < 40)) ||
      (survival?.intent.need === 'water' && !(heating && survival.intent.searching)) ||
      survival?.decision.type === 'interact' || survival?.decision.type === 'eatStored' || (heating && survival?.decision.type === 'eatMeat')) return
  // An old ingredient errand can survive a reload. Abandon it when delay would worsen an urgent deprivation.
  if (survival?.urgent && !(heating && survival.intent.searching)) return
  // A change of viewing angle can make an ingredient appear and disappear on
  // alternate steps. Don't reverse an ongoing, still viable provisioning trip.
  const trip = view.illuminationMind?.survival, leg = view.lastAction
  const destination = survival?.intent.destination
  if (survival?.decision.type === 'move' && destination && !survival.intent.searching &&
      trip?.need === survival.intent.need && trip.destination && !view.illuminationMind?.suspended &&
      !trip.searching && sameProvision(trip.destination, destination) &&
      leg?.kind === 'move' && leg.distance > 0 && leg.state !== 'blocked' && leg.state !== 'refused') return
  const supplies = seen.supplies
  const staged = (site: Site, kind: SupplyKind) => supplies.filter(s => !s.held && s.cell === site.cell && s.kind === kind).length
  const previous = view.illuminationMind?.camp
  const remembered = previous?.cell
  const costs = humanMetabolicRates('acting', Math.max(0, (view.thermalLoad ?? 0) / 100), Math.max(0, -(view.thermalLoad ?? 0) / 100))
  const safeSeconds = Math.min((100 - (view.thirst ?? 0)) / costs.thirstRate, (100 - view.hunger) / costs.hungerRate)
  function recallFlint(plan: CampPlan, point: Position, thought: string, delivering = false) {
    const delivery = delivering ? deliveryTarget('hearth', point) : undefined
    const trip = routeTo(view, point, materialReach - 0.18, delivery)
    if (!trip || !trip.distance || trip.seconds + cookingExposure + 2 >= safeSeconds) return
    return { camp: plan, thought, decision: { type: 'move', reason: 'recall', direction: trip.direction, waypoint: trip.waypoint, ...(delivery && { delivery }) } } as const
  }
  if (!heating && previous?.fetchId && seen.rememberedCamp) {
    const supply = supplies.find(s => s.id === previous.fetchId && s.kind === 'stone')
    if (!supply?.held) {
      const spot = seen.flints.find(s => s.id === previous.fetchId)
      if (supply?.atHand && seen.freeKg >= supply.mass) return { camp: previous, decision: { type: 'manipulate', action: { gesture: 'take', targetId: supply.id } }, thought: 'Je retrouve la pierre à feu et la ramasse.' }
      if (spot) return recallFlint(previous, spot, 'Je rejoins l’endroit où j’ai aperçu une pierre à feu.')
    } else {
      const hearth = seen.sites.find(s => s.cell === previous.cell)
      if (hearth?.adjacent) return { camp: { cell: previous.cell }, decision: { type: 'setHearthPiece', targetId: supply.id, cell: previous.cell }, thought: 'Je rapporte la pierre à feu au camp.' }
      if (hearth || distance(view, seen.rememberedCamp) > SIGHT_RADIUS) return recallFlint(previous, seen.rememberedCamp, 'Je retourne au camp avec la pierre à feu.', true)
    }
  }
  function score(s: Site) {
    return (s.fire ? 100 : 0) + (s.cell === remembered ? 12 : 0) + 3 * Math.min(2, staged(s, 'stone')) - distance(view, s) * 0.2
  }
  const candidate = [...seen.sites].sort((a, b) => score(b) - score(a)).find(s => s.adjacent || s.margin.some(p => {
    const path = routeTo(view, p, 0.15)
    if (!path?.complete) return false
    if (!s.fire?.hearth) return true
    const travel = walkingDuration(heating ?? bodySignals(view), path.seconds)
    return travel + DECISION_SECONDS <= s.fire.fuel / HEARTH_BURN_KG_PER_SECOND
  }))
  if (!candidate) return
  const site: Site = candidate
  const camp = { cell: site.cell }
  const act = (decision: AgentDecision, thought: string): Choice => ({ decision, thought, camp })
  const walk = (target: Position, reach: number, thought: string, delivery?: DeliveryTarget): Choice | undefined => {
    const route = routeTo(view, target, reach, delivery)
    if (route?.complete && route.distance > 0.001) return act({ type: 'move', reason: 'approach', direction: route.direction, waypoint: route.waypoint, ...(delivery && { delivery }) }, thought)
  }
  function approachSite(thought: string, delivery?: DeliveryTarget) {
    for (const p of [...site.margin].sort((a,b) => distance(view,a) - distance(view,b))) {
      const step = walk(p, 0.12, thought, delivery)
      if (step) return step
    }
  }
  const pickup = (s: Supply, thought: string): Choice | undefined => {
    if (s.mass > seen.freeKg) return seen.disposable ? act({ type: 'manipulate', action: { gesture: 'drop', targetId: seen.disposable } }, 'Je libère une main pour le foyer.') : undefined
    if (!s.atHand) return walk(s, materialReach - 0.18, thought)
    if (s.kind === 'body') return act({ type: 'cutMeat', targetId: s.id }, thought)
    return act({ type: 'manipulate', action: s.kind === 'tree' ? { gesture: 'detach', targetId: s.id, material: 'branch' } :
      { gesture: 'take', targetId: s.id } }, thought)
  }
  const cooked = supplies.find(s => s.kind === 'cooked' && (s.atHand || routeTo(view, s, materialReach - 0.2)?.complete))
  if (!heating && cooked && view.hunger >= 20) return cooked.atHand ? act({ type: 'eatMeat', targetId: cooked.id }, 'Je mange la portion que je vois cuite.') :
    walk(cooked, materialReach - 0.18, 'Je rejoins la viande cuite pour la manger.')
  const raw = supplies.find(s => s.kind === 'raw' && (s.held || s.atHand || routeTo(view, s, materialReach - 0.2)?.complete))
  const body = supplies.find(s => s.kind === 'body' && (s.atHand || routeTo(view, s, materialReach - 0.2)?.complete))
  const cold = (view.thermalLoad ?? 0) <= -25
  const wantsMeal = !heating && !!(raw || body) && view.hunger >= 20
  if (!wantsMeal && !cold) return
  // Once warm enough to resume foraging, crossing the comfort threshold
  // on the first step away from the hearth is not a new emergency.
  if (!heating && survival && site.fire && !wantsMeal && !site.adjacent) return
  // Budget enough time to tend the wood and cook before risking deprivation; the raw portion remains edible in an emergency.
  const needed = site.fire ? cookingExposure + 2 + distance(view, site) / Math.max(0.1, view.travelSpeed ?? 1) : cookingExposure + 10
  if (!heating && safeSeconds < needed) return
  const stoneCount = staged(site, 'stone')
  const stone = supplies.find(s => s.kind === 'stone' && (s.held || s.cell !== site.cell) && (s.held || s.atHand || routeTo(view,s,materialReach - 0.2)?.complete))
  const wood = supplies.find(s => (s.kind === 'wood' || s.kind === 'tree') && (s.held || s.cell !== site.cell || s.kind === 'tree') &&
    (s.held || s.atHand || routeTo(view,s,materialReach - 0.2)?.complete))
  if (heating && !canReachWarmth(view, heating, seen, site, stoneCount,
      staged(site, 'wood') > 0, wood)) return
  function deliver(s: Supply, thought: string) {
    if (!s.held) return pickup(s, thought)
    return site.adjacent ? act({ type: 'setHearthPiece', targetId: s.id, cell: site.cell }, thought) :
      approachSite(thought, deliveryTarget('hearth', site))
  }
  if (!site.fire) {
    if (!wood && !staged(site, 'wood')) return
    const visibleStones = supplies.filter(s => s.kind === 'stone')
    if (visibleStones.length < 2) {
      const unseen = seen.flints.filter(hint => !visibleStones.some(s => s.id === hint.id))
      if (visibleStones.length + unseen.length < 2) return
      const hint = unseen[0]
      if (hint && safeSeconds > 2 * distance(view, hint) / Math.max(0.1, view.travelSpeed ?? 1) + cookingExposure + 5) {
        return recallFlint({ cell: site.cell, fetchId: hint.id }, hint, 'Je retourne chercher la pierre à feu que j’avais repérée.')
      }
      return
    }
    if (stoneCount < 2 && stone) return deliver(stone, 'Je rassemble deux pierres à feu sur un emplacement sec.')
    if (stoneCount >= 2 && wood && !staged(site, 'wood')) return deliver(wood, 'Je rassemble le bois sec avec les pierres à feu.')
    return
  }
  if (site.fire.hearth && site.fire.fuel < (cookingExposure + 7) * HEARTH_BURN_KG_PER_SECOND && wood && !staged(site, 'wood')) {
    return deliver(wood, 'J’apporte du bois au foyer avant que le combustible soit épuisé.')
  }
  if (wantsMeal) {
    if (!raw && body) return pickup(body, 'Je prélève une portion de viande pour la cuire.')
    if (raw?.cell === site.cell && !raw.held) return site.adjacent ? act({ type: 'idle', reason: 'mealCooking' }, 'Je surveille la cuisson depuis le bord du foyer.') :
      approachSite('Je reviens surveiller le repas près du feu.')
    if (raw && !raw.held) return pickup(raw, 'Je ramasse la viande pour la poser près du feu.')
    if (raw) return site.adjacent ? act({ type: 'placeByFire', targetId: raw.id, cell: site.cell }, 'Je dépose la viande près des flammes pour la cuire.') :
      approachSite('Je porte la viande au foyer en restant hors des flammes.')
  }
  if (cold) return site.adjacent ? act({ type: 'idle', reason: 'thermalRelief' }, 'Je me réchauffe sur le bord du foyer.') :
    approachSite('Je rejoins la chaleur du foyer.')
}
