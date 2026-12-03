import type { CraftedImplementKind, MaterialKind, MaterialObject } from '../types/materials'
import type { Human, World } from '../types/simulation'
import { logHuman } from './islandJournal'

export const implementNames = { scraper: 'racloir', mallet: 'maillet', huntingStaff: 'bâton de chasse', stoneAxe: 'hache de pierre' } as const satisfies Record<CraftedImplementKind, string>
export const implementLife = 12
export const shapingAbrasionLimit = 0.95

export function isImplementKind(value: unknown): value is CraftedImplementKind {
  return typeof value === 'string' && Object.hasOwn(implementNames, value)
}

/** Physical affordances in island units. A finished item always retains its original constituent. */
export function acceptsStock(kind: CraftedImplementKind, material: MaterialKind, mass: number): boolean {
  if (kind === 'stoneAxe') return material === 'stone' && mass >= 0.3
  if (kind === 'huntingStaff') return material === 'branch' && mass >= 0.3
  if (kind === 'scraper') return (material === 'stone' || material === 'mineral' || material === 'bone') && mass >= 0.1
  return (material === 'stone' || material === 'branch' || material === 'mineral') && mass >= 0.28
}

export function functionalImplement(piece: MaterialObject): boolean {
  const mark = piece.implement, part = piece.parts[0]
  return !!mark && mark.uses > 0 && piece.parts.length === 1 && !part.lit && acceptsStock(mark.kind, part.kind, part.mass)
}

export function workingImplement(world: World, human: Human, kind: CraftedImplementKind): MaterialObject | undefined {
  return world.objects?.find(piece => piece.implement?.kind === kind && piece.location.kind === 'carried' &&
    piece.location.humanId === human.id && functionalImplement(piece))
}

/** A completed use wears the same physical item. Its surviving matter falls where the last use occurred. */
export function useImplement(world: World, human: Human, kind: CraftedImplementKind): boolean {
  const piece = workingImplement(world, human, kind)
  if (!piece?.implement) return false
  piece.implement.uses--
  if (piece.implement.uses === 0) {
    piece.abrasion = 1
    piece.location = { kind: 'ground', x: human.x, y: human.y }
    logHuman(human, kind === 'stoneAxe' ? 'Ma hache de pierre est usée. Je la dépose ici.' :
      `Mon ${implementNames[kind]} est usé. Je le dépose ici.`, world)
  }
  return true
}
