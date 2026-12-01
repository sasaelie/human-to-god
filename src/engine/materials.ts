import type { MaterialAction, MaterialKind, MaterialObject, MaterialOpportunity, MaterialOutcome } from '../types/materials'
import type { Animal, Human, IslandId, Position, Remains, World } from '../types/simulation'
import { isBurned } from './burnScars'
import { climateOf, SEASON_SECONDS } from './climate'
import { BONES_DECAY_START } from './constants'
import { forestTrees, hasMatureCrown } from './forest'
import { SeededRandom } from './random'
import { traversableFraction } from './terrainMovement'

export const MATERIAL_PART_LIMIT = 6
export const MATERIAL_HAND_LIMIT = 2
export const MAX_PART_MASS = 50
export const boneYields = { rabbit: 3, deer: 12, wolf: 8, human: 10 } as const
export const materialNames = {
  stone: 'pierre', branch: 'branche', fiber: 'fibre végétale', bone: 'os',
  salt: 'sel', charcoal: 'charbon de bois', clay: 'argile', mineral: 'minéral', hide: 'peau',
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
  hide:     { hardness: 0.22, roughness: 0.22, flexibility: 0.84, mass: 0.65 },
} as const satisfies Record<MaterialKind, { hardness: number; roughness: number; flexibility: number; mass: number }>

export function materialMass(object: MaterialObject): number {
  return object.parts.reduce((sum, part) => sum + part.mass, 0)
}

export function mainMaterial(object: MaterialObject): MaterialKind {
  return object.parts.reduce((largest, part) => part.mass > largest.mass ? part : largest).kind
}

export function materialLabel(object: MaterialObject): string {
  return object.parts.map(part => part.fragmentOf ? `fragment de ${materialNames[part.kind]}` : materialNames[part.kind]).join(' + ')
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
  sourceId?: string): MaterialObject | undefined {
  if (!(point.x >= 0 && point.x < world.width && point.y >= 0 && point.y < world.height && mass > 0 && mass <= MAX_PART_MASS)) return
  if (!world.objects) {
    world.objects = []
    world.materialStockPending = true
  }
  const objects = world.objects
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
  objects.push(object)
  world.nextObjectId = serial + 1
  return object
}

/** Reconstruct one initial stock for each island without consuming an ecological random draw. */
export function initializeMaterials(world: World): void {
  if (world.objects !== undefined && !world.materialStockPending) return
  world.objects ??= []
  delete world.materialStockPending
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
    if (!tile.island || tile.freshwater || isBurned(world, i)) continue
    const point = { x: i % world.width + 0.5, y: Math.floor(i / world.width) + 0.5 }
    if (tile.biome === 'rock' || tile.biome === 'sand') sample(tile.island, 'stone', point, `terrain-${i}`)
    if (tile.biome === 'grass' || tile.biome === 'forest') sample(tile.island, 'fiber', point, `terrain-${i}`)
  }
  for (const tree of forestTrees(world)) {
    if (!hasMatureCrown(world, tree)) continue
    const island = world.tiles[Math.floor(tree.y) * world.width + Math.floor(tree.x)].island
    if (island) sample(island, 'branch', tree, tree.id)
  }
  for (const island of ['main', 'northwest', 'southeast'] as const) {
    for (const kind of ['stone', 'branch', 'fiber'] as const) {
      for (const site of groups.get(`${island}:${kind}`)?.sites ?? []) {
        const mass = Math.round(materialProperties[kind].mass * (0.65 + 0.70 * random()) * 1000) / 1000
        depositMaterial(world, kind, site, mass, site.sourceId)
      }
    }
  }
  for (const human of world.humans) if (human.hide) equipNewHide(world, human, human.hide)
}

/** Windfall and plant growth are new biomass, separate from anything moved or dropped by a person. */
export function updateMaterialGrowth(world: World, seconds: number): void {
  if (!world.objects || !(seconds > 0) || !Number.isFinite(seconds)) return
  const seasonAt = (at: number) => Math.floor((at + 1e-8) / SEASON_SECONDS - 0.5)
  const first = seasonAt(world.elapsedSeconds) + 1, last = seasonAt(world.elapsedSeconds + seconds)
  for (let season = first; season <= last; season++) {
    const time = (season + 0.5) * SEASON_SECONDS
    const climate = climateOf(world, time)
    const windfall = climate.windKph >= 25
    const growth = (climate.season === 'spring' || climate.season === 'summer') && climate.temperature > 5 &&
      (climate.weather === 'rain' || (world.surfaceMoisture ?? 0) > 0.2)
    if (!windfall && !growth) continue
    const random = new SeededRandom(world.seed ^ Math.imul(season + 1, 0x10ee3a5b)).next
    const stock = world.objects.filter(object => object.location.kind === 'ground' && object.parts.length === 1)
    const canProduce = (kind: 'branch' | 'fiber', point: Position) => {
      let total = 0
      for (const object of stock) {
        if (object.location.kind !== 'ground' || object.parts[0].kind !== kind) continue
        if (++total >= 64 || (object.location.x - point.x) ** 2 + (object.location.y - point.y) ** 2 < 2.25) return false
      }
      return true
    }
    if (windfall) {
      const trees = forestTrees(world)
      const tree = trees[Math.floor(random() * trees.length)]
      if (tree && hasMatureCrown(world, tree) && canProduce('branch', tree)) depositMaterial(world, 'branch', tree, undefined, tree.id)
    }
    if (growth) {
      for (let trial = 0; trial < 24; trial++) {
        const cell = Math.floor(random() * world.tiles.length), tile = world.tiles[cell]
        if (!tile.island || tile.freshwater || (tile.biome !== 'grass' && tile.biome !== 'forest') || isBurned(world, cell)) continue
        const spot = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
        if (canProduce('fiber', spot)) depositMaterial(world, 'fiber', spot, undefined, `terrain-${cell}`)
        break
      }
    }
  }
}

const reachSquared = 1.65 ** 2
function withinReach(world: World, human: Human, point: Position): boolean {
  return (human.x - point.x) ** 2 + (human.y - point.y) ** 2 <= reachSquared &&
    traversableFraction(world, human, point) === 1
}

function isHeld(object: MaterialObject, human: Human): boolean {
  return object.location.kind === 'carried' && object.location.humanId === human.id
}

function worn(object: MaterialObject): boolean {
  return object.location.kind === 'carried' && object.location.worn === true
}

function wearableSpecies(object: MaterialObject): Animal['species'] | undefined {
  const first = object.parts[0]
  return object.parts.length === 1 && first.kind === 'hide' && !first.fragmentOf ? first.species : undefined
}

/** Bridges the existing clothing slot and a single new or historical skin. No fictitious source on migration. */
export function equipNewHide(world: World, human: Human, species: Animal['species'], sourceId?: string): MaterialObject | undefined {
  const existing = carriedObjects(world, human.id).find(worn)
  if (existing) return !sourceId && wearableSpecies(existing) === species ? existing : undefined
  const object = depositMaterial(world, 'hide', human, { rabbit: 0.18, deer: 1.4, wolf: 0.83 }[species], sourceId)
  if (!object) return
  object.parts[0].species = species
  object.location = { kind: 'carried', humanId: human.id, worn: true }
  human.hide = species
  return object
}

export function dropMaterialsAtDeath(world: World, human: Human): void {
  // A legacy skin may be the first object handled, e.g. a divine strike while paused.
  if (human.hide && !carriedObjects(world, human.id).some(worn)) equipNewHide(world, human, human.hide)
  for (const object of carriedObjects(world, human.id)) {
    object.location = { kind: 'ground', x: human.x, y: human.y }
    if (object.parts.length > 1) shelterIndices.delete(world)
  }
  delete human.hide
}

/** A torn skin loses protection; both offcuts retain the material and can still be handled or bound. */
export function tearWornHide(world: World, human: Human): void {
  if (!human.hide) return
  const skin = carriedObjects(world, human.id).find(worn) ?? equipNewHide(world, human, human.hide)
  delete human.hide
  if (!skin || !world.objects) return
  const original = skin.parts[0]
  skin.location = { kind: 'ground', x: human.x, y: human.y }
  const offcutMass = original.mass * 0.4
  if (!(offcutMass > 0 && offcutMass < original.mass) || !Number.isSafeInteger((world.nextObjectId ?? 1) + 2)) return
  const offcut = depositMaterial(world, 'hide', human, offcutMass, original.sourceId)
  if (!offcut) return
  const rest = depositMaterial(world, 'hide', human, original.mass - offcutMass, original.sourceId)
  if (!rest) { world.objects.splice(world.objects.indexOf(offcut), 1); return }
  for (const piece of [offcut, rest]) {
    piece.parts[0].fragmentOf = original.id
    piece.parts[0].species = original.species
    piece.wetness = skin.wetness
    piece.abrasion = skin.abrasion
  }
  world.objects.splice(world.objects.indexOf(skin), 1)
}

function boneMass(body: Remains): number {
  return body.species === 'rabbit' ? 0.012 : body.species === 'wolf' ? 0.11 : body.species === 'deer' ? 0.28 : 0.20
}

const liftingCapacity = (human: Human) => 2 + 4 * human.dna.strength
const heldMass = (objects: MaterialObject[]) => objects.reduce((total, object) => total + materialMass(object), 0)

/** Locally visible gestures; no potential reward, future transformation or target behind water is exposed. */
export function materialOpportunities(world: World, human: Human): MaterialOpportunity[] {
  if (!world.objects || human.health <= 0) return []
  type Candidate = { object: MaterialObject; distance: number }
  const held: MaterialObject[] = [], local: Candidate[] = []
  const actions: MaterialOpportunity[] = []
  for (const object of world.objects) {
    if (isHeld(object, human)) {
      if (worn(object)) actions.push({ gesture: 'drop', targetId: object.id, material: mainMaterial(object) })
      else held.push(object)
      continue
    }
    if (object.location.kind !== 'ground') continue
    const distance = (human.x - object.location.x) ** 2 + (human.y - object.location.y) ** 2
    if (distance <= reachSquared) local.push({ object, distance })
  }
  const load = heldMass(held)
  const free = held.length < MATERIAL_HAND_LIMIT ? liftingCapacity(human) - load : 0
  const nearby = new Map<MaterialKind, Candidate>(), liftable = new Map<MaterialKind, Candidate>()
  for (const candidate of local) {
    const { object, distance } = candidate
    const kind = mainMaterial(object)
    const closer = distance < (nearby.get(kind)?.distance ?? Infinity)
    const usable = materialMass(object) <= free && distance < (liftable.get(kind)?.distance ?? Infinity)
    if ((!closer && !usable) || object.location.kind !== 'ground' || !withinReach(world, human, object.location)) continue
    if (closer) nearby.set(kind, candidate)
    if (usable) liftable.set(kind, candidate)
  }
  if (held.length < MATERIAL_HAND_LIMIT) {
    for (const [material, { object }] of liftable) actions.push({ gesture: 'take', targetId: object.id, material })
    for (const body of world.remains ?? []) {
      if (availableBones(body) && load + boneMass(body) <= liftingCapacity(human) && withinReach(world, human, body)) {
        actions.push({ gesture: 'detach', targetId: body.sourceId, material: 'bone' })
        break
      }
    }
  }
  for (const target of held) {
    const material = mainMaterial(target)
    actions.push({ gesture: 'drop', targetId: target.id, material })
    if (!human.hide && wearableSpecies(target)) actions.push({ gesture: 'wear', targetId: target.id, material })
    const pair = (other: MaterialObject, gesture: 'rub' | 'join') =>
      actions.push({ gesture, targetId: target.id, otherId: other.id, material, otherMaterial: mainMaterial(other) })
    for (const other of held) if (other !== target) { pair(other, 'rub'); pair(other, 'join') }
    for (const { object } of nearby.values()) pair(object, 'rub')
  }
  return actions
}

function bindingMass(object: MaterialObject): number {
  return object.parts.reduce((mass, part) => {
    const flexibility = materialProperties[part.kind].flexibility
    if (flexibility < 0.75) return mass
    const pliability = part.kind === 'fiber' ? 0.60 + 0.40 * object.wetness : 1
    return mass + part.mass * flexibility * pliability
  }, 0)
}

export function applyMaterialAction(world: World, human: Human, action: MaterialAction): MaterialOutcome | undefined {
  if (!world.objects || human.health <= 0 || !world.humans.includes(human) || !action || typeof action.targetId !== 'string') return
  if (action.gesture === 'rub' || action.gesture === 'join') {
    if (typeof action.otherId !== 'string' || action.targetId === action.otherId) return
  } else if (action.gesture !== 'take' && action.gesture !== 'drop' && action.gesture !== 'wear' && action.gesture !== 'detach') return
  const held = carriedObjects(world, human.id).filter(object => !worn(object))
  const cost = action.gesture === 'rub' ? 0.8 : action.gesture === 'join' ? 1 : action.gesture === 'drop' ? 0 : 0.35
  if (human.energy < cost) return
  const target = world.objects.find(object => object.id === action.targetId)
  const material = target ? mainMaterial(target) : 'bone'
  const result: MaterialOutcome = { gesture: action.gesture, material, energySpent: cost, massMoved: 0,
    abrasionGain: 0, joined: false, success: true, message: '' }
  if (action.gesture === 'detach') {
    const body = world.remains?.find(body => body.sourceId === action.targetId)
    if (!body || !availableBones(body) || !withinReach(world, human, body) || held.length >= MATERIAL_HAND_LIMIT ||
        heldMass(held) + boneMass(body) > liftingCapacity(human)) return
    const bone = depositMaterial(world, 'bone', body, boneMass(body), body.sourceId)
    if (!bone) return
    bone.location = { kind: 'carried', humanId: human.id }
    body.bonesTaken = (body.bonesTaken ?? 0) + 1
    boneRevisions.set(world, skeletalRevision(world) + 1)
    result.massMoved = materialMass(bone)
    result.message = 'A détaché un os du squelette et le porte.'
  } else if (action.gesture === 'take') {
    if (!target || target.location.kind !== 'ground' || !withinReach(world, human, target.location) ||
        held.length >= MATERIAL_HAND_LIMIT || heldMass(held) + materialMass(target) > liftingCapacity(human)) return
    target.location = { kind: 'carried', humanId: human.id }
    result.massMoved = materialMass(target)
    result.message = `A ramassé un objet (${materialLabel(target)}).`
  } else if (action.gesture === 'drop') {
    if (!target || !isHeld(target, human)) return
    if (worn(target)) delete human.hide
    target.location = { kind: 'ground', x: human.x, y: human.y }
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
    if (!target || !isHeld(target, human) || worn(target) || !other || target === other) return
    const secondHeld = isHeld(other, human) && !worn(other)
    if (!secondHeld && (other.location.kind !== 'ground' || !withinReach(world, human, other.location))) return
    result.otherMaterial = mainMaterial(other)
    if (action.gesture === 'rub') {
      const surface = materialProperties[result.otherMaterial]
      const cutting = Math.max(0, surface.hardness - materialProperties[material].hardness + 0.06)
      result.abrasionGain = Math.min(1 - target.abrasion, cutting * surface.roughness * (1 - 0.8 * other.abrasion) * 0.24)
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
      result.joined = target.parts.length + other.parts.length <= MATERIAL_PART_LIMIT &&
        bindingMass(target) + bindingMass(other) >= 0.04 * total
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
  clay: { support: 0.08, area: 0.12 }, mineral: { support: 0.8, area: 0.02 },
} satisfies Record<MaterialKind, { support: number; area: number }>

interface ShelterIndex {
  objects: MaterialObject[]
  length: number
  byCell: Map<number, MaterialObject[]>
}
const shelterIndices = new WeakMap<World, ShelterIndex>()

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
    let support = 0, area = 0
    for (const part of object.parts) {
      support += shelterShape[part.kind].support * part.mass
      area += shelterShape[part.kind].area * part.mass
    }
    // A broad surface without support collapses. A stable but narrow piece lets rain through.
    const overheadArea = Math.min(1, area / 1.8, support)
    cover = Math.max(cover, 0.75 * Math.max(0, overheadArea - distSquared))
  }
  return cover
}
