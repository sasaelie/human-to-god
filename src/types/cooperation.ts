import type { Knowledge, Position } from './simulation'

export interface WolfSighting extends Position {
  predatorId: string
  at: number
  strength: number
}

export interface Cooperation {
  sighting?: WolfSighting
  /** Neighbours seen at the same bite. Never sent along with an alarm. */
  witnesses?: string[]
  warning?: WolfSighting & { fromId: string; confirmed?: true }
  ties?: { id: string; trust: number }[]
  nextCallAt?: number
  rally?: { predatorId: string; at: number; leaderId?: string }
  lastFollow?: { leaderId: string; predatorId: string; at: number; hurt?: true }
  nextDisplayAt?: number
  displayKnowledge?: Knowledge
}
