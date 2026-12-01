import type { Position } from './simulation'

export const materialKinds = ['stone', 'branch', 'fiber', 'bone', 'salt', 'charcoal', 'clay', 'mineral', 'hide'] as const
export type MaterialKind = (typeof materialKinds)[number]

export interface MaterialPart {
  /** Stable identity retained when the part is bound to another object. */
  id: string
  kind: MaterialKind
  /** Kilograms of this constituent. */
  mass: number
  sourceId?: string
  species?: 'rabbit' | 'deer' | 'wolf'
  /** Identity of the larger piece this fragment came from. */
  fragmentOf?: string
  /** Accumulated exposure to a fire, until the wood chars. */
  heatExposure?: number
}

export interface MaterialObject {
  id: string
  parts: MaterialPart[]
  location: ({ kind: 'ground' } & Position) | { kind: 'carried'; humanId: string; worn?: true }
  /** Fraction from dry to saturated. */
  wetness: number
  /** Fraction of surface already smoothed by rubbing. */
  abrasion: number
}

export type MaterialAction =
  | { gesture: 'take' | 'drop' | 'detach' | 'wear'; targetId: string }
  | { gesture: 'rub' | 'join'; targetId: string; otherId: string }
export type MaterialOpportunity = MaterialAction & { material: MaterialKind; otherMaterial?: MaterialKind }
export interface MaterialOutcome {
  gesture: MaterialAction['gesture']
  material: MaterialKind
  otherMaterial?: MaterialKind
  energySpent: number
  massMoved: number
  abrasionGain: number
  joined: boolean
  success: boolean
  message: string
}
