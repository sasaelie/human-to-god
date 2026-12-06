import type { MaterialOpportunity } from '../../types/materials'
import type { Human, Position, World } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { canEnterCave, caveAt, shelteredCave, worldCaves } from '../caves'
import { climateOf } from '../climate'
import { HYDRATION, RESOURCES } from '../constants'
import { cellAt } from '../disasterTerrain'
import { canopyCoverAt, coverAt } from '../exposure'
import { nearbyTreeBranches } from '../forest'
import { isExposedGround } from '../groundSurface'
import { liftingCapacity } from '../humanLife'
import { availableCarryMass, canBind, hideMassKg, materialMass, materialNames, materialProperties, materialReach, materialShelterAt, supportedArea, type BindingPiece, type MaterialVicinity } from '../materials'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { availableShrubFiber } from '../systems/resourceSystem'
import { observesCell, routeTo } from './routes'
import { dryHutGround, viableHutSite } from '../hutStructure'

const range = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const point = (p: Position): Position => ({ x: p.x, y: p.y })
const roofReach = 0.28
const perceptible = 0.025

/** Coordinates are observations. A roof ID is only an intention until placement is observed. */
export interface ShelterProject {
  kind: 'roof' | 'cave'
  site: Position
  phase: 'build' | 'verify' | 'ready'
  roofId?: string
  measuredCover?: number
}

export function validShelterProject(value: unknown, width: number, height: number): value is ShelterProject {
  if (!value || typeof value !== 'object') return false
  const p = value as Partial<ShelterProject>
  const s = p.site
  return !!s && Number.isFinite(s.x) && s.x >= 0 && s.x < width && Number.isFinite(s.y) && s.y >= 0 && s.y < height &&
    (p.kind === 'cave' || p.kind === 'roof') && (p.phase === 'build' || p.phase === 'verify' || p.phase === 'ready') &&
    (p.kind === 'cave' ? p.phase !== 'build' && p.roofId === undefined && p.measuredCover === undefined : p.phase === 'build' || p.roofId !== undefined) &&
    (p.roofId === undefined || (typeof p.roofId === 'string' && p.roofId.length > 0 && p.roofId.length <= 160)) &&
    (p.measuredCover === undefined || (Number.isFinite(p.measuredCover) && p.measuredCover >= 0 && p.measuredCover <= 1))
}

interface Piece extends BindingPiece {
  id: string
  position: Position
  held: boolean
  action?: MaterialOpportunity
}

export interface ProjectPerception {
  previous?: ShelterProject
  shelterSites: Position[]
  hutSites?: Position[]
  buildingStock?: { frameKg: number; coverKg: number }
  freeKg?: number
  caves: Position[]
  pieces: Piece[]
  capacity: number
  wetWeather: boolean
  currentCave?: Position
  siteLost: boolean
  roofPresent?: boolean
  measuredCover?: number
}


/** A local survey uses the same range and terrain visibility as the other senses. */
export function observeProject(world: World, human: Human, view: AgentPerception, vicinity?: MaterialVicinity): ProjectPerception | undefined {
  if (human.illuminatedAtAge === undefined) return
  const visible = (spot: Position) => range(human, spot) <= SIGHT_RADIUS && canSeeAcrossRelief(world, human, spot)
  const prior = human.illuminationMind?.project
  const wetWeather = climateOf(world).weather !== 'clear'
  const siteSeen = !!prior && visible(prior.site)
  const siteLost = !!prior && siteSeen && (!dryHutGround(world, prior.site) ||
    (prior.kind === 'cave' && (!caveAt(world, prior.site.x, prior.site.y) || !canEnterCave(world, human, prior.site))))
  const inside = shelteredCave(world, human)
  const result: ProjectPerception = {
    previous: prior && { ...prior, site: point(prior.site) }, pieces: [], shelterSites: [], caves: [],
    currentCave: inside && point(inside), capacity: liftingCapacity(human), wetWeather, siteLost,
  }

  const options = view.materialOptions ?? []
  const pickups = new Map(options.filter(action => action.gesture === 'take' || action.gesture === 'detach').map(action => [action.targetId, action]))
  const objects = world.objects ?? []
  const roof = prior?.roofId && siteSeen ? objects.find(obj => obj.id === prior.roofId && obj.location.kind === 'ground' &&
    range(obj.location, prior.site) < 0.7 && visible(obj.location)) : undefined
  if (prior?.roofId && siteSeen) result.roofPresent = !!roof
  if (roof && prior && wetWeather && range(human, prior.site) <= roofReach + 0.08 && !result.currentCave) {
    // At the actual site, compare precipitation intercepted here with its local background.
    const tree = canopyCoverAt(world, human.x, human.y)
    const background = 1 - (1 - tree) * (1 - materialShelterAt(world, human.x, human.y, roof))
    result.measuredCover = Math.max(0, coverAt(world, human.x, human.y, human) - background)
  }
  if (view.onBurningGround || view.energy < 30 || view.hunger > 72 || (view.thirst ?? 0) > 66) return result

  const held: Piece[] = [], loose: Piece[] = []
  const stock = result.buildingStock = { frameKg: 0, coverKg: 0 }
  result.freeKg = availableCarryMass(world, human, vicinity?.held, vicinity?.equipped)
  const capacityWithEmptyHands = availableCarryMass(world, human, [], vicinity?.equipped)
  const accessible = (spot: Position) => !view.navigation || routeTo(view, spot, materialReach * 0.85)?.complete
  for (const object of objects) {
    const loc = object.location
    if (loc.tool || object.implement || object.parts.some(part => part.lit || part.kind === 'meat')) continue
    const inHand = loc.kind === 'carried'
    if (loc.kind === 'carried' ? loc.humanId !== human.id || loc.worn :
      !visible(loc) || !isExposedGround(world, cellAt(world, loc))) continue
    const pos = loc.kind === 'ground' ? loc : human
    const action = pickups.get(object.id)
    if (!inHand && materialMass(object) > capacityWithEmptyHands) continue
    if (!inHand && object.parts.length > 1 && object.id !== prior?.roofId && supportedArea(object.parts) * 0.75 > perceptible) continue
    if (!inHand && !action && !accessible(pos)) continue
    const candidate: Piece = { id: object.id, position: point(pos), held: inHand, action, wetness: object.wetness,
      parts: object.parts.map(({ id, kind, mass }) => ({ id, kind, mass })) }
    // The manipulation sense offers the nearest piece of each kind. Other pieces in the same pile still count.
    if (candidate.parts.length === 1) {
      const part = candidate.parts[0]
      if (part.kind === 'branch') stock.frameKg += part.mass
      if (part.kind === 'hide' || part.kind === 'fiber') stock.coverKg += part.mass
    }
    if (!inHand && !action && range(pos, human) <= materialReach) continue
    if (inHand) held.push(candidate)
    else loose.push(candidate)
  }
  const sources = new Set(loose.map(item => item.id))
  const addSource = (id: string, pos: Position, kind: MaterialOpportunity['material'], mass: number, stockKg = mass) => {
    if (sources.has(id) || !visible(pos) || !isExposedGround(world, cellAt(world, pos)) || mass > capacityWithEmptyHands) return
    const action = pickups.get(id)
    sources.add(id)
    if (!action && !accessible(pos)) return
    const portions = Math.floor((stockKg + 1e-8) / mass)
    if (kind === 'branch') stock.frameKg += portions * mass
    if (kind === 'fiber' || kind === 'hide') stock.coverKg += portions * mass
    if (!action && range(human, pos) <= materialReach) return
    loose.push({ id, position: point(pos), held: false, action, wetness: 0, parts: [{ id, kind, mass }] })
  }
  for (const bush of world.resources) {
    if (range(human, bush) <= SIGHT_RADIUS && availableShrubFiber(world, bush) >= materialProperties.fiber.mass)
      addSource(bush.id, bush, 'fiber', materialProperties.fiber.mass, availableShrubFiber(world, bush))
  }
  for (const tree of nearbyTreeBranches(world, human.x, human.y, SIGHT_RADIUS)) {
    if (tree.availableKg >= materialProperties.branch.mass) addSource(tree.id, tree, 'branch', materialProperties.branch.mass, tree.availableKg)
  }
  const visibleHide = view.visibleHide
  if (visibleHide?.kind === 'remains') {
    const body = world.remains?.find(body => body.sourceId === visibleHide.id)
    if (body && body.species !== 'human') addSource(body.sourceId, body, 'hide', hideMassKg[body.species])
  }
  // Other body parts can be assessed at arm’s length through the normal detach opportunity.
  for (const action of pickups.values()) {
    if (action.gesture !== 'detach' || sources.has(action.targetId)) continue
    const body = world.remains?.find(body => body.sourceId === action.targetId && visible(body))
    if (body) {
      const mass = action.material === 'hide' && body.species !== 'human' ? hideMassKg[body.species] : materialProperties[action.material].mass
      addSource(body.sourceId, body, action.material, mass)
    }
  }

  // Nearby candidates of the same kind are interchangeable for planning only; gestures keep the concrete ID.
  loose.sort((a, b) => range(a.position, human) - range(b.position, human) || a.id.localeCompare(b.id))
  const counts = new Map<string, number>()
  result.pieces = [...held]
  for (const piece of loose) {
    const key = piece.parts.map(part => part.kind).join(',')
    const n = counts.get(key) ?? 0
    if (n >= 2 && piece.id !== prior?.roofId) continue
    counts.set(key, n + 1)
    result.pieces.push(piece)
  }
  for (const cave of worldCaves(world)) {
    if (visible(cave) && caveAt(world, cave.x, cave.y) && canEnterCave(world, human, cave) && dryHutGround(world, cave)) result.caves.push(point(cave))
  }
  const sites = [human, ...view.nearby.filter(item => item.kind === 'berry_safe'), ...result.pieces.map(item => item.position)]
  for (const candidate of sites) {
    if (result.shelterSites.length >= 12) break
    if (dryHutGround(world, candidate) && !caveAt(world, candidate.x, candidate.y) &&
      !result.shelterSites.some(site => range(site, candidate) < 1) && (!view.navigation || routeTo(view, candidate)?.complete)) {
      result.shelterSites.push(point(candidate))
    }
  }
  result.hutSites = result.shelterSites.map(site => ({ x: Math.floor(site.x) + 0.5, y: Math.floor(site.y) + 0.5 }))
    .filter(site => viableHutSite(world, site))
  return result
}

export interface ProjectChoice {
  decision: AgentDecision
  project: ShelterProject
  thought: string
  excursionSeconds?: number
}

function walk(view: AgentPerception, project: ShelterProject, target: Position, reach: number, thought: string): ProjectChoice | undefined {
  const way = routeTo(view, target, reach)
  if (!way || way.distance <= 0 || !Number.isFinite(way.seconds)) return
  return { project, thought, excursionSeconds: way.seconds,
    decision: { type: 'move', reason: 'approach', direction: way.direction, waypoint: way.waypoint } }
}

export function chooseSite(view: AgentPerception, seen: ProjectPerception): Position | undefined {
  const sources = (kind: 'food' | 'water') => [
    ...view.nearby.filter(item => kind === 'water' ? item.kind === 'fresh_water' : item.kind === 'berry_safe' || (item.kind === 'prey' && view.energy > 65))
      .map(spot => ({ spot, uncertainty: spot.kind === 'prey' ? 4 : 0 })),
    ...view.spatialMemory.filter(spot => spot.kind === kind && spot.strength >= 0.3 &&
      range(spot, view) <= SIGHT_RADIUS * 1.5 && !observesCell(view, spot))
      .map(spot => ({ spot, uncertainty: (2 - spot.strength) * 3 })),
  ]
  const food = sources('food'), water = sources('water')
  if (!water.length || !food.length) return

  function tripCost(from: AgentPerception, options: ReturnType<typeof sources>, reach: number): number {
    let best = Infinity
    for (const { spot, uncertainty } of options) {
      const path = routeTo(from, spot, reach)
      if (path?.complete) best = Math.min(best, path.seconds + (path.dangerSeconds ?? 0) + uncertainty)
    }
    return best
  }

  let best: Position | undefined, cheapest = Infinity
  for (const site of seen.shelterSites) {
    const approach = routeTo(view, site, 0)
    if (!approach?.complete) continue
    // Future trips start at the camp, with the same observations and memories the builder actually has.
    const camp = { ...view, ...site }
    const foodTrip = tripCost(camp, food, RESOURCES.eatRadius)
    const waterTrip = tripCost(camp, water, HYDRATION.drinkRadius)
    const cost = Math.max(foodTrip, waterTrip) + 0.3 * (approach.seconds + (approach.dangerSeconds ?? 0))
    if (cost < cheapest) {
      best = site
      cheapest = cost
    }
  }
  return best
}

function work(view: AgentPerception, seen: ProjectPerception, project: ShelterProject, improve: boolean): ProjectChoice | undefined {
  const held = seen.pieces.filter(piece => piece.held)
  const ownRoof = project.roofId && seen.pieces.find(piece => piece.id === project.roofId)
  const needRoof = improve || (!!ownRoof && project.phase === 'build')
  const original = ownRoof ? supportedArea(ownRoof.parts) * 0.75 : 0
  const routes = new Map<string, number>()
  const travel = (piece: Piece) => {
    if (piece.held || piece.action) return 0
    const saved = routes.get(piece.id)
    if (saved !== undefined) return saved
    const path = routeTo(view, piece.position, materialReach * 0.85)
    const seconds = path?.complete ? path.seconds : Infinity
    routes.set(piece.id, seconds)
    return seconds
  }
  // With two free hands, compare the gain in supported surface per trip. Keep held pieces
  // in the comparison so a new sighting does not cause purposeless dropping and picking up.
  let pair: [Piece, Piece] | undefined, best = 0
  for (let i = 0; i < seen.pieces.length; i++) {
    const a = seen.pieces[i]
    for (let j = i + 1; j < seen.pieces.length; j++) {
      const b = seen.pieces[j]
      if (held.some(piece => piece !== a && piece !== b) || (needRoof && a !== ownRoof && b !== ownRoof)) continue
      if (materialMass(a) + materialMass(b) > seen.capacity || !canBind(a, b)) continue
      const protection = supportedArea([...a.parts, ...b.parts]) * 0.75
      const gain = protection - original
      if (gain < (needRoof ? 0.04 : perceptible)) continue
      const score = gain / (1 + 0.08 * (travel(a) + travel(b)) + 0.025 * (range(a.position, project.site) + range(b.position, project.site)))
      if (score > best) { best = score; pair = [a, b] }
    }
  }

  const assembled = held.find(piece => piece.parts.length > 1 && supportedArea(piece.parts) * 0.75 >= perceptible)
  const placeAssembly = assembled && !improve && (!needRoof || assembled.id !== project.roofId || !pair)
  if (placeAssembly && assembled) {
    const sit = range(view, project.site)
    if (sit > roofReach) return walk(view, project, project.site, roofReach, 'Je rapporte mon assemblage au camp pour y dresser mon abri.')
    const drop = view.materialOptions?.find(option => option.gesture === 'drop' && option.targetId === assembled.id)
    if (drop) return { project: { kind: 'roof', site: project.site, phase: 'verify', roofId: assembled.id },
      decision: { type: 'manipulate', action: drop, purpose: 'shelter' }, thought: 'Je pose le toit ici. Je pourrai vérifier sa protection quand il pleuvra ou neigera.' }
  }

  if (!pair) return
  const [a, b] = pair
  const building: ShelterProject = { ...project, phase: 'build' }
  if (a.held && b.held) {
    const join = view.materialOptions?.find(option => option.gesture === 'join' && option.revealedChange !== false &&
      ((option.targetId === a.id && option.otherId === b.id) || (option.targetId === b.id && option.otherId === a.id)))
    if (join) {
      // The surviving object may retain the old roof ID. Placement must run as soon as the join succeeds.
      const next = { ...building }
      if (needRoof) delete next.roofId
      return { project: next, decision: { type: 'manipulate', action: join, purpose: 'shelter' },
        thought: improve || needRoof ? 'Je renforce le toit pour intercepter davantage de pluie.' : 'Je lie les pièces pour que la surface du toit tienne sur son support.' }
    }
    return
  }
  const next = !a.held && (b.held || travel(a) < travel(b) || (travel(a) === travel(b) && range(view, a.position) <= range(view, b.position))) ? a : b
  const noun = materialNames[next.parts[0].kind]
  if (next.action) return { project: building, decision: { type: 'manipulate', action: next.action, purpose: 'shelter' },
    thought: 'Je rassemble les matériaux de mon abri (' + noun + ').' }
  return walk(view, building, next.position, materialReach * 0.85, 'Je vais chercher un matériau pour mon abri (' + noun + ').')
}

/** Called below protection and subsistence. No world reference, hidden supplies or random success. */
export function chooseProject(view: AgentPerception): ProjectChoice | undefined {
  const seen = view.illuminationProject
  if (!view.illuminated || !seen || view.onBurningGround || view.energy < 30 ||
      view.hunger > 72 || (view.thirst ?? 0) > 66 || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  let project = seen.siteLost ? undefined : seen.previous
  const rain = seen.wetWeather
  const wantsCover = rain || (view.thermalLoad ?? 0) < -20
  if (project?.kind === 'cave' && !wantsCover) {
    // In fair weather the cave can be replaced by a base close to supplies.
    project = undefined
  }
  if (!project && wantsCover) {
    for (const cave of seen.caves) {
      if ((!seen.currentCave || range(seen.currentCave, cave) > roofReach) && !routeTo(view, cave, 0.55)?.complete) continue
      project = { kind: 'cave', site: cave, phase: 'verify' }
      break
    }
  }
  if (project?.kind === 'cave') {
    if (!seen.currentCave || range(seen.currentCave, project.site) > roofReach) return walk(view, project, project.site, 0.55, 'Je rejoins la grotte repérée pour me protéger des intempéries.')
    if (project.phase !== 'ready') return { project: { ...project, phase: 'ready' }, decision: { type: 'idle' },
      thought: 'Je suis entré dans la grotte. Je peux m’y abriter et y revenir.' }
    if (wantsCover && ((view.neuralContext?.wetness ?? 0) > 15 || (view.thermalLoad ?? 0) < -20))
      return { project, decision: { type: 'idle', reason: 'thermalRelief' }, thought: 'Je reste à couvert le temps de récupérer.' }
    return
  }

  if (!project) {
    if ((view.neuralContext?.canopyCover ?? 0) > 0.45 || !seen.pieces.length) return
    const site = chooseSite(view, seen)
    if (!site) return
    project = { kind: 'roof', site, phase: 'build' }
  }
  if (project.phase !== 'build' && seen.roofPresent === false) {
    // This is learned only when the remembered site is in view. A failed drop remains recoverable.
    project = { kind: 'roof', site: project.site, phase: 'build' }
  }
  if (project.phase !== 'build') {
    if (rain && seen.measuredCover !== undefined && project.phase === 'verify') {
      const useful = seen.measuredCover >= perceptible
      return { project: { ...project, phase: 'ready', measuredCover: seen.measuredCover }, decision: { type: 'idle' },
        thought: useful ? 'Sous mon toit, une partie des précipitations ne m’atteint plus.' : 'Ici le toit me protège à peine. Je vais chercher de quoi l’améliorer.' }
    }
    if (project.phase === 'ready' && project.measuredCover !== undefined && project.measuredCover < 0.35 && seen.roofPresent) {
      const upgrade = work(view, seen, project, true)
      if (upgrade) return upgrade
    }
    if (wantsCover && range(view, project.site) > roofReach)
      return walk(view, project, project.site, roofReach, 'Je retourne au toit que j’ai posé pour m’y abriter.')
    if (wantsCover && seen.roofPresent && ((view.neuralContext?.wetness ?? 0) > 15 || (view.thermalLoad ?? 0) < -20))
      return { project, decision: { type: 'idle', reason: 'thermalRelief' }, thought: 'Je reste sous mon toit pour me remettre des intempéries.' }
    return
  }
  const action = work(view, seen, project, false)
  if (action) return action
  if (seen.previous && !seen.siteLost && range(view, project.site) > SIGHT_RADIUS)
    return walk(view, project, project.site, roofReach, 'Après mon détour, je retourne au chantier pour retrouver les matériaux.')
}
