import { deliveryTarget } from '../brain/deliveries'
import { refused, type WorkResult } from '../workResult'
import type { MaterialKind, MaterialObject } from '../../types/materials'
import type { Human, Position, World } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { climateOf } from '../climate'
import { dryHutGround, HUT_CAPACITY, HUT_COVER_KG, HUT_FRAME_KG, HUT_RADIUS, hutComplete, hutOccupants, viableHutSite } from '../hutStructure'
import { logHuman } from '../islandJournal'
import { materialReach } from '../materials'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { traversableFraction } from '../terrainMovement'
import { workingImplement, useImplement } from '../implementUse'
import { chooseSite, type ProjectPerception } from './projects'
import { observesCell, routeTo, type KnownRoute } from './routes'
import { chooseWoodSupply, type BuildingChoice } from './woodSupply'
import { rememberedMaterialRoute, rememberedPieceMass } from './rememberedMaterials'

export { HUT_CAPACITY, HUT_COVER_KG, HUT_FRAME_KG, HUT_RADIUS, canEnterHut, hasHutSpaceForNewborn, hutComplete,
  hutOccupants, refreshHuts, validHuts, type Hut } from '../hutStructure'

const range = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const workReach = 0.95
const epsilon = 1e-8
const frame = 'frameKg', cover = 'coverKg'
const requirement = { frameKg: HUT_FRAME_KG, coverKg: HUT_COVER_KG }
const budget = (kind: MaterialKind) => kind === 'branch' ? frame : kind === 'fiber' || kind === 'hide' ? cover : undefined
type StockField = 'frameKg' | 'coverKg'
type SiteView = Position & { frameKg: number; coverKg: number; occupants: number; inside: boolean; direct: boolean }
export interface HutPerception { sites: SiteView[]; wetWeather: boolean }
export type HutAction = { type: 'buildHut'; site: Position; objectId: string }
export interface HutTrip { site: Position; need: 'frame' | 'cover' }
type Choice = BuildingChoice & { delivering?: true }

export function observeHuts(world: World, human: Human): HutPerception | undefined {
  if (!world.huts?.length) return
  const sites: SiteView[] = []
  for (const hut of world.huts) {
    if (range(human, hut) > SIGHT_RADIUS || !canSeeAcrossRelief(world, human, hut) || !dryHutGround(world, hut)) continue
    const residents = hutOccupants(world, hut)
    sites.push({ x: hut.x, y: hut.y, frameKg: hut.frameKg, coverKg: hut.coverKg, inside: residents.includes(human.id),
      occupants: residents.length, direct: traversableFraction(world, human, hut) === 1 })
  }
  return sites.length ? { sites: sites.sort((a, b) => range(a, human) - range(b, human)), wetWeather: climateOf(world).weather !== 'clear' } : undefined
}

function walk(view: AgentPerception, site: Position, reach: number, thought: string, delivering = false): Choice | undefined {
  const delivery = delivering ? deliveryTarget('hut', site) : undefined
  const way = routeTo(view, site, reach, delivery)
  if (!way?.complete || way.distance <= 0.001) return
  return { thought, excursionSeconds: way.seconds,
    decision: { type: 'move', reason: 'approach', direction: way.direction, waypoint: way.waypoint, ...(delivery && { delivery }) } }
}

function gatherNearby(view: AgentPerception, pieces: ProjectPerception['pieces']): Choice | undefined {
  const local = pieces.find(piece => piece.action)
  if (local?.action) return { decision: { type: 'manipulate', action: local.action }, thought: 'Je prélève les matériaux de la cabane commune.' }
  for (const piece of pieces) {
    const trip = walk(view, piece.position, materialReach * 0.8, 'Je vais chercher les matériaux qui manquent à la cabane.')
    if (trip) return trip
  }
}

function seekRememberedMaterial(view: AgentPerception, site: Position, needs: (kind: MaterialKind) => boolean): Choice | undefined {
  const free = view.illuminationProject?.freeKg ?? 0
  const next = rememberedMaterialRoute(view, piece =>
    needs(piece.kind) && (piece.form === 'loose' || piece.form === 'attached') && rememberedPieceMass(piece) <= free)
  if (!next) return
  const { route } = next
  return {
    hutTrip: { site: { x: site.x, y: site.y }, need: budget(next.site.kind) === frame ? 'frame' : 'cover' },
    excursionSeconds: route.seconds, thought: 'Je retourne vérifier si les matériaux que j’ai vus sont encore là pour la cabane.',
    decision: { type: 'move', reason: 'recall', direction: route.direction, waypoint: route.waypoint },
  }
}

function continueHutTrip(view: AgentPerception, survey: ProjectPerception, trip: HutTrip): Choice | undefined {
  const needs = (kind: MaterialKind) => budget(kind) === (trip.need === 'frame' ? frame : cover)
  const pieces = survey.pieces.filter(piece => piece.parts.length === 1 && needs(piece.parts[0].kind))
  const delivering = pieces.some(piece => piece.held)
  const choice = delivering ?
    walk(view, trip.site, workReach * 0.8, 'Je rapporte les matériaux au chantier où j’ai laissé la cabane.', true) :
    gatherNearby(view, pieces) ?? seekRememberedMaterial(view, trip.site, needs)
  if (choice) return { ...choice, hutTrip: trip, ...(delivering && { delivering: true }) }
}

export function chooseHut(view: AgentPerception): Choice | undefined {
  const survey = view.illuminationProject
  if (!view.illuminated || !survey || view.onBurningGround || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  const sites = view.huts?.sites ?? []
  const finished = sites.filter(site => hutComplete(site) && (site.inside || site.occupants < HUT_CAPACITY))
  if (finished.some(site => site.inside)) {
    if ((view.neuralContext?.wetness ?? 0) > 15 || (view.thermalLoad ?? 0) < -20) {
      return { thought: 'Je reste dans la cabane pour me réchauffer et sécher.', decision: { type: 'idle', reason: 'thermalRelief' } }
    }
    return
  }
  const refuge = bestHutRoute(finished, view, HUT_RADIUS * 0.65)?.way
  if (refuge) {
    if (refuge.distance > 0.001 && (survey.wetWeather || (view.thermalLoad ?? 0) < -20 || view.energy < 34)) {
      return { thought: 'Il reste une place dans la cabane. Je vais y prendre abri.', excursionSeconds: refuge.seconds,
        decision: { type: 'move', reason: 'approach', direction: refuge.direction, waypoint: refuge.waypoint } }
    }
    return
  }
  if (view.energy < 32 || view.hunger > 64 || (view.thirst ?? 0) > 60) return
  const unfinished = sites.filter(s => !hutComplete(s))
  const trip = view.illuminationMind?.hutTrip
  const previous = trip && unfinished.find(s => s.x === trip.site.x && s.y === trip.site.y)
  if (trip && !previous && !observesCell(view, trip.site)) {
    const next = continueHutTrip(view, survey, trip)
    if (next) return next
  }
  const existingSite = bestHutRoute(previous ? [previous] : unfinished, view, workReach * 0.8)?.site
  let site = existingSite
  const looseWood = survey.buildingStock?.frameKg ?? 0
  let cutting: Choice | undefined
  if (!site) {
    const stock = survey.buildingStock
    if (!stock || stock.coverKg + epsilon < HUT_COVER_KG / 3 || !survey.hutSites?.length) return
    const candidate = chooseSite(view, { ...survey, shelterSites: survey.hutSites })
    if (!candidate) return
    cutting = chooseWoodSupply(view, 'cabane', HUT_FRAME_KG, looseWood)
    if (looseWood + epsilon < HUT_FRAME_KG / 2 && !cutting) return
    site = { ...candidate, frameKg: 0, coverKg: 0, inside: false, occupants: 0, direct: true }
  } else cutting = chooseWoodSupply(view, 'cabane', HUT_FRAME_KG - site.frameKg, looseWood)
  const needs = (kind: MaterialKind): boolean => {
    const field = budget(kind)
    return !!field && site[field] + epsilon < requirement[field]
  }
  const pieces = survey.pieces.filter(piece => piece.parts.length === 1 && needs(piece.parts[0].kind))
  const carried = pieces.find(piece => piece.held)
  const resume = (choice?: Choice): Choice | undefined => choice && (trip && previous === site ? { ...choice, hutTrip: trip } : choice)
  if (carried) {
    const delivery: Choice | undefined = range(view, site) > workReach || !site.direct ?
      walk(view, site, workReach * 0.8, 'Je transporte les matériaux jusqu’au chantier de la cabane.', true) :
      { decision: { type: 'buildHut', site: { x: site.x, y: site.y }, objectId: carried.id },
        thought: budget(carried.parts[0].kind) === frame ? 'J’ajoute du bois à la charpente de la cabane commune.' : 'Je fixe de quoi couvrir la cabane commune.' }
    return delivery && resume({ ...delivery, delivering: true })
  }
  if (cutting?.preparingCutter || cutting && looseWood <= epsilon) {
    const knownWood = existingSite && seekRememberedMaterial(view, existingSite, kind => budget(kind) === frame && needs(kind))
    return knownWood || cutting
  }
  return resume(gatherNearby(view, pieces)) ?? (existingSite && seekRememberedMaterial(view, existingSite, needs)) ?? cutting
}

function bestHutRoute(sites: readonly SiteView[], view: AgentPerception, reach: number): { site: SiteView; way: KnownRoute } | undefined {
  let best: { site: SiteView; way: KnownRoute } | undefined
  let cost = Infinity
  for (const site of sites) {
    const way = routeTo(view, site, reach)
    if (!way?.complete) continue
    const candidateCost = way.seconds + (way.dangerSeconds ?? 0)
    if (candidateCost >= cost) continue
    best = { site, way }
    cost = candidateCost
  }
  return best
}

export function ordinaryHutOption(view: AgentPerception): { decision: AgentDecision; score: number; trialWeight: number } | undefined {
  if (view.illuminated || !view.huts) return
  const site = view.huts.sites.find(s => hutComplete(s) && (s.inside || s.occupants < HUT_CAPACITY) && s.direct)
  if (!site) return
  const load = view.thermalLoad ?? 0
  const felt = Math.abs(load) / 55
  const relief = load < 0 ? 'coldRelief' : 'heatRelief'
  const memory = felt > 0 ? view.spatialMemory.find(m => m.kind === relief && range(m, site) <= HUT_RADIUS) : undefined
  const company = Math.min(1, site.occupants / 3) * view.dna.sociability
  const score = ((memory?.strength ?? 0) * felt + 0.2 * company) / (1 + 0.07 * range(view, site))
  const trialWeight = view.dna.curiosity * (0.25 + company) * (view.huts.wetWeather ? 1.5 : 1)
  if (site.inside) return { decision: { type: 'idle', ...(memory && felt > 0 ? { reason: 'thermalRelief' as const } : {}) }, score, trialWeight }
  const dx = site.x - view.x, dy = site.y - view.y
  let best: Position | undefined, furthest = 0
  for (const step of view.walkableDirections) {
    const gain = dx * step.x + dy * step.y
    if (gain > furthest) { furthest = gain; best = step }
  }
  if (best) return { decision: { type: 'move', reason: memory ? 'thermalRecall' : 'explore', direction: { ...best } }, score, trialWeight }
}

function buildingPart(object: MaterialObject, humanId: string): { field: StockField; mass: number } | undefined {
  const loc = object.location
  if (loc.kind !== 'carried' || loc.humanId !== humanId || loc.worn || loc.tool || object.implement || object.parts.length !== 1) return
  const part = object.parts[0], field = budget(part.kind)
  if (field && !part.lit && part.mass > 0) return { field, mass: part.mass }
}

/** Move the mass from a specific piece in this person's hands into the structure exactly once. */
export function applyHutWork(world: World, human: Human, action: HutAction): boolean {
  return resolveHutWork(world, human, action).state === 'performed'
}

export function resolveHutWork(world: World, human: Human, action: HutAction): WorkResult {
  if (human.illuminatedAtAge === undefined || human.health <= 0 || !world.objects || !world.humans.includes(human)) return refused('unavailable')
  const site = action.site
  if (!site || !Number.isFinite(site.x) || !Number.isFinite(site.y) || range(human, site) > workReach) return refused('outOfReach')
  if (!dryHutGround(world, site)) return refused('unsafe')
  if (traversableFraction(world, human, site) !== 1 || !canSeeAcrossRelief(world, human, site)) return refused('blocked')
  const index = world.objects.findIndex(object => object.id === action.objectId)
  if (index < 0) return refused('unavailable')
  const piece = world.objects[index]
  if (piece.location.kind !== 'carried' || piece.location.humanId !== human.id) return refused('notHeld')
  const part = buildingPart(piece, human.id)
  if (!part) return refused('incompatible')
  const id = 'hut-' + (Math.floor(site.y) * world.width + Math.floor(site.x))
  let hut = world.huts?.find(h => h.id === id)
  if (hut && hut[part.field] + epsilon >= requirement[part.field]) return refused('complete')
  if (hut && range(site, hut) > epsilon) return refused('outOfReach')
  if (!hut && (Math.abs(site.x % 1 - 0.5) > epsilon || Math.abs(site.y % 1 - 0.5) > epsilon || !viableHutSite(world, site))) return refused('unsafe')
  const mallet = workingImplement(world, human, 'mallet')
  const cost = mallet ? 0.55 : 1
  if (human.energy < cost) return refused('exhausted')
  if (!hut) {
    hut = { id, x: site.x, y: site.y, builderId: human.id, frameKg: 0, coverKg: 0, residents: [] }
    const huts = world.huts ??= []
    huts.push(hut)
  }
  world.objects.splice(index, 1)
  hut[part.field] += part.mass
  human.energy -= cost
  human.activity = 'acting'
  if (mallet) useImplement(world, human, 'mallet')
  if (hutComplete(hut)) {
    hut.residents = hutOccupants(world, hut)
    logHuman(human, 'A terminé une cabane commune qui peut accueillir cinq personnes.', world)
  } else {
    logHuman(human, part.field === frame ? 'A posé du bois sur la charpente de la cabane.' : 'A ajouté de la matière à la couverture de la cabane.')
  }
  return { state: 'performed', effect: hutComplete(hut) ? 'hutReady' : part.field === frame ? 'frameAdded' : 'coverAdded',
    massKg: part.mass, energySpent: cost, progress: Math.min(1, hut[part.field] / requirement[part.field]) }
}
