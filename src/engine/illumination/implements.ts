import { craftedImplementKinds, type CraftedImplementKind, type MaterialObject } from '../../types/materials'
import type { Human, Position, World } from '../../types/simulation'
import type { AgentDecision, AgentPerception, ImplementCraftExperience } from '../brain/AgentBrain'
import { CALL_RANGE, DISPLAY_RANGE } from '../brain/collectiveChoice'
import { WILDLIFE } from '../constants'
import { cellAt } from '../disasterTerrain'
import { nearbyTreeBranches } from '../forest'
import { huntWolfWithImplement } from '../huntingEquipment'
import { isExposedGround } from '../groundSurface'
import { acceptsStock, functionalImplement, implementLife, implementNames, shapingAbrasionLimit, workingImplement } from '../implementUse'
import { logHuman } from '../islandJournal'
import { materialMass, materialProperties, materialReach, materialsInReach, MATERIAL_HAND_LIMIT, remainingLoad, type MaterialVicinity } from '../materials'
import { canSeeAcrossRelief } from '../sight'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { traversableFraction } from '../terrainMovement'
import { threatPressure } from './protection'
import { routeTo } from './routes'
import { rememberedMaterialRoute, rememberedPieceMass } from './rememberedMaterials'

export { implementNames, workingImplement, useImplement } from '../implementUse'
export type { CraftedImplementKind } from '../../types/materials'

export type ImplementAction =
  | { type: 'craftImplement'; kind: CraftedImplementKind; targetId: string }
  | { type: 'huntPredator'; targetId: string; objectId: string }

type Candidate = Position & { id: string; kind: CraftedImplementKind; action: 'recover' | 'shape' | 'harvest'; inReach: boolean }
export interface WorkshopView {
  equipped: Partial<Record<CraftedImplementKind, string>>
  options: Candidate[]
  shapingEstimates?: Partial<Record<CraftedImplementKind, number>>
}
interface Choice { decision: AgentDecision; thought: string; excursionSeconds?: number }

const effort: Record<CraftedImplementKind, number> = { huntingStaff: 2, scraper: 3, mallet: 3, stoneAxe: 4 }
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)

function blankFits(object: MaterialObject, kind: CraftedImplementKind): boolean {
  const part = object.parts[0]
  return !object.implement && !object.location.tool && !(object.location.kind === 'carried' && object.location.worn) &&
    object.parts.length === 1 && object.abrasion < shapingAbrasionLimit && !part.lit && !part.fireStone && acceptsStock(kind, part.kind, part.mass)
}

/** A local survey. Raw stock, finished tools and branches still attached to a tree remain distinct opportunities. */
export function observeWorkshop(world: World, human: Human, view: AgentPerception, known?: MaterialVicinity): WorkshopView | undefined {
  if (human.illuminatedAtAge === undefined) return
  const scene: WorkshopView = { equipped: {}, options: [] }
  const vicinity = known ?? materialsInReach(world, human)
  for (const piece of vicinity.equipped) {
    if (piece.implement && functionalImplement(piece)) scene.equipped[piece.implement.kind] = piece.id
  }
  const needed = craftedImplementKinds.filter(kind => !scene.equipped[kind])
  if (!needed.length || view.onBurningGround) return scene
  const free = remainingLoad(human, vicinity.held, vicinity.equipped)
  const local: Candidate[] = []
  for (const object of world.objects ?? []) {
    const loc = object.location
    if (loc.kind === 'carried' && (loc.humanId !== human.id || loc.tool || loc.worn)) continue
    if (!object.implement && loc.kind === 'ground' && vicinity.held.length >= MATERIAL_HAND_LIMIT) continue
    const relevant = needed.filter(kind => object.implement ? object.implement.kind === kind && functionalImplement(object) : blankFits(object, kind))
    if (!relevant.length) continue
    const pos = loc.kind === 'carried' ? human : loc
    const range = distance(human, pos)
    if (range > SIGHT_RADIUS || (loc.kind === 'ground' && (materialMass(object) > free ||
        !isExposedGround(world, cellAt(world, pos)) || !canSeeAcrossRelief(world, human, pos)))) continue
    const inReach = loc.kind === 'carried' || (range <= materialReach && traversableFraction(world, human, pos) === 1)
    for (const kind of relevant) local.push({ x: pos.x, y: pos.y, id: object.id, kind, inReach, action: object.implement ? 'recover' : 'shape' })
  }
  if (needed.some(kind => acceptsStock(kind, 'branch', materialProperties.branch.mass)) &&
      free >= materialProperties.branch.mass && vicinity.held.length < MATERIAL_HAND_LIMIT) {
    for (const tree of nearbyTreeBranches(world, human.x, human.y, SIGHT_RADIUS)) {
      if (tree.availableKg < materialProperties.branch.mass || !canSeeAcrossRelief(world, human, tree)) continue
      const inReach = !!view.materialOptions?.some(a => a.gesture === 'detach' && a.targetId === tree.id && a.material === 'branch')
      // Only a locally legal gesture can be issued on arrival; the forest owns the debit.
      if (!inReach && distance(human, tree) <= materialReach && traversableFraction(world, human, tree) === 1) continue
      for (const kind of needed) if (acceptsStock(kind, 'branch', materialProperties.branch.mass))
        local.push({ x: tree.x, y: tree.y, id: tree.id, kind, inReach, action: 'harvest' })
    }
  }
  local.sort((a, b) => distance(human, a) - distance(human, b) || a.id.localeCompare(b.id))
  for (const kind of needed) {
    let count = 0
    // Unreachable stock must not occupy the slots available for usable pieces.
    for (const piece of local) {
      if (piece.kind !== kind || (!piece.inReach && !routeTo(view, piece, materialReach * 0.9)?.complete)) continue
      scene.options.push(piece)
      if (++count === 8 && kind !== 'stoneAxe') break
    }
  }
  return scene
}

function chooseWorkshopAction(view: AgentPerception, forWoodcutting: boolean): Choice | undefined {
  const workshop = view.workshop
  if (!view.illuminated || !workshop || view.onBurningGround || view.energy < 30 ||
      view.health < 55 || view.hunger >= 70 || (view.thirst ?? 0) >= 65) return
  let best: Choice | undefined
  let cost = Infinity
  let bestEstimate = -Infinity
  for (const site of workshop.options) {
    if (workshop.equipped[site.kind] || (site.kind === 'stoneAxe') !== forWoodcutting) continue
    const path = site.inReach ? undefined : routeTo(view, site, materialReach * 0.9)
    if (!site.inReach && (!path?.complete || path.distance < 0.001)) continue
    const units = (path?.seconds ?? 0) + (path?.dangerSeconds ?? 0) + (site.action === 'recover' ? 0 : site.action === 'shape' ? 1 : 2)
    // At equal travel and work time, compare the cost of shaping that this person has actually felt.
    const estimate = site.action === 'shape' ? workshop.shapingEstimates?.[site.kind] ?? 0 : 0
    if (units > cost || (units === cost && estimate <= bestEstimate)) continue
    const name = implementNames[site.kind]
    const mine = site.kind === 'stoneAxe' ? `ma ${name}` : `mon ${name}`
    const item = site.kind === 'stoneAxe' ? `une ${name}` : `un ${name}`
    if (path) {
      best = { decision: { type: 'move', reason: 'approach', direction: path.direction, waypoint: path.waypoint }, excursionSeconds: path.seconds,
        thought: site.action === 'recover' ? `Je vais chercher ${item} encore utilisable.` : `Je rejoins la matière repérée pour ${mine}.` }
    } else if (site.action === 'recover') {
      best = { decision: { type: 'manipulate', action: { gesture: 'take', targetId: site.id } }, thought: `Je récupère ${item} encore utilisable.` }
    } else if (site.action === 'harvest') {
      best = { decision: { type: 'manipulate', action: { gesture: 'detach', targetId: site.id, material: 'branch' } },
        thought: `Je prélève la matière disponible pour ${mine}.` }
    } else {
      best = { decision: { type: 'craftImplement', kind: site.kind, targetId: site.id },
        thought: `Je façonne ${mine} avec la pièce à portée.` }
    }
    cost = units
    bestEstimate = estimate
  }
  if (best) return best
  const needed = craftedImplementKinds.filter(kind => !workshop.equipped[kind] && (kind === 'stoneAxe') === forWoodcutting)
  const free = view.illuminationProject?.freeKg ?? 0
  const next = rememberedMaterialRoute(view, site => {
    const mass = rememberedPieceMass(site)
    if (mass > free) return false
    if (site.form === 'tool') return needed.some(kind => site.tool === kind)
    if (site.form !== 'loose' && (site.form !== 'attached' || site.kind !== 'branch')) return false
    return needed.some(kind => acceptsStock(kind, site.kind, mass))
  })
  if (!next) return
  const { route } = next
  return {
    decision: { type: 'move', reason: 'recall', direction: route.direction, waypoint: route.waypoint }, excursionSeconds: route.seconds,
    thought: next.site.form === 'tool' ? 'Je retourne vérifier si l’outil aperçu est encore là.' :
      'Je retourne vérifier si la matière aperçue peut servir à façonner mon outil.',
  }
}

export function chooseCraft(view: AgentPerception): Choice | undefined {
  return chooseWorkshopAction(view, false)
}

/** Forestry requests a hand-held stone axe only when a tree supplies a current wood need. */
export function chooseWoodcuttingTool(view: AgentPerception): Choice | undefined {
  return chooseWorkshopAction(view, true)
}

/** The hunter weighs danger to people or a known source and may break off at every new decision. */
export function choosePredatorHunt(view: AgentPerception): Choice | undefined {
  const staff = view.workshop?.equipped.huntingStaff
  if (!view.illuminated || !staff || view.onBurningGround || (view.senses?.air?.pressure ?? 0) >= 0.55 ||
      view.health < 70 || view.energy < 48 || view.hunger > 72 || (view.thirst ?? 0) > 65 || (view.availableStrength ?? 0) < 0.9) return
  const wolves = view.nearby.filter(e => e.species === 'wolf' && !e.directPathBlocked)
  const site = view.illuminationMind?.project?.site
  const people = view.nearby.filter(e => e.kind === 'human')
  for (const wolf of wolves) {
    const support = people.filter(peer => peer.rallySupport?.leaderId === view.id && peer.rallySupport.predatorId === wolf.id &&
      !peer.sleeping && !peer.directPathBlocked && distance(view, peer) <= CALL_RANGE && distance(wolf, peer) <= DISPLAY_RANGE)
    if (wolves.length > 1 + support.length) continue
    const approaching = threatPressure(view, wolf) >= 0.25
    const threatenedPlace = (site && distance(wolf, site) <= 3) || view.huts?.sites.some(h => h.occupants > 0 && distance(h, wolf) <= 3) ||
      view.nearby.some(e => e.kind === 'fresh_water' && distance(wolf, e) <= 2) ||
      people.some(person => threatPressure(view, wolf, person) >= 0.55)
    if (!approaching && !threatenedPlace) continue
    if (wolf.inReach) return { decision: { type: 'huntPredator', targetId: wolf.id, objectId: staff },
      thought: 'Le loup menaçant est à ma portée. Je tente de le chasser avec mon bâton.' }
    const route = routeTo(view, wolf, WILDLIFE.contactRange * 0.85)
    if (!route?.complete || !(route.distance > 0) || route.seconds > 5) continue
    return { decision: { type: 'move', reason: 'approach', targetId: wolf.id, direction: route.direction, waypoint: route.waypoint },
      thought: 'J’ai des forces et mon bâton. Je m’approche pour chasser le loup qui menace ce lieu.' }
  }
}

export function resolveImplement(world: World, human: Human, action: ImplementAction, random: () => number): ImplementCraftExperience | undefined {
  if (human.health <= 0 || !world.humans.includes(human) || human.illuminatedAtAge === undefined) return
  const here = cellAt(world, human)
  if (world.fires?.some(f => f.cell === here && f.fuel > 0 && f.intensity > 0)) return
  if (action.type === 'huntPredator') {
    huntWolfWithImplement(world, human, action.targetId, action.objectId, random)
    return
  }
  const { kind } = action
  if (!craftedImplementKinds.includes(kind) || human.energy < effort[kind] || workingImplement(world, human, kind)) return
  const piece = world.objects?.find(o => o.id === action.targetId)
  if (!piece || !blankFits(piece, kind)) return
  const location = piece.location
  if (location.kind === 'carried' ? location.humanId !== human.id : (distance(human, location) > materialReach ||
      !isExposedGround(world, cellAt(world, location)) || !canSeeAcrossRelief(world, human, location) || traversableFraction(world, human, location) !== 1)) return
  const vicinity = materialsInReach(world, human)
  if (location.kind === 'ground' && (vicinity.held.length >= MATERIAL_HAND_LIMIT ||
      remainingLoad(human, vicinity.held, vicinity.equipped) < materialMass(piece))) return
  const energyBefore = human.energy
  piece.implement = { kind, uses: implementLife }
  piece.location = { kind: 'carried', humanId: human.id }
  human.energy -= effort[kind]
  human.activity = 'acting'
  logHuman(human, kind === 'stoneAxe' ? 'A façonné une hache de pierre et l’a équipée.' :
    `A façonné un ${implementNames[kind]} et l’a équipé.`, world)
  return { action: 'craftImplement', kind, material: piece.parts[0].kind, objectId: piece.id,
    position: { x: human.x, y: human.y }, deltaEnergy: human.energy - energyBefore, deltaHealth: 0, deltaHunger: 0 }
}
