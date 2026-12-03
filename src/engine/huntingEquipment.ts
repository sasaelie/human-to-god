import { useImplement, workingImplement } from './implementUse'
import { canSeeAcrossRelief } from './sight'
import { traversableFraction } from './terrainMovement'
import { WILDLIFE } from './constants'
import { applyInjury } from './bodyHealth'
import { materialKinds, type ImplementPractice, type MaterialKind, type MaterialObject, type MaterialOpportunity, type MaterialPart } from '../types/materials'
import type { Animal, Human, World } from '../types/simulation'
import { effectiveStrength } from './humanLife'
import { canBind, carriedObjects, previewMaterialPickup, type BindingPiece, mainMaterial, materialLabel, materialProperties, MATERIAL_PART_LIMIT } from './materials'
import { logHuman } from './islandJournal'
import { leaveRemains } from './remains'

const memoryLimit = 4
const clamp = (value: number) => Math.max(0, Math.min(1, value))
const signature = (parts: readonly MaterialPart[]) => parts.map(part => part.kind).sort()
const matches = (entry: ImplementPractice, kinds: MaterialKind[]) => entry.parts.length === kinds.length && entry.parts.every((kind, i) => kind === kinds[i])

export function validImplementMemory(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > memoryLimit) return false
  const unique = new Set<string>()
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== 'object' || !('parts' in entry) || !Array.isArray(entry.parts) ||
      !entry.parts.length || entry.parts.length > MATERIAL_PART_LIMIT || !('trials' in entry) || typeof entry.trials !== 'number' ||
      !Number.isInteger(entry.trials) || entry.trials < 1 || entry.trials > 32 || !('value' in entry) ||
      typeof entry.value !== 'number' || !(entry.value >= -1 && entry.value <= 1)) return false
    const parts: unknown[] = [...entry.parts]
    if (!parts.every((kind, i) => materialKinds.some(allowed => allowed === kind) && (!i || String(parts[i - 1]) <= String(kind)))) return false
    const key = parts.join('/')
    if (unique.has(key)) return false
    unique.add(key)
  }
  return true
}

/** Abstract handling score for the pieces actually present, in game units. */
export function implementQuality(parts: readonly MaterialPart[]): number {
  let body = 0, flexible = 0
  for (const part of parts) {
    const properties = materialProperties[part.kind]
    body += part.mass * properties.hardness * (1 - properties.flexibility)
    flexible += part.mass * properties.flexibility
  }
  return clamp(body / (0.55 + body) * (1 + Math.min(0.65, flexible * 2)))
}

function familiarity(human: Human, parts: readonly MaterialPart[]): number {
  const kinds = signature(parts)
  const practice = human.implementMemory?.find(entry => matches(entry, kinds))
  const learned = Math.max(0, practice?.value ?? 0)
  return human.illuminatedAtAge === undefined ? learned : 0.8 + 0.2 * learned
}

function estimatedUse(human: Human, parts: readonly MaterialPart[]): number {
  // Only revelation supplies a mechanical prediction for an unfamiliar combination.
  return human.illuminatedAtAge !== undefined ? implementQuality(parts) : familiarity(human, parts)
}

function rememberUse(human: Human, object: MaterialObject, reward: number): void {
  const kinds = signature(object.parts)
  const memory = human.implementMemory ??= []
  let entry = memory.find(item => matches(item, kinds))
  if (!entry) {
    if (memory.length >= memoryLimit) {
      let weakest = 0
      for (let i = 1; i < memory.length; i++) if (memory[i].value < memory[weakest].value) weakest = i
      memory.splice(weakest, 1)
    }
    entry = { parts: kinds, value: 0, trials: 0 }
    memory.push(entry)
  }
  entry.trials = Math.min(32, entry.trials + 1)
  entry.value += (reward - entry.value) / Math.min(6, entry.trials)
}

function handTool(human: Human, held: readonly MaterialObject[]): MaterialObject | undefined {
  const staff = held.find(item => item.implement?.kind === 'huntingStaff' && item.implement.uses > 0 &&
    item.parts[0].kind === 'branch' && !item.parts[0].lit)
  if (staff) return staff
  let best: MaterialObject | undefined, score = -Infinity
  for (const item of held) {
    if (item.location.kind !== 'carried' || item.location.humanId !== human.id || item.location.tool || item.location.worn || item.implement) continue
    const estimate = estimatedUse(human, item.parts)
    if (estimate > score) { best = item; score = estimate }
  }
  return best
}

export interface ImplementPerception {
  heldId?: string
  familiarity: number
  /** Quality of the implement actually in hand, discernible to an illuminated builder. */
  quality?: number
  preparation?: MaterialOpportunity
}

type Vicinity = { held: MaterialObject[]; equipped?: MaterialObject[]; ground: { object: MaterialObject }[] }
export function senseImplements(human: Human, options: MaterialOpportunity[], vicinity: Vicinity): ImplementPerception | undefined {
  const held = handTool(human, vicinity.equipped?.length ? [...vicinity.held, ...vicinity.equipped] : vicinity.held)
  const belief = held ? familiarity(human, held.parts) : 0
  if (human.illuminatedAtAge === undefined && !human.implementMemory?.length) {
    return held ? { heldId: held.id, familiarity: 0 } : undefined
  }
  let best = held ? estimatedUse(human, held.parts) : 0
  let preparation: MaterialOpportunity | undefined
  const prefer = (action: MaterialOpportunity, parts: MaterialPart[]) => {
    const score = estimatedUse(human, parts)
    if (score > best + 0.015) { best = score; preparation = action }
  }
  const expectsBinding = (a: BindingPiece, b: BindingPiece) => {
    if (human.illuminatedAtAge !== undefined) return canBind(a, b)
    const first = mainMaterial(a), second = mainMaterial(b)
    const known = human.materialKnowledge?.find(entry => entry.gesture === 'join' &&
      ((entry.material === first && entry.otherMaterial === second) || (entry.material === second && entry.otherMaterial === first)))
    return !known || known.change > 0.1
  }
  const available: { action: MaterialOpportunity; piece: BindingPiece }[] = []
  for (const action of options) {
    const piece = previewMaterialPickup(action, vicinity.ground)
    if (piece) available.push({ action, piece })
    if (action.gesture !== 'join') continue
    const a = vicinity.held.find(item => item.id === action.targetId), b = vicinity.held.find(item => item.id === action.otherId)
    if (a && b && expectsBinding(a, b)) prefer(action, [...a.parts, ...b.parts])
  }
  const partners = vicinity.held.length ? vicinity.held : available.map(candidate => candidate.piece)
  for (const { action, piece } of available) {
    prefer(action, piece.parts)
    for (const partner of partners) {
      if (piece !== partner && expectsBinding(partner, piece)) prefer(action, [...partner.parts, ...piece.parts])
    }
  }
  return held || preparation ? { heldId: held?.id, familiarity: belief, preparation,
    ...(human.illuminatedAtAge !== undefined && { quality: held ? implementQuality(held.parts) : 0 }) } : undefined
}

/** The actor has chosen to pursue prey. Practice and usable material influence the same hunting roll. */
export function assistedHunt(world: World, human: Human, base: number, random: () => number): boolean {
  const staff = workingImplement(world, human, 'huntingStaff')
  const object = staff ?? handTool(human, carriedObjects(world, human.id))
  const bonus = object ? implementQuality(object.parts) * (0.18 + 0.12 * familiarity(human, object.parts)) : 0
  const success = random() < Math.min(0.98, base + bonus + (staff ? 0.18 : 0))
  if (staff) useImplement(world, human, 'huntingStaff')
  if (object) {
    rememberUse(human, object, success ? 1 : -0.3)
    logHuman(human, `${success ? 'A capturé une proie' : 'A manqué une proie'} avec son outil (${materialLabel(object)}).`, world)
  }
  return success
}

/** Called after the engine has rechecked visibility and physical contact with the predator. */
export function defendWithImplement(world: World, human: Human, animal: Animal, objectId: string, random: () => number, pursuit = false): void {
  if (animal.kind !== 'predator' || human.energy < 2 || !world.animals.includes(animal)) return
  const object = carriedObjects(world, human.id).find(item => item.id === objectId && item.location.kind === 'carried' && !item.location.worn && !item.location.tool)
  if (!object) return
  const staff = workingImplement(world, human, 'huntingStaff')?.id === object.id
  if (object.implement && !staff) return
  const quality = staff ? Math.max(0.72, implementQuality(object.parts)) : implementQuality(object.parts)
  const strength = effectiveStrength(human)
  if (staff) useImplement(world, human, 'huntingStaff')
  human.energy -= 2
  human.activity = 'acting'
  const landed = random() < Math.min(0.95, 0.25 + 0.24 * strength + 0.16 * familiarity(human, object.parts))
  const harm = landed ? (8 + 30 * strength) * quality : 0
  const loss = applyInjury(animal, harm)
  rememberUse(human, object, loss > 0 ? Math.min(1, loss / 18) : -0.3)
  if (animal.health === 0) {
    leaveRemains(world, animal, pursuit ? 'des suites de blessures lors d’une chasse' : 'des suites de blessures lors d’une défense')
    world.animals.splice(world.animals.indexOf(animal), 1)
  }
  const outcome = animal.health === 0 ? 'L’animal a succombé.' : harm > 0 ? 'L’animal est blessé.' : 'L’animal a échappé au geste.'
  const intent = pursuit ? 'A tenté de chasser le loup avec son bâton de chasse.' : `A tenté de se défendre avec son outil (${materialLabel(object)}).`
  logHuman(human, `${intent} ${outcome}`, world)
}

/** A reported or distant wolf cannot be injured. Check the actual holder, dry contact and live target again. */
export function huntWolfWithImplement(world: World, human: Human, wolfId: string, staffId: string, random: () => number): void {
  if (!world.humans.includes(human) || human.health <= 0 || human.energy < 2 ||
      workingImplement(world, human, 'huntingStaff')?.id !== staffId) return
  const wolf = world.animals.find(a => a.id === wolfId && a.species === 'wolf' && (a.health ?? 100) > 0)
  if (!wolf || Math.hypot(wolf.x - human.x, wolf.y - human.y) > WILDLIFE.contactRange ||
      !canSeeAcrossRelief(world, human, wolf)) return
  const island = world.tiles[Math.floor(human.y) * world.width + Math.floor(human.x)]?.island
  if (!island || traversableFraction(world, human, wolf, tile =>
    tile.island === island && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') !== 1) return
  defendWithImplement(world, human, wolf, staffId, random, true)
}
