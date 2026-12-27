import type { Biome, ForestRecruit, IslandId, Position, TreeHarvest, TreeWoodcut, TreeSize, TreeSpecies, World, WorldEventSink } from '../types/simulation'
import { nextSerial } from './entityIds'
import { elapsedAtSeasonalYear, elapsedAtWorldYear, seasonalYearsAt, worldYearsAt } from './time'
import { isBurned } from './burnScars'
import { recordIslandEvent } from './islandJournal'
import { isExposedGround } from './groundSurface'
import { SeededRandom } from './random'
import { traversableFraction } from './terrainMovement'

interface Shape extends Position { width: number; height: number }
export interface ForestTree extends Shape {
  id: string
  species: TreeSpecies
  model: TreeSpecies
  size: TreeSize
  origin: 'wild' | 'seed' | 'divine'
  parentIds: [string, string] | null
  generation: number
  bornAt: number | null
  maturesAt: number
  stoppedAt?: number
}
export type LandscapeMark = ForestTree | (Shape & { model: 'grass' | 'boulders' | 'ridge' })

const maturityYears = 2
const rootSpacing = 1.8
export const MAX_TREE_BRANCH_KG = 12
const pollenRange = 12
const stressRange = 8
const stressDuration = 18
export const treeSpeciesNames = { oak: 'Chêne', alder: 'Aulne', pine: 'Pin sylvestre' } as const
export const treeSizeNames = { sapling: 'Jeune pousse', adult: 'Adulte', giant: 'Très grand' } as const
// Atlas tiles measure the illustration. Growth thresholds and accessible twig stocks are game scales.
const stature = {
  oak:   { yearsToGiant: 60, adultWidth: 4.1, adultHeight: 4.0, giantWidth: 11, giantHeight: 10, recoveryKg: 0.8 },
  alder: { yearsToGiant: 40, adultWidth: 3.2, adultHeight: 3.8, giantWidth: 7.2, giantHeight: 8, recoveryKg: 0.6 },
  pine:  { yearsToGiant: 55, adultWidth: 3.2, adultHeight: 4.8, giantWidth: 7.5, giantHeight: 13, recoveryKg: 0.65 },
} as const

/** Preserve the original atlas's draw order and random stream for all founding landforms. */
function founderMarks(world: World): LandscapeMark[] {
  const random = new SeededRandom(world.seed ^ 0x13a64861).next
  const marks: LandscapeMark[] = []
  let serial = 0
  const at = (x: number, y: number): Biome | undefined => {
    if (x < 0 || x >= world.width || y < 0 || y >= world.height) return undefined
    return world.tiles[Math.floor(y) * world.width + Math.floor(x)].biome
  }
  const tree = (x: number, y: number, size: number) => {
    const model = random() < 0.38 ? 'alder' : 'oak'
    marks.push({ model, species: model, id: `tree-${++serial}`, generation: 1, parentIds: null, bornAt: null, maturesAt: 0, size: 'adult', origin: 'wild',
      x, y, width: size * (0.86 + random() * 0.32), height: size })
  }
  // Jitter entire groves rather than covering every forest tile with individual trees.
  const spacing = 6.6
  for (let row = 0; row < world.height; row += spacing) {
    for (let col = 0; col < world.width; col += spacing) {
      const x = col + (0.12 + 0.76 * random()) * spacing
      const y = row + (0.12 + 0.76 * random()) * spacing
      const biome = at(x, y)
      if (biome === 'forest') {
        tree(x, y, 3.4 + random() * 1.2)
        const count = Math.floor(random() * 3)
        for (let i = 0; i < count; i++) {
          const angle = (i + random() * 0.8) * Math.PI
          const px = x + Math.cos(angle) * (1.5 + random() * 0.9)
          const py = y + Math.sin(angle) * 1.6
          if (at(px, py) === 'forest') tree(px, py, 2.6 + random() * 1.2)
        }
      } else if (biome === 'rock') {
        const model = random() > 0.35 ? 'ridge' : 'boulders'
        const size = 4.3 + random() * 2.1
        marks.push({ model, x, y, width: size * (0.89 + random() * 0.31), height: size })
      } else if (biome === 'grass' && random() < 0.34) {
        marks.push({ model: 'grass', x, y, width: 1.7 + random(), height: 2.2 + random() })
      }
    }
  }

  marks.sort((a, b) => a.y - b.y)
  return marks
}

interface ForestView {
  terrain: World['tiles']
  original: LandscapeMark[]
  source?: ForestRecruit[]
  natives?: World['nativePines']
  planted?: World['plantedTrees']
  plantedCount?: number
  recruitCount: number
  time: number
  nextGrowth: number
  revision: number
  marks: LandscapeMark[]
  trees: ForestTree[]
  roots: Map<number, ForestTree[]>
  byId: Map<string, ForestTree>
}
const forests = new WeakMap<World, ForestView>()

// A cut belongs to the individual tree, including when several trunks share the same root cell.
const cutIndexes = new WeakMap<TreeWoodcut[], Map<string, TreeWoodcut>>()
export function woodcutState(world: World, treeId: string): TreeWoodcut | undefined {
  const rows = world.woodcuts
  if (!rows?.length) return
  let index = cutIndexes.get(rows)
  if (!index) { index = new Map(); cutIndexes.set(rows, index) }
  for (let i = index.size; i < rows.length; i++) index.set(rows[i].treeId, rows[i])
  return index.get(treeId)
}

/** The renderer and the shelter index use this revision when a trunk changes silhouette. */
export function invalidateForest(world: World): void {
  const view = forests.get(world)
  if (view) view.nextGrowth = -Infinity
}

function forestView(world: World): ForestView {
  let view = forests.get(world)
  if (!view || view.terrain !== world.tiles) {
    view = { terrain: world.tiles, original: founderMarks(world), recruitCount: -1, time: 0,
      nextGrowth: Infinity, revision: 0, marks: [], trees: [], roots: new Map(), byId: new Map() }
    forests.set(world, view)
  }
  const recruits = world.forestRecruits
  const count = recruits?.length ?? 0
  const planted = world.plantedTrees
  if (view.natives === world.nativePines && view.source === recruits && view.recruitCount === count && view.planted === planted && view.plantedCount === (planted?.length ?? 0) &&
      world.elapsedSeconds >= view.time && world.elapsedSeconds < view.nextGrowth) return view

  view.source = recruits
  view.natives = world.nativePines
  view.planted = planted
  view.plantedCount = planted?.length ?? 0
  view.recruitCount = count
  view.time = world.elapsedSeconds
  view.nextGrowth = Infinity
  view.revision++
  const marks = [...view.original]
  let nextGrowth = Infinity
  function grownShape(species: TreeSpecies, birthYear: number, legacySeedling: boolean, stoppedAt?: number) {
    const shape = stature[species]
    const age = Math.max(0, worldYearsAt(world, stoppedAt ?? world.elapsedSeconds) - birthYear) + 1e-10
    const giant = shape.yearsToGiant
    // Rebuild atlas geometry only when a growth threshold is crossed, including the second-year crown.
    const milestones = [1, maturityYears, giant / 3, 2 * giant / 3, giant]
    const next = milestones.find(boundary => boundary > age)
    if (next !== undefined && stoppedAt === undefined) {
      nextGrowth = Math.min(nextGrowth, elapsedAtWorldYear(world, birthYear + next))
    }
    const size: TreeSize = age < maturityYears ? 'sapling' : age < giant ? 'adult' : 'giant'
    if (size === 'sapling') {
      const height = age < 1 ? 1.8 : 2.4
      return { size, width: height, height }
    }
    const progress = size === 'giant' ? 1 : age >= 2 * giant / 3 ? 0.65 : age >= giant / 3 ? 0.35 : 0
    const baseWidth = legacySeedling && species !== 'pine' ? 3.45 : shape.adultWidth
    const baseHeight = legacySeedling && species !== 'pine' ? 3.45 : shape.adultHeight
    return { size, width: baseWidth + (shape.giantWidth - baseWidth) * progress,
      height: baseHeight + (shape.giantHeight - baseHeight) * progress }
  }
  for (const [index, pine] of (world.nativePines ?? []).entries()) {
    // Founders arrive already adult. The midpoint of a game age band is a seed-independent convention.
    const ageAtStart = index % 2 === 0 ? 6 : 12
    marks.push({ ...pine, id: `tree-native-pine-${index + 1}`, species: 'pine', model: 'pine', origin: 'wild',
      generation: 1, parentIds: null, bornAt: null, maturesAt: 0,
      ...grownShape('pine', -ageAtStart, false, woodcutState(world, `tree-native-pine-${index + 1}`)?.fallenAt ?? pine.stoppedAt) })
  }
  for (const tree of recruits ?? []) {
    const birthYear = worldYearsAt(world, tree.bornAt)
    marks.push({ ...tree, model: tree.species, origin: 'seed', maturesAt: elapsedAtWorldYear(world, birthYear + maturityYears),
      ...grownShape(tree.species, birthYear, true, woodcutState(world, tree.id)?.fallenAt ?? tree.stoppedAt) })
  }
  for (const tree of planted ?? []) {
    const initialYears = tree.size === 'sapling' ? 0 : tree.size === 'adult' ? maturityYears : stature[tree.species].yearsToGiant
    const plantingYear = worldYearsAt(world, tree.plantedAt)
    marks.push({ ...tree, model: tree.species, origin: 'divine', generation: 1, parentIds: null, bornAt: tree.plantedAt,
      maturesAt: tree.size === 'sapling' ? elapsedAtWorldYear(world, plantingYear + maturityYears) : tree.plantedAt,
      ...grownShape(tree.species, plantingYear - initialYears, false, woodcutState(world, tree.id)?.fallenAt ?? tree.stoppedAt) })
  }
  if (count || planted?.length || world.nativePines?.length) marks.sort((a, b) => a.y - b.y)
  view.nextGrowth = nextGrowth
  view.marks = marks
  view.trees = marks.filter((mark): mark is ForestTree => 'species' in mark)
  view.roots.clear()
  view.byId.clear()
  for (const tree of view.trees) {
    view.byId.set(tree.id, tree)
    const cell = rootCell(world, tree)
    const roots = view.roots.get(cell)
    if (roots) roots.push(tree)
    else view.roots.set(cell, [tree])
  }
  return view
}

export function landscapeMarks(world: World): readonly LandscapeMark[] { return forestView(world).marks }
export function forestTrees(world: World): readonly ForestTree[] { return forestView(world).trees }
export function forestRevision(world: World): number { return forestView(world).revision }

function rootCell(world: World, point: Position): number {
  return Math.floor(point.y) * world.width + Math.floor(point.x)
}
export function forestTreeById(world: World, id: string): ForestTree | undefined { return forestView(world).byId.get(id) }

export function treeAlive(world: World, tree: ForestTree): boolean {
  const cell = rootCell(world, tree)
  return woodcutState(world, tree.id)?.fallenAt === undefined && tree.stoppedAt === undefined && !!world.tiles[cell]?.island && !world.tiles[cell].freshwater && !isBurned(world, cell)
}
export function hasMatureCrown(world: World, tree: ForestTree, at = world.elapsedSeconds): boolean {
  return at + 1e-8 >= tree.maturesAt && treeAlive(world, tree)
}
/** New maps alone receive these founder groups. Their saved root positions are immutable. */
export function initializeNativePines(world: World): void {
  if (world.nativePines !== undefined) return
  const occupied = new Set(forestTrees(world).map(tree => rootCell(world, tree)))
  const habitat = (cell: number, island: World['islands'][number]['id']) => {
    const tile = world.tiles[cell]
    return tile?.island === island && !tile.freshwater && !occupied.has(cell) &&
      (tile.biome === 'grass' || tile.biome === 'forest')
  }
  const random = new SeededRandom(world.seed ^ 0x526ba970).next
  const pines: Position[] = []
  const offsets = [[3, 1], [-3, 1], [1, 3], [1, -3]]
  for (const { id } of world.islands) {
    const sites: number[] = []
    for (let cell = 0; cell < world.tiles.length; cell++) if (habitat(cell, id)) sites.push(cell)
    const start = Math.floor(random() * sites.length), firstDirection = Math.floor(random() * offsets.length)
    let pairPlaced = false
    for (let i = 0; i < sites.length && !pairPlaced; i++) {
      const first = sites[(start + i) % sites.length]
      const x = first % world.width, y = Math.floor(first / world.width)
      for (let j = 0; j < offsets.length; j++) {
        const [dx, dy] = offsets[(firstDirection + j) % offsets.length]
        const col = x + dx, row = y + dy, second = row * world.width + col
        if (col < 0 || col >= world.width || row < 0 || row >= world.height || !habitat(second, id)) continue
        const a = { x: x + 0.5, y: y + 0.5 }, b = { x: col + 0.5, y: row + 0.5 }
        if (traversableFraction(world, a, b, tile => tile.island === id && !tile.freshwater) !== 1) continue
        pines.push(a, b)
        pairPlaced = true
        break
      }
    }
  }
  world.nativePines = pines
}

export function rootedTreesAt(world: World, cell: number): readonly ForestTree[] {
  return forestView(world).roots.get(cell) ?? []
}

/** Freeze the dimensions of planted trees and recruits killed at their roots. */
export function stopTreeGrowth(world: World, cell: number): void {
  if (world.woodcuts?.length) {
    const interrupted = rootedTreesAt(world, cell).flatMap(tree => {
      const cut = woodcutState(world, tree.id)
      return cut && cut.fallenAt === undefined ? [cut] : []
    })
    if (interrupted.length) world.woodcuts = world.woodcuts.filter(cut => !interrupted.includes(cut))
  }
  for (const tree of world.nativePines ?? []) if (rootCell(world, tree) === cell) tree.stoppedAt ??= world.elapsedSeconds
  for (const tree of world.plantedTrees ?? []) if (rootCell(world, tree) === cell) tree.stoppedAt ??= world.elapsedSeconds
  for (const tree of world.forestRecruits ?? []) if (rootCell(world, tree) === cell) tree.stoppedAt ??= world.elapsedSeconds
  const view = forests.get(world)
  if (view) view.nextGrowth = -Infinity
}

function nearInlandWater(world: World, tree: Position): boolean {
  const x = Math.floor(tree.x), y = Math.floor(tree.y)
  for (let row = Math.max(0, y - 2); row <= Math.min(world.height - 1, y + 2); row++) {
    for (let col = Math.max(0, x - 2); col <= Math.min(world.width - 1, x + 2); col++) {
      const water = world.tiles[row * world.width + col].freshwater
      if ((col - x) ** 2 + (row - y) ** 2 <= 4 && (water === 'river' || water === 'lake')) return true
    }
  }
  return false
}

export function treeBranchCapacity(tree: ForestTree): number {
  return tree.size === 'sapling' ? 0 : Math.min(MAX_TREE_BRANCH_KG, tree.height * tree.width * 0.13)
}

// Harvest rows are append-only and later debits update the same record.
const harvestIndexes = new WeakMap<TreeHarvest[], Map<string, TreeHarvest>>()
function harvestRecord(world: World, id: string): TreeHarvest | undefined {
  const rows = world.treeHarvests
  if (!rows?.length) return
  let index = harvestIndexes.get(rows)
  if (!index) { index = new Map(); harvestIndexes.set(rows, index) }
  for (let i = index.size; i < rows.length; i++) index.set(rows[i].treeId, rows[i])
  return index.get(id)
}

export function availableBranchKg(world: World, tree: ForestTree): number {
  if (!treeAlive(world, tree)) return 0
  const capacity = treeBranchCapacity(tree)
  const harvest = harvestRecord(world, tree.id)
  if (!harvest || !capacity) return capacity
  const habitat = tree.species === 'alder' && nearInlandWater(world, tree) ? 1.5 : 1
  const growingYears = Math.max(0, worldYearsAt(world) - worldYearsAt(world, harvest.at))
  const recovered = stature[tree.species].recoveryKg * habitat * growingYears
  return Math.max(0, capacity - Math.max(0, harvest.removedKg - recovered))
}

interface BranchSource extends Position { id: string; availableKg: number }
export function treeBranchSource(world: World, id: string): BranchSource | undefined {
  const tree = forestView(world).byId.get(id)
  if (!tree) return
  const availableKg = availableBranchKg(world, tree)
  if (availableKg > 0) return { id, x: tree.x, y: tree.y, availableKg }
}

/** Local spatial queries share the root index used by pollination and the atlas. */
export function visitNearbyTrees(world: World, x: number, y: number, range: number, visit: (tree: ForestTree) => void): void {
  if (!Number.isFinite(range) || range < 0 || !Number.isFinite(x) || !Number.isFinite(y)) return
  const roots = forestView(world).roots
  for (let row = Math.max(0, Math.floor(y - range)); row <= Math.min(world.height - 1, Math.floor(y + range)); row++) {
    for (let col = Math.max(0, Math.floor(x - range)); col <= Math.min(world.width - 1, Math.floor(x + range)); col++) {
      const trees = roots.get(row * world.width + col)
      if (!trees) continue
      for (const tree of trees) if ((tree.x - x) ** 2 + (tree.y - y) ** 2 <= range * range) visit(tree)
    }
  }
}

export function nearbyTreeBranches(world: World, x: number, y: number, range: number): BranchSource[] {
  const local: BranchSource[] = []
  visitNearbyTrees(world, x, y, range, tree => {
    const availableKg = availableBranchKg(world, tree)
    if (availableKg > 0) local.push({ id: tree.id, x: tree.x, y: tree.y, availableKg })
  })
  return local
}

/** Fire can use only the timber still on this spot, even after another worker has split some of it. */
export function burnFallenWood(world: World, cell: number, amountKg: number): number {
  if (!world.woodcuts?.length || amountKg <= 0 || !Number.isFinite(amountKg)) return 0
  let consumed = 0
  for (const tree of rootedTreesAt(world, cell)) {
    const cut = woodcutState(world, tree.id)
    if (cut?.fallenAt === undefined || !cut.remainingKg) continue
    const kg = Math.min(amountKg - consumed, cut.remainingKg)
    cut.remainingKg -= kg
    consumed += kg
    if (cut.remainingKg === 0) invalidateForest(world)
    if (consumed >= amountKg) break
  }
  if (consumed) world.emittedMatterKg = (world.emittedMatterKg ?? 0) + consumed
  return consumed
}

/** Remove an actual mass from its source. Both windfall and picking draw on this reserve. */
export function harvestTreeBranch(world: World, id: string, kg: number): boolean {
  if (!Number.isFinite(kg) || kg <= 0) return false
  const tree = forestView(world).byId.get(id)
  if (!tree) return false
  const available = availableBranchKg(world, tree)
  if (kg > available) return false
  const harvests = world.treeHarvests ??= []
  const capacity = treeBranchCapacity(tree)
  const removedKg = Math.min(capacity, capacity - available + kg)
  const prior = harvestRecord(world, id)
  if (prior) { prior.at = world.elapsedSeconds; prior.removedKg = removedKg }
  else harvests.push({ treeId: id, at: world.elapsedSeconds, removedKg })
  return true
}

export function plantTree(world: World, point: Position, species: TreeSpecies, size: TreeSize): { id?: string; message: string } {
  if (!Object.hasOwn(treeSpeciesNames, species) || !Object.hasOwn(treeSizeNames, size)) return { message: 'Espèce ou taille d’arbre inconnue.' }
  const { x, y } = point
  if (!(x >= 0 && x < world.width && y >= 0 && y < world.height)) return { message: 'Choisissez un emplacement sur une île.' }
  const cell = rootCell(world, point), tile = world.tiles[cell]
  if (!isExposedGround(world, cell) || (tile.biome !== 'grass' && tile.biome !== 'forest') || isBurned(world, cell)) {
    return { message: 'Choisissez de l’herbe ou un sol forestier intact pour les racines.' }
  }
  if (rootedTreesAt(world, cell).length) return { message: 'Un arbre occupe déjà cet emplacement.' }
  const trees = world.plantedTrees ??= []
  const serial = nextSerial(trees, 'tree-divine-')
  if (!Number.isSafeInteger(serial)) return { message: 'Aucun nouvel identifiant d’arbre disponible.' }
  const id = `tree-divine-${serial}`
  trees.push({ id, x, y, species, size, plantedAt: world.elapsedSeconds })
  return { id, message: `Le joueur a fait apparaître un arbre (${treeSpeciesNames[species].toLocaleLowerCase('fr-FR')}, ${treeSizeNames[size].toLocaleLowerCase('fr-FR')}).` }
}

function treeLabel(tree: ForestTree): string {
  const serial = tree.id.slice(tree.id.lastIndexOf('-') + 1)
  const source = tree.origin === 'divine' ? 'introduit ' : tree.parentIds ? 'issu de semis ' : ''
  return `${treeSpeciesNames[tree.species]} ${source}n°${serial}`
}

export interface TreeDetails extends Position {
  woodcut?: Readonly<TreeWoodcut>
  id: string
  species: TreeSpecies
  label: string
  generation: number
  parentIds: [string, string] | null
  children: string[]
  stage: 'sapling' | 'adult' | 'dead'
  size: TreeSize
  origin: ForestTree['origin']
  appearedAt: number | null
  crownWidth: number
  branchMass: number
  logs: string[]
}

export function inspectTree(world: World, id: string): TreeDetails | undefined {
  const { byId } = forestView(world)
  const tree = byId.get(id)
  if (!tree) return
  const labelOf = (treeId: string) => {
    const relative = byId.get(treeId)
    return relative ? treeLabel(relative) : treeId
  }
  const children = (world.forestRecruits ?? []).filter(child => child.parentIds.includes(id))
  const traces: { at: number; text: string }[] = []
  for (const { fromId, toId, at } of world.forestPollen ?? []) {
    if (fromId === id) traces.push({ at, text: `A fourni du pollen à ${labelOf(toId)}.` })
    if (toId === id) traces.push({ at, text: `A reçu du pollen de ${labelOf(fromId)}.` })
  }
  for (const { fromId, toId, at } of world.forestStress ?? []) {
    if (fromId === id) traces.push({ at, text: `A émis un signal de stress reçu par ${labelOf(toId)}.` })
    if (toId === id) {
      const source = labelOf(fromId)
      const text = world.elapsedSeconds < at + stressDuration ?
        `Floraison suspendue après le signal de stress de ${source}.` : `A reçu un signal de stress de ${source}.`
      traces.push({ at, text })
    }
  }
  const logs = traces.sort((a, b) => a.at - b.at).map(trace => trace.text)
  const stage = !treeAlive(world, tree) ? 'dead' : tree.size === 'sapling' ? 'sapling' : 'adult'
  const cut = woodcutState(world, id)
  return { id, ...(cut && { woodcut: { ...cut } }), species: tree.species, label: treeLabel(tree), x: tree.x, y: tree.y, generation: tree.generation,
    size: tree.size, origin: tree.origin, appearedAt: tree.bornAt, crownWidth: tree.width, branchMass: availableBranchKg(world, tree),
    parentIds: tree.parentIds ? [...tree.parentIds] : null, children: children.map(child => child.id), stage, logs }
}

function fertileGround(world: World, origin: ForestTree, spot: Position): boolean {
  if (spot.x < 0 || spot.y < 0 || spot.x >= world.width || spot.y >= world.height) return false
  const cell = rootCell(world, spot), tile = world.tiles[cell]
  const island = world.tiles[rootCell(world, origin)].island
  if ((tile.biome !== 'forest' && tile.biome !== 'grass') || isBurned(world, cell) || !isExposedGround(world, cell)) return false
  return traversableFraction(world, origin, spot, ground => ground.island === island && !ground.freshwater &&
    ground.biome !== 'deep_water' && ground.biome !== 'shallow_water') === 1
}

function continuousLand(world: World, from: ForestTree, to: ForestTree): boolean {
  const island = world.tiles[rootCell(world, from)].island
  return traversableFraction(world, from, to, tile => tile.island === island && !tile.freshwater &&
    tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') === 1
}

/** Model a brief stress cue at the instant a fire reaches a tree's root cell. */
export function releaseTreeStress(world: World, cell: number): void {
  const { roots, trees } = forestView(world)
  for (const source of roots.get(cell) ?? []) {
    if (woodcutState(world, source.id)?.fallenAt !== undefined) continue
    let nearest: ForestTree | undefined
    let bestDistance = stressRange ** 2
    for (const peer of trees) {
      if (source.species !== peer.species || !treeAlive(world, peer)) continue
      const squared = (source.x - peer.x) ** 2 + (source.y - peer.y) ** 2
      if (squared <= bestDistance && continuousLand(world, source, peer)) {
        nearest = peer
        bestDistance = squared
      }
    }
    if (!nearest) continue
    const signals = world.forestStress ??= []
    const previous = signals.findIndex(signal => signal.toId === nearest.id)
    if (previous >= 0) signals.splice(previous, 1)
    if (signals.length >= 24) {
      // Protect ongoing stress responses when a fire reaches many trees at once.
      if (signals[0].at + stressDuration > world.elapsedSeconds) continue
      signals.shift()
    }
    signals.push({ fromId: source.id, toId: nearest.id, at: world.elapsedSeconds })
  }
}

/** Living roots compete for space. A dead trunk still physically occupies its own cell. */
function hasRootSpace(world: World, spot: Position): boolean {
  const view = forestView(world)
  const cell = rootCell(world, spot)
  if (view.roots.has(cell)) return false
  const island = world.tiles[cell].island
  for (let y = Math.max(0, Math.floor(spot.y - rootSpacing)); y <= Math.min(world.height - 1, Math.floor(spot.y + rootSpacing)); y++) {
    for (let x = Math.max(0, Math.floor(spot.x - rootSpacing)); x <= Math.min(world.width - 1, Math.floor(spot.x + rootSpacing)); x++) {
      const nearbyCell = y * world.width + x
      if (world.tiles[nearbyCell].island !== island) continue
      const roots = view.roots.get(nearbyCell)
      if (roots?.some(tree => treeAlive(world, tree) && Math.hypot(tree.x - spot.x, tree.y - spot.y) < rootSpacing)) return false
    }
  }
  return true
}

function pollinateIsland(world: World, adults: ForestTree[], random: () => number, cycle: number, at: number, emit?: WorldEventSink): void {
  if (adults.length < 2) return
  const start = Math.floor(random() * adults.length)
  for (let offset = 0; offset < adults.length; offset++) {
    const donor = adults[(start + offset) % adults.length]
    const neighbours = adults.filter(peer => peer !== donor && peer.species === donor.species &&
      Math.hypot(peer.x - donor.x, peer.y - donor.y) <= pollenRange && continuousLand(world, donor, peer))
    if (!neighbours.length) continue
    const recipient = neighbours[Math.floor(random() * neighbours.length)]
    const pollen = world.forestPollen ??= []
    pollen.push({ fromId: donor.id, toId: recipient.id, at })
    if (pollen.length > 12) pollen.splice(0, pollen.length - 12)
    emit?.({ kind: 'transmission', from: { x: donor.x, y: donor.y }, to: { x: recipient.x, y: recipient.y } })

    for (let trial = 0; trial < 12; trial++) {
      const angle = random() * Math.PI * 2, reach = 2 + random() * 3
      const spot = { x: recipient.x + Math.cos(angle) * reach, y: recipient.y + Math.sin(angle) * reach }
      if (!fertileGround(world, recipient, spot) || !hasRootSpace(world, spot)) continue
      const recruits = world.forestRecruits ??= []
      const serial = nextSerial(recruits, 'tree-young-', cycle + 1)
      if (!Number.isSafeInteger(serial)) return
      recruits.push({ ...spot, id: `tree-young-${serial}`, species: recipient.species,
        generation: Math.max(recipient.generation, donor.generation) + 1, bornAt: at, parentIds: [recipient.id, donor.id] })
      recordIslandEvent(world, 'nature', `Un jeune ${treeSpeciesNames[recipient.species].toLocaleLowerCase('fr-FR')} a germé après la pollinisation de ${treeLabel(recipient)} par ${treeLabel(donor)}.`)
      break
    }
    return
  }
}

function spring(world: World, cycle: number, at: number, emit?: WorldEventSink): void {
  const stressed = new Set((world.forestStress ?? []).filter(signal => at < signal.at + stressDuration).map(signal => signal.toId))
  const adults: Record<IslandId, ForestTree[]> = { main: [], northwest: [], southeast: [] }
  for (const tree of forestTrees(world)) {
    const island = world.tiles[rootCell(world, tree)]?.island
    if (island && !stressed.has(tree.id) && hasMatureCrown(world, tree, at)) adults[island].push(tree)
  }
  const islands = ['main', 'northwest', 'southeast'] as const
  for (const [index, island] of islands.entries()) {
    // Each island's pollen draw is repeatable and independent of trees on other islands.
    const random = new SeededRandom(world.seed ^ Math.imul(cycle + 1, 0x85ebca6b) ^ Math.imul(index, 0x9e3779b1)).next
    pollinateIsland(world, adults[island], random, cycle, at, emit)
  }
}

const checkedLegacyRoots = new WeakSet<World>()

function freezeLegacySnags(world: World): void {
  if (checkedLegacyRoots.has(world)) return
  checkedLegacyRoots.add(world)
  // Older saves kept the burned soil but did not date the death of individual seedlings.
  // Freeze their current silhouette on the first resumed tick; detached wood is never invented.
  for (const tree of world.forestRecruits ?? []) {
    const cell = rootCell(world, tree)
    if (tree.stoppedAt === undefined && (world.tiles[cell].freshwater || isBurned(world, cell))) {
      tree.stoppedAt = world.elapsedSeconds
      const view = forests.get(world)
      if (view) view.nextGrowth = -Infinity
    }
  }
}

/** One wind-pollination opportunity per island in midspring, independent of display, speed and frame grouping. */
export function updateForest(world: World, dt: number, emit?: WorldEventSink): void {
  if (!(dt > 0) || !Number.isFinite(dt)) return
  freezeLegacySnags(world)
  const midspring = 1 / 8
  const cycleAt = (time: number) => Math.floor(seasonalYearsAt(world, time) - midspring)
  const last = cycleAt(world.elapsedSeconds + dt)
  for (let cycle = cycleAt(world.elapsedSeconds) + 1; cycle <= last; cycle++) {
    spring(world, cycle, elapsedAtSeasonalYear(world, cycle + midspring), emit)
  }
}
