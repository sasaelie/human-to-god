import { refused, type WorkResult } from './workResult'
import type { Human, Position, TreeSize, TreeWoodcut, World } from '../types/simulation'
import { climateOf, fuelWetnessAt } from './climate'
import { SECONDS_PER_DAY } from './worldUnits'
import { cellAt } from './disasterTerrain'
import { isExposedGround } from './groundSurface'
import { forestTreeById, invalidateForest, MAX_TREE_BRANCH_KG, visitNearbyTrees, treeAlive, treeBranchCapacity, treeBranchSource, woodcutState, type ForestTree } from './forest'
import { effectiveStrength } from './humanLife'
import { useImplement, workingImplement } from './implementUse'
import { logHuman } from './islandJournal'
import { depositMaterial, materialReach } from './materials'
import { canSeeAcrossRelief } from './sight'
import { SIGHT_RADIUS } from './systems/perceptionIndex'
import { traversableFraction } from './terrainMovement'

export const WOOD_BILLET_KG = 1.2
export const woodcutReach = materialReach
// These volumes represent usable timber at the game's scale, like the hut's frame cost.
const trunkKg = { sapling: 1.2, adult: 6, giant: 15.6 } as const satisfies Record<TreeSize, number>
const resistance = { sapling: 2, adult: 4, giant: 8 } as const satisfies Record<TreeSize, number>
export const MAX_CUT_KG = trunkKg.giant + MAX_TREE_BRANCH_KG
const effort = 1.4
const epsilon = 1e-8
export interface WoodcutSite extends Position {
  id: string
  stage: 'standing' | 'fallen'
  progress: number
  remainingKg: number
  work: number
}
export interface WoodcuttingView { sites: WoodcutSite[] }
export type WoodcutAction = { type: 'workTree'; treeId: string; job: 'fell' | 'split' }

/** An older notch can predate today's growth stage. A fallen tree keeps the size it had at felling. */
export function validTreeStock(cut: TreeWoodcut, tree: ForestTree): boolean {
  const kg = trunkKg[tree.size]
  if (cut.fallenAt === undefined) return Object.values(trunkKg).some(sizeKg => sizeKg === cut.totalKg && sizeKg <= kg)
  return cut.totalKg >= kg - epsilon && cut.totalKg <= kg + treeBranchCapacity(tree) + epsilon
}

function safeGround(world: World, spot: Position): boolean {
  const cell = cellAt(world, spot)
  return isExposedGround(world, cell) && !world.fires?.some(fire => fire.cell === cell && fire.fuel > 0 && fire.intensity > 0)
}
function increment(tree: ForestTree, human: Human): number {
  return Math.min(1, (0.45 + 0.55 * effectiveStrength(human)) / resistance[tree.size])
}

function siteAt(world: World, human: Human, tree: ForestTree): WoodcutSite | undefined {
  if (!safeGround(world, tree)) return
  const cut = woodcutState(world, tree.id)
  if (cut?.fallenAt !== undefined) {
    if (cut.remainingKg <= epsilon) return
    return { id: tree.id, x: tree.x, y: tree.y, stage: 'fallen', progress: 1, remainingKg: cut.remainingKg, work: 1 }
  }
  if (!treeAlive(world, tree)) return
  const progress = cut?.progress ?? 0
  return { id: tree.id, x: tree.x, y: tree.y, stage: 'standing', progress,
    remainingKg: trunkKg[tree.size] + (treeBranchSource(world, tree.id)?.availableKg ?? 0),
    work: Math.ceil((1 - progress - epsilon) / increment(tree, human)) }
}

export function observeWoodcutting(world: World, human: Human): WoodcuttingView {
  const sites: WoodcutSite[] = []
  visitNearbyTrees(world, human.x, human.y, SIGHT_RADIUS, tree => {
    if (!canSeeAcrossRelief(world, human, tree)) return
    const site = siteAt(world, human, tree)
    if (site) sites.push(site)
  })
  return { sites }
}

/** Resolve one physical stroke against the current tree. Earlier observations or another worker reserve nothing. */
export function resolveWoodcutting(world: World, human: Human, action: WoodcutAction): boolean {
  return resolveTreeWork(world, human, action).state === 'performed'
}

export function resolveTreeWork(world: World, human: Human, action: WoodcutAction): WorkResult {
  if (!world.humans.includes(human) || human.health <= 0 || human.activity === 'sleeping') return refused('unavailable')
  if (human.energy < effort) return refused('exhausted')
  if (!workingImplement(world, human, 'stoneAxe')) return refused('notHeld')
  if (!safeGround(world, human)) return refused('unsafe')
  const tree = forestTreeById(world, action.treeId)
  if (!tree) return refused('unavailable')
  if (Math.hypot(human.x - tree.x, human.y - tree.y) > woodcutReach) return refused('outOfReach')
  if (traversableFraction(world, human, tree) !== 1 || !canSeeAcrossRelief(world, human, tree)) return refused('blocked')
  const site = siteAt(world, human, tree)
  if (!site) return refused('unavailable')
  if (action.job === 'fell' ? site.stage !== 'standing' : action.job !== 'split' || site.stage !== 'fallen') return refused('incompatible')
  let result: WorkResult
  let cut = woodcutState(world, tree.id)
  if (action.job === 'fell') {
    if (!cut) {
      cut = { treeId: tree.id, progress: 0, totalKg: trunkKg[tree.size], remainingKg: trunkKg[tree.size] }
      const cuts = world.woodcuts ??= []
      cuts.push(cut)
      invalidateForest(world)
      logHuman(human, 'Commence à entailler un arbre avec sa hache de pierre.', world)
    }
    cut.progress = Math.min(1, cut.progress + increment(tree, human))
    if (cut.progress >= 1 - epsilon) {
      cut.progress = 1
      cut.totalKg = site.remainingKg
      cut.remainingKg = site.remainingKg
      cut.fallenAt = world.elapsedSeconds
      invalidateForest(world)
      logHuman(human, 'Fait tomber l’arbre. Le bois reste à débiter au pied de la souche.', world)
    }
    result = { state: 'performed', effect: cut.fallenAt === undefined ? 'treeCut' : 'treeFelled',
      progress: cut.progress, energySpent: effort }
  } else {
    if (cut?.fallenAt === undefined) return refused('incompatible')
    const billetKg = Math.min(cut.remainingKg, WOOD_BILLET_KG)
    const piece = depositMaterial(world, 'branch', tree, billetKg, tree.id)
    if (!piece) return refused('capacity')
    result = { state: 'performed', effect: 'billetSplit', massKg: billetKg, energySpent: effort }
    piece.parts[0].woodForm = 'billet'
    // Freshly exposed timber is green. Older fallen wood can season, while wet ground and precipitation re-wet it.
    // Once detached, the ordinary material weathering model takes over.
    const ageDays = (world.elapsedSeconds - cut.fallenAt) / SECONDS_PER_DAY
    const green = 0.88 * Math.exp(-ageDays / 2)
    const weather = climateOf(world).weather
    piece.wetness = Math.max(green, fuelWetnessAt(world, cellAt(world, tree)), weather === 'clear' ? 0 : 0.7)
    cut.remainingKg -= billetKg
    if (cut.remainingKg <= epsilon) { cut.remainingKg = 0; invalidateForest(world) }
    logHuman(human, 'Débite le tronc et laisse un billon transportable au sol.', world)
  }
  human.energy -= effort
  human.activity = 'acting'
  useImplement(world, human, 'stoneAxe')
  return result
}
