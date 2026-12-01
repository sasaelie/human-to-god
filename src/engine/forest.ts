import type { Biome, ForestRecruit, Position, TreeSpecies, World, WorldEventSink } from '../types/simulation'
import { SEASON_SECONDS } from './climate'
import { isBurned } from './burnScars'
import { recordIslandEvent } from './islandJournal'
import { SeededRandom } from './random'
import { traversableFraction } from './terrainMovement'

interface Shape extends Position { width: number; height: number }
export interface ForestTree extends Shape {
  id: string
  species: TreeSpecies
  model: TreeSpecies
  parentIds: [string, string] | null
  generation: number
  bornAt: number | null
}
export type LandscapeMark = ForestTree | (Shape & { model: 'grass' | 'boulders' | 'ridge' })

const year = 4 * SEASON_SECONDS
const maturity = 2 * year
const maxRecruits = 24
const pollenRange = 12
const stressRange = 8
const stressDuration = 18
const speciesNames = { oak: 'Chêne', alder: 'Aulne' } as const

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
    marks.push({ model, species: model, id: `tree-${++serial}`, generation: 1, parentIds: null, bornAt: null,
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

function forestView(world: World): ForestView {
  let view = forests.get(world)
  if (!view || view.terrain !== world.tiles) {
    view = { terrain: world.tiles, original: founderMarks(world), recruitCount: -1, time: 0,
      nextGrowth: Infinity, revision: 0, marks: [], trees: [], roots: new Map(), byId: new Map() }
    forests.set(world, view)
  }
  const recruits = world.forestRecruits
  const count = recruits?.length ?? 0
  if (view.source === recruits && view.recruitCount === count &&
      world.elapsedSeconds >= view.time && world.elapsedSeconds < view.nextGrowth) return view

  view.source = recruits
  view.recruitCount = count
  view.time = world.elapsedSeconds
  view.nextGrowth = Infinity
  view.revision++
  const marks = [...view.original]
  for (const tree of recruits ?? []) {
    const matureAt = tree.bornAt + maturity
    const young = world.elapsedSeconds < matureAt
    if (young) view.nextGrowth = Math.min(view.nextGrowth, matureAt)
    const size = young ? 1.8 : 3.45
    marks.push({ ...tree, model: tree.species, width: size, height: size })
  }
  if (count) marks.sort((a, b) => a.y - b.y)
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
function alive(world: World, tree: ForestTree): boolean {
  const cell = rootCell(world, tree)
  return !!world.tiles[cell]?.island && !world.tiles[cell].freshwater && !isBurned(world, cell)
}
export function hasMatureCrown(world: World, tree: ForestTree): boolean {
  return (tree.bornAt === null || world.elapsedSeconds >= tree.bornAt + maturity) && alive(world, tree)
}
function treeLabel(tree: ForestTree): string {
  const serial = tree.id.slice(tree.id.lastIndexOf('-') + 1)
  return `${speciesNames[tree.species]} ${tree.parentIds ? 'issu de semis ' : ''}n°${serial}`
}

export interface TreeDetails extends Position {
  id: string
  species: TreeSpecies
  label: string
  generation: number
  parentIds: [string, string] | null
  children: string[]
  stage: 'sapling' | 'adult' | 'dead'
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
  const stage = !alive(world, tree) ? 'dead' : tree.bornAt !== null && world.elapsedSeconds < tree.bornAt + maturity ? 'sapling' : 'adult'
  return { id, species: tree.species, label: treeLabel(tree), x: tree.x, y: tree.y, generation: tree.generation,
    parentIds: tree.parentIds ? [...tree.parentIds] : null, children: children.map(child => child.id), stage, logs }
}

function fertileGround(world: World, origin: ForestTree, spot: Position): boolean {
  if (spot.x < 0 || spot.y < 0 || spot.x >= world.width || spot.y >= world.height) return false
  const cell = rootCell(world, spot), tile = world.tiles[cell]
  const island = world.tiles[rootCell(world, origin)].island
  if ((tile.biome !== 'forest' && tile.biome !== 'grass') || isBurned(world, cell)) return false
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
    let nearest: ForestTree | undefined
    let bestDistance = stressRange ** 2
    for (const peer of trees) {
      if (source.species !== peer.species || !alive(world, peer)) continue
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

function spring(world: World, cycle: number, at: number, emit?: WorldEventSink): void {
  const trees = forestTrees(world)
  const stressed = new Set((world.forestStress ?? []).filter(signal => at < signal.at + stressDuration).map(signal => signal.toId))
  const adults = trees.filter(tree => !stressed.has(tree.id) && alive(world, tree) && (tree.bornAt === null || at >= tree.bornAt + maturity))
  if (adults.length < 2) return
  const random = new SeededRandom(world.seed ^ Math.imul(cycle + 1, 0x85ebca6b)).next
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

    if ((world.forestRecruits?.length ?? 0) >= maxRecruits) return
    for (let trial = 0; trial < 12; trial++) {
      const angle = random() * Math.PI * 2, reach = 2 + random() * 3
      const spot = { x: recipient.x + Math.cos(angle) * reach, y: recipient.y + Math.sin(angle) * reach }
      if (!fertileGround(world, recipient, spot) || trees.some(tree => Math.hypot(tree.x - spot.x, tree.y - spot.y) < 1.8)) continue
      const recruits = world.forestRecruits ??= []
      const id = `tree-young-${cycle + 1}`
      recruits.push({ ...spot, id, species: recipient.species, generation: Math.max(recipient.generation, donor.generation) + 1,
        bornAt: at, parentIds: [recipient.id, donor.id] })
      recordIslandEvent(world, 'nature', `Un jeune ${speciesNames[recipient.species].toLocaleLowerCase('fr-FR')} a germé après la pollinisation de ${treeLabel(recipient)} par ${treeLabel(donor)}.`)
      break
    }
    return
  }
}

/** One wind-pollination opportunity in midspring, independent of display, speed and frame grouping. */
export function updateForest(world: World, dt: number, emit?: WorldEventSink): void {
  if (!(dt > 0) || !Number.isFinite(dt)) return
  const offset = SEASON_SECONDS / 2
  const cycleAt = (time: number) => Math.floor((time - offset + 1e-8) / year)
  const last = cycleAt(world.elapsedSeconds + dt)
  for (let cycle = cycleAt(world.elapsedSeconds) + 1; cycle <= last; cycle++) {
    spring(world, cycle, cycle * year + offset, emit)
  }
}
