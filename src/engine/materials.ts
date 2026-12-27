import { functionalImplement, implementNames } from './implementUse'
import { FRESH_DECAY_LIMIT } from './organicDecay'
import type { MaterialAction, MaterialKind, MaterialObject, MaterialOpportunity, MaterialOutcome, PickupTrial } from '../types/materials'
import type { Animal, Human, IslandId, Position, Remains, Resource, World } from '../types/simulation'
import { isBurned } from './burnScars'
import { climateOf, supportsFiberGrowth } from './climate'
import { elapsedAtSeasonalYear, seasonalYearsAt } from './time'
import { cellAt } from './disasterTerrain'
import { isExposedGround } from './groundSurface'
import { BONES_DECAY_START } from './constants'
import { liftingCapacity } from './humanLife'
import { forestTrees, hasMatureCrown, harvestTreeBranch, nearbyTreeBranches, treeBranchSource, type ForestTree } from './forest'
import { availableShrubFiber, harvestShrubFiber } from './systems/resourceSystem'
import { SeededRandom } from './random'
import { traversableFraction } from './terrainMovement'
import { canSeeAcrossRelief } from './sight'

const islandIds = ['main', 'northwest', 'southeast'] as const
export const MATERIAL_PART_LIMIT = 6
export const MATERIAL_HAND_LIMIT = 2
export const MAX_PART_MASS = 50
export const boneYields = { rabbit: 3, deer: 12, wolf: 8, ibex: 10, beaver: 5, fox: 6, human: 10 } as const satisfies Record<Remains['species'], number>
export const boneMassKg = { rabbit: 0.012, deer: 0.28, wolf: 0.11, ibex: 0.20, beaver: 0.06, fox: 0.05, human: 0.20 } as const
export const hideMassKg = { rabbit: 0.18, deer: 1.4, wolf: 0.83, ibex: 1.0, beaver: 0.45, fox: 0.36 } as const
export const materialNames = {
  stone: 'pierre', branch: 'branche', fiber: 'fibre végétale', bone: 'os',
  salt: 'sel', charcoal: 'charbon de bois', clay: 'argile', mineral: 'minéral', hide: 'peau', meat: 'viande',
} as const satisfies Record<MaterialKind, string>

// Relative mechanical properties on a game scale, not Mohs values or anatomical bone counts.
export const materialProperties = {
  stone:    { hardness: 0.88, roughness: 0.84, flexibility: 0.01, mass: 0.75 },
  branch:   { hardness: 0.35, roughness: 0.39, flexibility: 0.24, mass: 0.45 },
  fiber:    { hardness: 0.10, roughness: 0.24, flexibility: 0.98, mass: 0.09 },
  bone:     { hardness: 0.55, roughness: 0.37, flexibility: 0.10, mass: 0.18 },
  salt:     { hardness: 0.24, roughness: 0.54, flexibility: 0.00, mass: 0.04 },
  charcoal: { hardness: 0.15, roughness: 0.30, flexibility: 0.02, mass: 0.14 },
  clay:     { hardness: 0.16, roughness: 0.12, flexibility: 0.10, mass: 0.38 },
  mineral:  { hardness: 0.79, roughness: 0.69, flexibility: 0.01, mass: 0.30 },
  meat:     { hardness: 0.06, roughness: 0.10, flexibility: 0.24, mass: 0.30 },
  hide:     { hardness: 0.22, roughness: 0.22, flexibility: 0.84, mass: 0.65 },
} as const satisfies Record<MaterialKind, { hardness: number; roughness: number; flexibility: number; mass: number }>

export function materialMass(object: Pick<MaterialObject, 'parts'>): number {
  return object.parts.reduce((sum, part) => sum + part.mass, 0)
}

export function mainMaterial(object: Pick<MaterialObject, 'parts'>): MaterialKind {
  return object.parts.reduce((largest, part) => part.mass > largest.mass ? part : largest).kind
}

export function materialLabel(object: MaterialObject): string {
  if (object.implement) return implementNames[object.implement.kind] + (functionalImplement(object) ? '' : ' (usé)')
  if (object.location.tool === 'basket') return 'panier en fibres'
  if (object.location.tool === 'barkGuard') return 'brassard d’écorce'
  return object.parts.map(part => {
    if (part.fireStone) return 'pierre à feu'
    if (part.kind === 'branch' && part.woodForm === 'billet') return part.lit ? 'bois débité enflammé' : 'bois débité'
    if (part.lit) return 'branche enflammée'
    if (part.kind === 'meat') {
      if ((part.decay ?? 0) >= FRESH_DECAY_LIMIT) return 'viande avariée'
      if ((part.cooked ?? 0) >= 1) return 'viande cuite'
      return (part.cooked ?? 0) > 0 ? 'viande partiellement cuite' : 'viande crue'
    }
    return part.fragmentOf ? `fragment de ${materialNames[part.kind]}` : materialNames[part.kind]
  }).join(' + ')
}

export function carriedObjects(world: World, humanId: string): MaterialObject[] {
  return world.objects?.filter(object => object.location.kind === 'carried' && object.location.humanId === humanId) ?? []
}

export function materialPosition(world: World, object: MaterialObject): Position | undefined {
  const { location } = object
  const place = location.kind === 'ground' ? location : world.humans.find(human => human.id === location.humanId)
  return place && { x: place.x, y: place.y }
}

const boneRevisions = new WeakMap<World, number>()
export function skeletalRevision(world: World): number { return boneRevisions.get(world) ?? 0 }

export function availableBones(body: Remains): number {
  return body.decay < BONES_DECAY_START ? 0 : Math.max(0, boneYields[body.species] - (body.bonesTaken ?? 0))
}

export function depositMaterial(world: World, kind: MaterialKind, point: Position, mass: number = materialProperties[kind].mass,
  sourceId?: string, debit?: () => boolean): MaterialObject | undefined {
  if (!(point.x >= 0 && point.x < world.width && point.y >= 0 && point.y < world.height && mass > 0 && mass <= MAX_PART_MASS)) return
  const objects = world.objects ?? []
  let serial = world.nextObjectId
  if (serial === undefined) {
    serial = 1
    for (const object of objects) for (const part of object.parts) {
      const used = Number(part.id.replace(/^object-/, ''))
      if (Number.isSafeInteger(used)) serial = Math.max(serial, used + 1)
    }
  }
  if (!Number.isSafeInteger(serial + 1)) return
  const id = `object-${serial}`
  const part = sourceId ? { id, kind, mass, sourceId } : { id, kind, mass }
  const object: MaterialObject = { id, parts: [part], location: { kind: 'ground', x: point.x, y: point.y },
    wetness: 0, abrasion: 0 }
  if (debit && !debit()) return
  if (!world.objects) { world.objects = objects; world.materialStockPending = true }
  objects.push(object)
  world.nextObjectId = serial + 1
  return object
}

/** Give a finite, pre-existing subset of the native stone stock a distinct property. */
export function initializeFireStones(world: World): void {
  if (world.fireStonesSeeded || !world.objects || world.materialStockPending) return
  const counts = new Map<IslandId, number>()
  for (const object of world.objects) {
    if (object.implement) continue
    for (const part of object.parts) {
      if (part.kind !== 'stone' || !part.sourceId?.startsWith('terrain-')) continue
      const cell = Number(part.sourceId.slice(8))
      const island = world.tiles[cell]?.island
      if (!island) continue
      const count = counts.get(island) ?? 0
      if (count >= (island === 'main' ? 8 : 3)) continue
      part.fireStone = true
      counts.set(island, count + 1)
    }
  }
  world.fireStonesSeeded = true
}

/** Reconstruct one initial stock for each island without consuming an ecological random draw. */
export function initializeMaterials(world: World): void {
  if (world.objects !== undefined && !world.materialStockPending) return
  // Rebuilding the initial stock also restores the mineral properties of its stones.
  delete world.fireStonesSeeded
  world.objects ??= []
  delete world.materialStockPending
  // Only natural islet streams create river tiles. A player can add isolated springs to an older map.
  const surveyIsletStreams = world.tiles.some(tile => tile.island !== null && tile.island !== 'main' && tile.freshwater === 'river')
  const random = new SeededRandom(world.seed ^ 0x78a2dc35).next
  type Sample = { seen: number; sites: { x: number; y: number; sourceId?: string }[] }
  const groups = new Map<string, Sample>()
  function sample(island: IslandId, kind: 'stone' | 'branch' | 'fiber', spot: Position, sourceId?: string) {
    const key = `${island}:${kind}`
    let group = groups.get(key)
    if (!group) { group = { seen: 0, sites: [] }; groups.set(key, group) }
    const index = Math.floor(random() * ++group.seen)
    const cap = island === 'main' ? 28 : 5
    const site = { x: spot.x, y: spot.y, sourceId }
    if (group.sites.length < cap) group.sites.push(site)
    else if (index < cap) group.sites[index] = site
  }
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i]
    if (!tile.island || isBurned(world, i)) continue
    if (tile.freshwater) {
      // Count this survey site to keep the seeded stock on the main island stable.
      if (surveyIsletStreams && tile.island !== 'main') random()
      continue
    }
    const point = { x: i % world.width + 0.5, y: Math.floor(i / world.width) + 0.5 }
    if (tile.biome === 'rock' || tile.biome === 'sand') sample(tile.island, 'stone', point, `terrain-${i}`)
    if (tile.biome === 'grass' || tile.biome === 'forest') sample(tile.island, 'fiber', point, `terrain-${i}`)
  }
  for (const tree of forestTrees(world)) {
    if (!hasMatureCrown(world, tree)) {
      const root = world.tiles[Math.floor(tree.y) * world.width + Math.floor(tree.x)]
      if (surveyIsletStreams && root?.island && root.island !== 'main' && root.freshwater && tree.origin === 'wild') random()
      continue
    }
    const island = world.tiles[Math.floor(tree.y) * world.width + Math.floor(tree.x)].island
    if (island) sample(island, 'branch', tree, tree.id)
  }
  for (const island of islandIds) {
    for (const kind of ['stone', 'branch', 'fiber'] as const) {
      for (const site of groups.get(`${island}:${kind}`)?.sites ?? []) {
        const mass = Math.round(materialProperties[kind].mass * (0.65 + 0.70 * random()) * 1000) / 1000
        const source = site.sourceId
        const debit = kind === 'branch' && source ? () => harvestTreeBranch(world, source, mass) : undefined
        depositMaterial(world, kind, site, mass, site.sourceId, debit)
      }
    }
  }
  initializeFireStones(world)
  for (const human of world.humans) if (human.hide) equipNewHide(world, human, human.hide)
}

// Underlying terrain is stable. Water, scars and seasonal climate are checked at the actual site.
const fiberHabitats = new WeakMap<World['tiles'], Record<IslandId, number[]>>()
function fiberCellsByIsland(world: World): Record<IslandId, number[]> {
  const cached = fiberHabitats.get(world.tiles)
  if (cached) return cached
  const cells: Record<IslandId, number[]> = { main: [], northwest: [], southeast: [] }
  for (let cell = 0; cell < world.tiles.length; cell++) {
    const tile = world.tiles[cell]
    if (tile.island && (tile.biome === 'grass' || tile.biome === 'forest')) cells[tile.island].push(cell)
  }
  fiberHabitats.set(world.tiles, cells)
  return cells
}

const looseLimitPerIsland = 64
type RenewingStock = { branch: Position[]; fiber: Position[] }
function looseStocks(world: World): Record<IslandId, RenewingStock> {
  const stocks: Record<IslandId, RenewingStock> = {
    main: { branch: [], fiber: [] }, northwest: { branch: [], fiber: [] }, southeast: { branch: [], fiber: [] },
  }
  for (const { parts, location } of world.objects ?? []) {
    if (location.kind !== 'ground' || parts.length !== 1) continue
    const kind = parts[0].kind
    if (kind !== 'branch' && kind !== 'fiber') continue
    const island = world.tiles[cellAt(world, location)]?.island
    if (island && stocks[island][kind].length < looseLimitPerIsland) stocks[island][kind].push(location)
  }
  return stocks
}

const nearbyStock = (stock: Position[], point: Position) =>
  stock.some(other => (other.x - point.x) ** 2 + (other.y - point.y) ** 2 < 2.25)

// A seeded starting point and evenly spaced trials cover different parts of the island without replacement.
function trySites<T>(sites: readonly T[], draw: number, produce: (site: T) => boolean): void {
  if (!sites.length) return
  const trials = Math.min(24, sites.length)
  const start = Math.floor(draw * sites.length)
  for (let trial = 0; trial < trials; trial++) {
    const index = (start + Math.floor(trial * sites.length / trials)) % sites.length
    if (produce(sites[index])) return
  }
}

/** Windfall and plant growth draw on local habitat once per island and seasonal pulse. */
export function updateMaterialGrowth(world: World, seconds: number): void {
  if (!world.objects || !(seconds > 0) || !Number.isFinite(seconds)) return
  const pulseAt = (at: number) => Math.floor(seasonalYearsAt(world, at) * 4 - 0.5)
  const first = pulseAt(world.elapsedSeconds) + 1, last = pulseAt(world.elapsedSeconds + seconds)
  for (let season = first; season <= last; season++) {
    const time = elapsedAtSeasonalYear(world, (season + 0.5) / 4)
    const climate = climateOf(world, time)
    const windfall = climate.windKph >= 25
    const growth = climate.season === 'spring' || climate.season === 'summer'
    if (!windfall && !growth) continue
    const stock = looseStocks(world)
    const fiberCells = growth ? fiberCellsByIsland(world) : undefined
    const trees: Record<IslandId, ForestTree[]> = { main: [], northwest: [], southeast: [] }
    if (windfall) {
      for (const tree of forestTrees(world)) {
        const island = world.tiles[cellAt(world, tree)]?.island
        if (island) trees[island].push(tree)
      }
    }
    const random = new SeededRandom(world.seed ^ Math.imul(season + 1, 0x10ee3a5b)).next
    for (const island of islandIds) {
      // Always reserve both draws, even on a barren or saturated island.
      const treeDraw = random(), fiberDraw = random()
      const local = stock[island]
      if (windfall && local.branch.length < looseLimitPerIsland) {
        trySites(trees[island], treeDraw, tree => {
          if (!hasMatureCrown(world, tree) || !isExposedGround(world, cellAt(world, tree)) || nearbyStock(local.branch, tree)) return false
          const mass = materialProperties.branch.mass
          return !!depositMaterial(world, 'branch', tree, mass, tree.id, () => harvestTreeBranch(world, tree.id, mass))
        })
      }
      if (fiberCells && local.fiber.length < looseLimitPerIsland) {
        trySites(fiberCells[island], fiberDraw, cell => {
          if (!isExposedGround(world, cell) || isBurned(world, cell) || !supportsFiberGrowth(world, cell, climate)) return false
          const spot = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
          if (nearbyStock(local.fiber, spot)) return false
          return !!depositMaterial(world, 'fiber', spot, undefined, `terrain-${cell}`)
        })
      }
    }
  }
}

export const materialReach = 1.65
const reachSquared = materialReach ** 2
function withinReach(world: World, human: Human, point: Position): boolean {
  return (human.x - point.x) ** 2 + (human.y - point.y) ** 2 <= reachSquared &&
    isExposedGround(world, cellAt(world, point)) && traversableFraction(world, human, point) === 1 && canSeeAcrossRelief(world, human, point)
}

function isHeld(object: MaterialObject, human: Human): boolean {
  return object.location.kind === 'carried' && object.location.humanId === human.id
}

function worn(object: MaterialObject): boolean {
  return object.location.kind === 'carried' && object.location.worn === true
}

export function wearableSpecies(object: MaterialObject): Animal['species'] | undefined {
  const first = object.parts[0]
  return object.parts.length === 1 && first.kind === 'hide' && !first.fragmentOf ? first.species : undefined
}

/** Bridges the existing clothing slot and a single new or historical skin. No fictitious source on migration. */
export function equipNewHide(world: World, human: Human, species: Animal['species'], sourceId?: string): MaterialObject | undefined {
  const existing = carriedObjects(world, human.id).find(worn)
  if (existing) return !sourceId && wearableSpecies(existing) === species ? existing : undefined
  const object = depositMaterial(world, 'hide', human, hideMassKg[species], sourceId)
  if (!object) return
  object.parts[0].species = species
  object.location = { kind: 'carried', humanId: human.id, worn: true }
  human.hide = species
  return object
}

/** Older saves record the finished tool and basket contents but no physical constituent. */
function materializeEquippedTool(world: World, human: Human, tool: 'basket' | 'barkGuard'): MaterialObject | undefined {
  if (!human[tool]) return
  const existing = carriedObjects(world, human.id).find(object => object.location.tool === tool)
  if (existing) return existing
  const material = tool === 'basket' ? 'fiber' : 'branch'
  const historical = depositMaterial(world, material, human)
  if (historical) historical.location = { kind: 'carried', humanId: human.id, tool }
  return historical
}

function releaseMaterial(human: Human, object: MaterialObject): void {
  const tool = object.location.tool
  const ground: MaterialObject['location'] = { kind: 'ground', x: human.x, y: human.y }
  if (tool) {
    ground.tool = tool
    if (tool === 'basket') {
      if (human.basket?.berry) ground.berry = human.basket.berry
      delete human.basket
    } else delete human.barkGuard
  }
  if (worn(object)) delete human.hide
  object.location = ground
}

/** Burning and charring leave the same constituent, without its former use as equipment. */
export function turnWoodToCharcoal(world: World, object: MaterialObject, part: MaterialObject['parts'][number], mass: number): void {
  if (object.location.kind === 'carried' && (object.location.tool === 'barkGuard' || object.implement)) {
    const carrierId = object.location.humanId
    const carrier = world.humans.find(human => human.id === carrierId)
    if (carrier) {
      releaseMaterial(carrier, object)
      if (object.parts.length > 1) shelterIndices.delete(world)
    }
  }
  if (object.location.tool === 'barkGuard') delete object.location.tool
  delete object.implement
  delete part.lit
  delete part.woodForm
  delete part.heatExposure
  part.kind = 'charcoal'
  world.emittedMatterKg = (world.emittedMatterKg ?? 0) + (part.mass - mass)
  part.mass = mass
}

export function dropMaterialsAtDeath(world: World, human: Human): void {
  // A legacy skin may be the first object handled, e.g. a divine strike while paused.
  if (human.hide && !carriedObjects(world, human.id).some(worn)) equipNewHide(world, human, human.hide)
  if (human.basket) materializeEquippedTool(world, human, 'basket')
  if (human.barkGuard) materializeEquippedTool(world, human, 'barkGuard')
  for (const object of carriedObjects(world, human.id)) {
    releaseMaterial(human, object)
    if (object.parts.length > 1) shelterIndices.delete(world)
  }
  delete human.hide
}

/** Splitting a worn piece returns both fragments to the ground with their actual origin and total mass. */
function breakPiece(world: World, human: Human, piece: MaterialObject, fraction: number): void {
  if (!world.objects) return
  const original = piece.parts[0]
  piece.location = { kind: 'ground', x: human.x, y: human.y }
  const firstMass = original.mass * fraction
  // If new fragment identities cannot be issued, the original material still falls.
  if (!(firstMass > 0 && firstMass < original.mass) || !Number.isSafeInteger((world.nextObjectId ?? 1) + 2)) return
  const first = depositMaterial(world, original.kind, human, firstMass, original.sourceId)
  if (!first) return
  const second = depositMaterial(world, original.kind, human, original.mass - firstMass, original.sourceId)
  if (!second) { world.objects.splice(world.objects.indexOf(first), 1); return }
  for (const fragment of [first, second]) {
    fragment.parts[0].fragmentOf = original.id
    if (original.species) fragment.parts[0].species = original.species
    fragment.wetness = piece.wetness
    fragment.abrasion = piece.abrasion
  }
  world.objects.splice(world.objects.indexOf(piece), 1)
}

export function tearWornHide(world: World, human: Human): void {
  if (!human.hide) return
  const skin = carriedObjects(world, human.id).find(worn) ?? equipNewHide(world, human, human.hide)
  delete human.hide
  if (skin) breakPiece(world, human, skin, 0.4)
}

function inHand(object: MaterialObject): boolean {
  return object.location.kind === 'carried' && !object.location.worn && !object.location.tool && !object.implement
}

function bodyMaterial(body: Remains): { kind: 'hide' | 'bone'; mass: number } | undefined {
  if (availableBones(body)) return { kind: 'bone', mass: boneMassKg[body.species] }
  if (body.species !== 'human' && !body.hideTaken && body.decay < BONES_DECAY_START) {
    return { kind: 'hide', mass: hideMassKg[body.species] }
  }
}

function detachMaterial(world: World, human: Human, sourceId: string, free: number, expected?: MaterialKind): MaterialObject | undefined {
  const remove = (kind: MaterialKind, spot: Position, kg: number, debit: () => boolean) =>
    (!expected || expected === kind) && kg <= free && withinReach(world, human, spot) ? depositMaterial(world, kind, spot, kg, sourceId, debit) : undefined
  const body = world.remains?.find(candidate => candidate.sourceId === sourceId)
  if (body) {
    const tissue = bodyMaterial(body)
    if (!tissue) return
    const object = remove(tissue.kind, body, tissue.mass, () => {
      if (tissue.kind === 'hide') body.hideTaken = true
      else body.bonesTaken = (body.bonesTaken ?? 0) + 1
      boneRevisions.set(world, skeletalRevision(world) + 1)
      return true
    })
    if (object && tissue.kind === 'hide' && body.species !== 'human') object.parts[0].species = body.species
    return object
  }
  const shrub = world.resources.find(candidate => candidate.id === sourceId)
  if (shrub) {
    const kg = materialProperties.fiber.mass
    return remove('fiber', shrub, kg, () => harvestShrubFiber(world, shrub, kg))
  }
  const tree = treeBranchSource(world, sourceId)
  if (tree) {
    const kg = materialProperties.branch.mass
    return remove('branch', tree, kg, () => harvestTreeBranch(world, tree.id, kg))
  }
}

const heldMass = (objects: MaterialObject[]) => objects.reduce((total, object) => total + materialMass(object), 0)

/** A small tool kit can be worn while the hands work. Its weight is part of every subsequent lift. */
export function remainingLoad(human: Human, held: MaterialObject[], equipment: MaterialObject[]): number {
  const kitMass = equipment.reduce((total, object) => total + (object.implement ? materialMass(object) : 0), 0)
  return liftingCapacity(human) - heldMass(held) - kitMass
}

export function availableCarryMass(world: World, human: Human, held?: MaterialObject[], equipment?: MaterialObject[]): number {
  const carried = equipment ?? carriedObjects(world, human.id)
  const hands = held ?? carried.filter(inHand)
  return hands.length < MATERIAL_HAND_LIMIT ? remainingLoad(human, hands, carried) : 0
}

export interface MaterialVicinity {
  held: MaterialObject[]
  equipped: MaterialObject[]
  ground: { object: MaterialObject; distance: number }[]
  groundWithinSight?: { object: MaterialObject; distance: number }[]
  looseHides: MaterialObject[]
  looseMeat: MaterialObject[]
}

/** One read of the current positions for the crafting and manipulation senses of this decision. */
export function materialsInReach(world: World, human: Human, sight = 0): MaterialVicinity {
  const result: MaterialVicinity = { held: [], equipped: [], ground: [], looseHides: [], looseMeat: [] }
  if (sight > 0) result.groundWithinSight = []
  const groundWithinSight = result.groundWithinSight
  const sightSquared = sight * sight
  for (const object of world.objects ?? []) {
    if (object.location.kind === 'carried') {
      if (object.location.humanId === human.id) (inHand(object) ? result.held : result.equipped).push(object)
    } else {
      const distance = (human.x - object.location.x) ** 2 + (human.y - object.location.y) ** 2
      if (distance <= reachSquared) result.ground.push({ object, distance })
      if (groundWithinSight && distance <= sightSquared) {
        groundWithinSight.push({ object, distance })
        if (wearableSpecies(object)) result.looseHides.push(object)
        if (object.parts[0]?.kind === 'meat') result.looseMeat.push(object)
      }
    }
  }
  return result
}

/** Both hands have to be available for shaping; the worked piece may already occupy one. */
export function craftMaterialSources(world: World, human: Human, surroundings = materialsInReach(world, human)): { fiber?: MaterialObject; branch?: MaterialObject } {
  const sources: { fiber?: MaterialObject; branch?: MaterialObject } = {}
  if (!world.objects || (human.basket && human.barkGuard)) return sources
  const { held, ground } = surroundings
  if (held.length > 1) return sources
  for (const piece of held.length ? held : ground.map(candidate => candidate.object)) {
    const part = piece.parts[0]
    if (piece.implement || piece.location.tool || piece.parts.length !== 1 || part.fragmentOf || part.lit || (part.kind !== 'fiber' && part.kind !== 'branch') ||
        sources[part.kind] || (part.kind === 'fiber' ? !!human.basket : !!human.barkGuard)) continue
    if (!held.length && (piece.location.kind !== 'ground' || !withinReach(world, human, piece.location))) continue
    // A fibre bundle must be long enough to weave; a branch must have enough bark to wrap.
    if (part.mass < (part.kind === 'fiber' ? 0.055 : 0.25) || part.mass > liftingCapacity(human)) continue
    sources[part.kind] = piece
    if (sources.branch && sources.fiber) break
  }
  return sources
}

export function breakBarkGuard(world: World, human: Human): void {
  const piece = materializeEquippedTool(world, human, 'barkGuard')
  delete human.barkGuard
  if (piece) breakPiece(world, human, piece, 0.45)
}

export const gestureEffort = { take: 0.35, drop: 0, wear: 0.35, detach: 0.35, rub: 0.8, join: 1 } as const satisfies Record<MaterialAction['gesture'], number>

/** Locally visible gestures; no potential reward, future transformation or target behind water is exposed. */
function loosePiece(object: MaterialObject): boolean {
  return object.parts.length === 1 && !object.location.tool && !object.implement && !object.parts[0].woodForm
}

function pairChanges(target: MaterialObject, other: MaterialObject, gesture: 'rub' | 'join'): boolean {
  return gesture === 'join' ? canBind(target, other) : abrasionGain(target, other) > 0
}

export function materialOpportunities(world: World, human: Human, surroundings = materialsInReach(world, human),
  shrubs: readonly Resource[] = world.resources): MaterialOpportunity[] {
  if (!world.objects || human.health <= 0) return []
  type Candidate = { object: MaterialObject; distance: number }
  const { held, ground: local, equipped } = surroundings
  const actions: MaterialOpportunity[] = []
  const finished = new Set(equipped.flatMap(o => o.implement ? [o.implement.kind] : []))
  for (const object of equipped) {
    // Equipped implements have their own slots; an Illuminé keeps a working kit through unrelated experiments.
    if (!object.implement || human.illuminatedAtAge === undefined) actions.push({ gesture: 'drop', targetId: object.id, material: mainMaterial(object) })
  }
  const freeLoad = remainingLoad(human, held, equipped)
  const free = held.length < MATERIAL_HAND_LIMIT ? freeLoad : 0
  const nearby = new Map<MaterialKind, Candidate>(), liftable = new Map<MaterialKind, Candidate>()
  for (const candidate of local) {
    const { object, distance } = candidate
    const kind = mainMaterial(object)
    if (object.implement && functionalImplement(object)) {
      if (!finished.has(object.implement.kind) && materialMass(object) <= freeLoad && object.location.kind === 'ground' &&
          withinReach(world, human, object.location)) actions.push({ gesture: 'take', targetId: object.id, material: kind })
      continue
    }
    const closer = distance < (nearby.get(kind)?.distance ?? Infinity)
    const usable = (!object.location.tool || !human[object.location.tool]) && materialMass(object) <= free && distance < (liftable.get(kind)?.distance ?? Infinity)
    if ((!closer && !usable) || object.location.kind !== 'ground' || !withinReach(world, human, object.location)) continue
    if (closer) nearby.set(kind, candidate)
    if (usable) liftable.set(kind, candidate)
  }
  if (held.length < MATERIAL_HAND_LIMIT) {
    for (const [material, { object }] of liftable) {
      const pickup: MaterialOpportunity = { gesture: 'take', targetId: object.id, material }
      if (human.illuminatedAtAge !== undefined && loosePiece(object)) {
        const possible: PickupTrial[] = []
        const preview = (other: MaterialObject, gesture: 'rub' | 'join') => {
          if (other !== object && loosePiece(other) && pairChanges(object, other, gesture)) {
            possible.push({ gesture, otherId: other.id, otherMaterial: mainMaterial(other) })
          }
        }
        // A binder must be held. A surface can stay on the ground.
        for (const other of held) { preview(other, 'join'); preview(other, 'rub') }
        for (const other of nearby.values()) preview(other.object, 'rub')
        if (possible.length) pickup.afterPickup = possible
      }
      actions.push(pickup)
    }
    const sources = new Map<MaterialKind, { id: string; distance: number }>()
    const add = (kind: MaterialKind, id: string, point: Position, mass: number) => {
      const distance = (human.x - point.x) ** 2 + (human.y - point.y) ** 2
      const previous = sources.get(kind)
      if (mass <= free && (!previous || distance < previous.distance || (distance === previous.distance && id < previous.id)) &&
          withinReach(world, human, point)) {
        sources.set(kind, { id, distance })
      }
    }
    for (const body of world.remains ?? []) {
      if ((human.x - body.x) ** 2 + (human.y - body.y) ** 2 > reachSquared) continue
      const tissue = bodyMaterial(body)
      if (tissue) add(tissue.kind, body.sourceId, body, tissue.mass)
    }
    for (const bush of shrubs) {
      if ((human.x - bush.x) ** 2 + (human.y - bush.y) ** 2 <= reachSquared &&
          availableShrubFiber(world, bush) >= materialProperties.fiber.mass) add('fiber', bush.id, bush, materialProperties.fiber.mass)
    }
    for (const tree of nearbyTreeBranches(world, human.x, human.y, Math.sqrt(reachSquared))) {
      if (tree.availableKg >= materialProperties.branch.mass) add('branch', tree.id, tree, materialProperties.branch.mass)
    }
    for (const [material, source] of sources) actions.push({ gesture: 'detach', targetId: source.id, material })
  }
  for (const target of held) {
    const material = mainMaterial(target)
    actions.push({ gesture: 'drop', targetId: target.id, material })
    if (!human.hide && wearableSpecies(target)) actions.push({ gesture: 'wear', targetId: target.id, material })
    const pair = (other: MaterialObject, gesture: 'rub' | 'join') => {
      if (other.implement) return
      const option: MaterialOpportunity = { gesture, targetId: target.id, otherId: other.id, material, otherMaterial: mainMaterial(other) }
      if (human.illuminatedAtAge !== undefined) {
        option.revealedChange = pairChanges(target, other, gesture)
        if (loosePiece(target) && loosePiece(other)) option.loosePair = true
      }
      actions.push(option)
    }
    for (const other of held) if (other !== target) { pair(other, 'rub'); pair(other, 'join') }
    for (const { object } of nearby.values()) pair(object, 'rub')
  }
  return actions.filter(action => human.energy >= gestureEffort[action.gesture])
}

export type BindingPiece = Pick<MaterialObject, 'parts' | 'wetness'>

export function previewMaterialPickup(option: MaterialOpportunity, ground: readonly { object: MaterialObject }[]): BindingPiece | undefined {
  if (option.gesture === 'take') return ground.find(item => item.object.id === option.targetId && !item.object.implement && !item.object.location.tool)?.object
  if (option.gesture !== 'detach') return
  // The portion that can be detached is estimated from the visible kind, before it is weighed.
  return { parts: [{ kind: option.material, id: option.targetId, mass: materialProperties[option.material].mass }], wetness: 0 }
}

function bindingMass(object: BindingPiece): number {
  return object.parts.reduce((mass, part) => {
    const flexibility = materialProperties[part.kind].flexibility
    if (flexibility < 0.75) return mass
    const pliability = part.kind === 'fiber' ? 0.60 + 0.40 * object.wetness : 1
    return mass + part.mass * flexibility * pliability
  }, 0)
}

export function canBind(target: BindingPiece, other: BindingPiece): boolean {
  return target.parts.length + other.parts.length <= MATERIAL_PART_LIMIT &&
    bindingMass(target) + bindingMass(other) >= 0.04 * (materialMass(target) + materialMass(other))
}

function abrasionGain(target: MaterialObject, other: MaterialObject): number {
  const surface = materialProperties[mainMaterial(other)]
  const cutting = Math.max(0, surface.hardness - materialProperties[mainMaterial(target)].hardness + 0.06)
  return Math.min(1 - target.abrasion, cutting * surface.roughness * (1 - 0.8 * other.abrasion) * 0.24)
}

export function applyMaterialAction(world: World, human: Human, action: MaterialAction): MaterialOutcome | undefined {
  if (!world.objects || human.health <= 0 || !world.humans.includes(human) || !action || typeof action.targetId !== 'string') return
  if (action.gesture === 'rub' || action.gesture === 'join') {
    if (typeof action.otherId !== 'string' || action.targetId === action.otherId) return
  } else if (action.gesture !== 'take' && action.gesture !== 'drop' && action.gesture !== 'wear' && action.gesture !== 'detach') return
  const carried = carriedObjects(world, human.id)
  const held = carried.filter(inHand)
  const freeMass = remainingLoad(human, held, carried)
  const cost = gestureEffort[action.gesture]
  if (human.energy < cost) return
  const target = world.objects.find(object => object.id === action.targetId)
  const material = target ? mainMaterial(target) : 'bone'
  const result: MaterialOutcome = { gesture: action.gesture, material, energySpent: cost, massMoved: 0,
    abrasionGain: 0, joined: false, success: true, message: '' }
  if (action.gesture === 'detach') {
    if (held.length >= MATERIAL_HAND_LIMIT) return
    const piece = detachMaterial(world, human, action.targetId, freeMass, action.material)
    if (!piece) return
    piece.location = { kind: 'carried', humanId: human.id }
    result.material = mainMaterial(piece)
    result.massMoved = materialMass(piece)
    const descriptions: Partial<Record<MaterialKind, string>> = {
      bone: 'un os du squelette', hide: 'la peau de l’animal', fiber: 'des fibres de l’arbuste', branch: 'une branche de l’arbre',
    }
    result.message = `A détaché ${descriptions[result.material]} et porte la matière prélevée.`
  } else if (action.gesture === 'take') {
    if (!target || target.location.kind !== 'ground' || !withinReach(world, human, target.location) ||
        materialMass(target) > freeMass || (!functionalImplement(target) && held.length >= MATERIAL_HAND_LIMIT)) return
    if (functionalImplement(target)) {
      if (carried.some(piece => piece.implement?.kind === target.implement?.kind)) return
    } else delete target.implement
    const { tool, berry } = target.location
    if (tool && human[tool]) return
    if (tool === 'basket') human.basket = berry ? { berry } : {}
    if (tool === 'barkGuard') human.barkGuard = true
    target.location = tool ? { kind: 'carried', humanId: human.id, tool } : { kind: 'carried', humanId: human.id }
    result.massMoved = materialMass(target)
    result.message = `A ramassé un objet (${materialLabel(target)}).`
  } else if (action.gesture === 'drop') {
    if (!target || !isHeld(target, human)) return
    releaseMaterial(human, target)
    result.massMoved = materialMass(target)
    result.message = `A déposé un objet (${materialLabel(target)}) au sol.`
  } else if (action.gesture === 'wear') {
    if (!target || !isHeld(target, human) || human.hide) return
    const species = wearableSpecies(target)
    if (!species) return
    target.location = { kind: 'carried', humanId: human.id, worn: true }
    human.hide = species
    result.massMoved = materialMass(target)
    result.message = 'A passé la peau sur ses épaules.'
  } else if ('otherId' in action) {
    const other = world.objects.find(object => object.id === action.otherId)
    if (!target || !isHeld(target, human) || !inHand(target) || !other || other.implement || target === other) return
    const secondHeld = isHeld(other, human) && inHand(other)
    if (!secondHeld && (other.location.kind !== 'ground' || !withinReach(world, human, other.location))) return
    result.otherMaterial = mainMaterial(other)
    if (action.gesture === 'rub') {
      result.abrasionGain = abrasionGain(target, other)
      const previous = target.abrasion
      target.abrasion += result.abrasionGain
      result.success = result.abrasionGain > 0
      result.message = result.success ? `A lissé la surface (${materialLabel(target)}) par frottement.` : 'A frotté les deux surfaces sans modification visible.'
      if (result.success && material === 'hide') result.message = 'A raclé la surface de la peau.'
      const surfacePart = target.parts.find(part => part.kind === material)
      const fractureAt = material === 'bone' ? 0.55 : material === 'hide' ? 0.8 : undefined
      if (surfacePart && fractureAt !== undefined && previous < fractureAt && target.abrasion >= fractureAt && surfacePart.mass >= 0.01) {
        const released = material === 'bone' ? 0.05 : 0.20
        const offcut = depositMaterial(world, material, human, surfacePart.mass * released, surfacePart.sourceId)
        if (offcut) {
          offcut.parts[0].fragmentOf = surfacePart.id
          if (surfacePart.species) offcut.parts[0].species = surfacePart.species
          surfacePart.mass -= offcut.parts[0].mass
          offcut.wetness = target.wetness
          if (material === 'hide') offcut.abrasion = target.abrasion
          result.message += material === 'bone' ? ' Un éclat osseux est tombé au sol.' : ' Une lanière de peau s’est détachée.'
        }
      }
    } else {
      if (!secondHeld) return
      const total = materialMass(target) + materialMass(other)
      result.joined = canBind(target, other)
      result.success = result.joined
      if (result.joined) {
        target.wetness = (target.wetness * materialMass(target) + other.wetness * materialMass(other)) / total
        target.abrasion = (target.abrasion * materialMass(target) + other.abrasion * materialMass(other)) / total
        target.parts.push(...other.parts)
        world.objects.splice(world.objects.indexOf(other), 1)
      }
      result.message = result.joined ? `A lié des pièces qui tiennent ensemble (${materialLabel(target)}).` : 'A rapproché les pièces, mais elles ne tiennent pas ensemble.'
    }
  }
  if (target && target.parts.length > 1 && (action.gesture === 'drop' || action.gesture === 'take')) shelterIndices.delete(world)
  human.energy -= cost
  return result
}

// Approximate support and rain-facing surface per kilogram on the scale of a sleeping person.
const shelterShape = {
  stone: { support: 0.9, area: 0.02 }, branch: { support: 1.5, area: 0.07 },
  fiber: { support: 0, area: 0.40 }, bone: { support: 1.0, area: 0.04 }, hide: { support: 0, area: 1.65 },
  salt: { support: 0, area: 0 }, charcoal: { support: 0.12, area: 0.03 },
  meat: { support: 0, area: 0 }, clay: { support: 0.08, area: 0.12 }, mineral: { support: 0.8, area: 0.02 },
} satisfies Record<MaterialKind, { support: number; area: number }>

export function supportedArea(parts: readonly { kind: MaterialKind; mass: number }[]): number {
  let support = 0, area = 0
  for (const part of parts) {
    support += shelterShape[part.kind].support * part.mass
    area += shelterShape[part.kind].area * part.mass
  }
  return Math.min(1, area / 1.8, support)
}

interface ShelterIndex {
  objects: MaterialObject[]
  length: number
  byCell: Map<number, MaterialObject[]>
}
const shelterIndices = new WeakMap<World, ShelterIndex>()

/** Move the same stored materials and invalidate the shelter footprint if needed. */
export function moveGroundObject(world: World, object: MaterialObject, point: Position): void {
  if (object.location.kind !== 'ground') return
  object.location = { ...object.location, x: point.x, y: point.y }
  if (object.parts.length > 1) shelterIndices.delete(world)
}

/** Only bound pieces resting on the ground can suspend a rain-facing surface. */
export function materialShelterAt(world: World, x: number, y: number, exclude?: MaterialObject): number {
  const objects = world.objects
  if (!objects?.length || !(x >= 0 && x < world.width && y >= 0 && y < world.height)) return 0
  let index = shelterIndices.get(world)
  if (!index || index.objects !== objects || index.length !== objects.length) {
    index = { objects, length: objects.length, byCell: new Map() }
    for (const object of objects) {
      if (object.location.kind !== 'ground' || object.parts.length < 2) continue
      const { x: ox, y: oy } = object.location
      for (let row = Math.max(0, Math.floor(oy - 1)); row <= Math.min(world.height - 1, Math.floor(oy + 1)); row++) {
        for (let col = Math.max(0, Math.floor(ox - 1)); col <= Math.min(world.width - 1, Math.floor(ox + 1)); col++) {
          const key = row * world.width + col, existing = index.byCell.get(key)
          if (existing) existing.push(object)
          else index.byCell.set(key, [object])
        }
      }
    }
    shelterIndices.set(world, index)
  }
  const local = index.byCell.get(Math.floor(y) * world.width + Math.floor(x))
  if (!local) return 0
  let cover = 0
  for (const object of local) {
    if (object === exclude || object.location.kind !== 'ground' || object.parts.length < 2) continue
    const distSquared = (x - object.location.x) ** 2 + (y - object.location.y) ** 2
    if (distSquared >= 1) continue
    cover = Math.max(cover, 0.75 * Math.max(0, supportedArea(object.parts) - distSquared))
  }
  return cover
}
