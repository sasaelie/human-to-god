import type { MaterialObject, MaterialPart } from '../types/materials'
import type { FireCell, Position, World } from '../types/simulation'
import { cellAt } from './disasterTerrain'
import { isExposedGround } from './groundSurface'
import { invalidateRadiantHeat } from './fireHeat'
import { recordIslandEvent } from './islandJournal'
import { initializeFireStones, materialPosition, turnWoodToCharcoal } from './materials'

// Hearth fuel is kilograms of deposited wood, up to 1 kg in the bed at a time.
// More wood can remain on top, burning at its tip and available to pick up.
export const HEARTH_BURN_KG_PER_SECOND = 0.006
export const HEARTH_WARM_RADIUS = 1.6
const torchBurn = 0.0025
const handoffRate = 0.012
const emberMass = 0.012
const maxLocalFires = 96

/** Properties shared by physical ignition and an Illuminé's forecast of loose fuel and sparks. */
export function hearthIngredient(object: MaterialObject): 'stone' | 'wood' | undefined {
  if (object.location.tool || object.implement || object.parts.length !== 1) return
  const part = object.parts[0]
  if (part.kind === 'stone' && part.fireStone) return 'stone'
  if (part.kind === 'branch' && !part.fragmentOf && part.mass > emberMass && object.wetness < 0.7) return 'wood'
}

function startHearth(world: World, cell: number, wood: MaterialObject, objects: MaterialObject[]): FireCell {
  const part = wood.parts[0]
  const fuel = Math.min(1, part.mass)
  const fire: FireCell = { cell, fuel, intensity: 0.85, hearth: true }
  const fires = world.fires ??= []
  fires.push(fire)
  invalidateRadiantHeat(world)
  if (fuel === part.mass) {
    objects.splice(objects.indexOf(wood), 1)
  } else part.mass -= fuel
  recordIslandEvent(world, 'nature', 'Deux pierres à feu réunies avec du bois sec au sol ont allumé un foyer.')
  return fire
}

const liveTorches = new WeakMap<World, MaterialObject[]>()

/** Shared sparse inventory of branches burning during the current physics step. */
export function burningBranches(world: World): readonly MaterialObject[] {
  let torches = liveTorches.get(world)
  if (!torches) {
    torches = world.objects?.filter(object => object.parts.some(part => part.lit)) ?? []
    liveTorches.set(world, torches)
  }
  return torches
}

/** Water reaching a burning piece removes its flame without consuming its wood. */
export function extinguishTorches(world: World, affected: (cell: number) => boolean): void {
  let changed = false
  for (const torch of burningBranches(world)) {
    const position = materialPosition(world, torch)
    if (!position || !affected(cellAt(world, position))) continue
    torch.wetness = 1
    for (const part of torch.parts) delete part.lit
    changed = true
  }
  if (changed) liveTorches.delete(world)
}

/** Heat follows the real carrier or dropped object, and disappears with the flame. */
export function torchHeatAt(world: World, position: Position & { id?: string }): number {
  let heat = 0
  for (const torch of burningBranches(world)) {
    if (!torch.parts.some(part => part.lit)) continue
    if (torch.location.kind === 'carried' && torch.location.humanId === position.id) return 1
    const spot = materialPosition(world, torch)
    if (!spot) continue
    heat = Math.max(heat, 1 - Math.hypot(spot.x - position.x, spot.y - position.y) / 1.65)
  }
  return heat
}

export function nearHearth(world: World, position: Position): boolean {
  return world.fires?.some(fire => fire.hearth && fire.fuel > 0 && fire.intensity > 0 &&
    (fire.cell % world.width + 0.5 - position.x) ** 2 +
    (Math.floor(fire.cell / world.width) + 0.5 - position.y) ** 2 <= HEARTH_WARM_RADIUS ** 2) ?? false
}

export interface BurningTip extends Position {
  object: MaterialObject
  duration: number
  carrier?: string
}

function burnBranch(world: World, object: MaterialObject, part: MaterialPart, fire: FireCell | undefined, seconds: number): number {
  const transfer = fire?.hearth ? Math.min(handoffRate * seconds, 1 - fire.fuel, Math.max(0, part.mass - emberMass)) : 0
  if (fire && transfer > 0) {
    fire.fuel += transfer
    part.mass -= transfer
  }
  const consumed = Math.min(torchBurn * seconds, Math.max(0, part.mass - emberMass))
  const remaining = part.mass - consumed
  if (remaining <= emberMass + 1e-8) turnWoodToCharcoal(world, object, part, remaining)
  else {
    part.mass = remaining
    world.emittedMatterKg = (world.emittedMatterKg ?? 0) + consumed
  }
  return consumed / torchBurn
}

/** Real objects must meet on one dry ground cell. Full inventories, distant stones,
 * stones bound into one implement, and stacked copies of the same identity do not strike a spark. */
export function updateHearths(world: World, seconds: number): BurningTip[] | undefined {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  initializeFireStones(world)
  const objects = world.objects
  if (!objects?.length) { liveTorches.delete(world); return }
  const flames = new Map(world.fires?.map(fire => [fire.cell, fire] as const))
  const stones = new Map<number, string>()
  const ignition = new Set<number>()
  const torches = new Set<MaterialObject>()
  for (const object of objects) {
    if (object.parts.some(part => part.lit)) torches.add(object)
    if (object.location.kind !== 'ground' || hearthIngredient(object) !== 'stone') continue
    const part = object.parts[0]
    const cell = cellAt(world, object.location)
    const first = stones.get(cell)
    if (!first) stones.set(cell, part.id)
    else if (first !== part.id) ignition.add(cell)
  }
  const wood = new Map<number, MaterialObject[]>()
  if (ignition.size || world.fires?.some(fire => fire.hearth)) {
    for (const object of objects) {
      if (object.location.kind !== 'ground' || hearthIngredient(object) !== 'wood') continue
      const cell = cellAt(world, object.location)
      if ((!ignition.has(cell) && !flames.get(cell)?.hearth) || !isExposedGround(world, cell)) continue
      const pile = wood.get(cell)
      if (pile) pile.push(object)
      else wood.set(cell, [object])
    }
  }
  for (const [cell, pile] of wood) {
    let fire = flames.get(cell)
    if (!fire && ignition.has(cell) && flames.size < maxLocalFires) {
      const consumed = pile[0].parts[0].mass <= 1
      fire = startHearth(world, cell, pile[0], objects)
      flames.set(cell, fire)
      if (consumed) {
        torches.delete(pile[0])
        pile.shift()
      }
    }
    if (fire?.hearth) for (const piece of pile) {
      piece.parts[0].lit = true
      torches.add(piece)
      delete piece.parts[0].heatExposure
    }
  }
  const burning: MaterialObject[] = []
  let tips: BurningTip[] | undefined
  for (const object of torches) {
    const position = materialPosition(world, object)
    if (!position) continue
    const cell = cellAt(world, position)
    const damp = object.wetness >= 0.7 || !isExposedGround(world, cell)
    const carrier = object.location.kind === 'carried' ? object.location.humanId : undefined
    let duration = 0
    for (const part of object.parts) {
      if (!part.lit) continue
      if (damp || part.kind !== 'branch') delete part.lit
      else duration = Math.max(duration, burnBranch(world, object, part, carrier ? undefined : flames.get(cell), seconds))
    }
    if (duration > 0) {
      tips ??= []
      tips.push({ x: position.x, y: position.y, object, duration, carrier })
    }
    if (object.parts.some(part => part.lit)) burning.push(object)
  }
  liveTorches.set(world, burning)
  return tips
}
