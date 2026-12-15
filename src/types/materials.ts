import type { AnimalSpecies, BerryKind, Position } from './simulation'

export const materialKinds = ['stone', 'branch', 'fiber', 'bone', 'salt', 'charcoal', 'clay', 'mineral', 'hide', 'meat'] as const
export type MaterialKind = (typeof materialKinds)[number]

export interface ImplementPractice {
  parts: MaterialKind[]
  value: number
  trials: number
}

export interface MaterialPart {
  /** Stable identity retained when the part is bound to another object. */
  id: string
  kind: MaterialKind
  /** Kilograms of this constituent. */
  mass: number
  sourceId?: string
  woodForm?: 'billet'
  species?: AnimalSpecies
  /** Identity of the larger piece this fragment came from. */
  fragmentOf?: string
  /** Accumulated exposure to a fire, until the wood chars. */
  heatExposure?: number
  /** A spark-bearing stone, a burning branch, or the cooking progress of a meat portion. */
  fireStone?: true
  lit?: true
  cooked?: number
  /** Decomposition inherited from the source animal; follows this piece through handling. */
  decay?: number
}

export const craftedImplementKinds = ['huntingStaff', 'scraper', 'mallet', 'stoneAxe'] as const
export type CraftedImplementKind = (typeof craftedImplementKinds)[number]

export interface MaterialObject {
  implement?: { kind: CraftedImplementKind; uses: number }
  id: string
  parts: MaterialPart[]
  location: ({ kind: 'ground'; tool?: 'basket' | 'barkGuard'; berry?: BerryKind } & Position) | { kind: 'carried'; humanId: string; worn?: true; tool?: 'basket' | 'barkGuard' }
  /** Fraction from dry to saturated. */
  wetness: number
  /** Fraction of surface already smoothed by rubbing. */
  abrasion: number
}

export type MaterialAction =
  | { gesture: 'take' | 'drop' | 'wear'; targetId: string }
  | { gesture: 'detach'; targetId: string; material?: MaterialKind }
  | { gesture: 'rub' | 'join'; targetId: string; otherId: string }
export interface PickupTrial {
  gesture: 'rub' | 'join'
  otherId: string
  otherMaterial: MaterialKind
}

export type MaterialOpportunity = MaterialAction & {
  material: MaterialKind
  otherMaterial?: MaterialKind
  revealedChange?: boolean
  /** Both objects are single, loose pieces, without equipment or a binding. */
  loosePair?: true
  /** Changes possible after a pickup, subject to a fresh observation at the next decision. */
  afterPickup?: readonly PickupTrial[]
}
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
