import type { KnowledgeKind, Position, PracticalKind, WaterKind } from './simulation'
import type { CraftedImplementKind, MaterialAction, MaterialKind } from './materials'

export type ThermalExperienceKind = 'coldExposure' | 'heatExposure'
export type NeuralKind = 'rawMeat' | 'cookedMeat' | ThermalExperienceKind | KnowledgeKind | WaterKind | PracticalKind | MaterialAction['gesture'] | CraftedImplementKind

/** Observable body and surroundings at the start of an interaction; time is in simulation seconds. */
export interface NeuralContext {
  time: number
  hunger: number
  energy: number
  thirst: number
  wetness?: number
  temperature?: number
  canopyCover?: number
}

export interface NeuralEpisode {
  context: NeuralContext
  /** Mark the experience when it is learnt. Earlier episodes keep their original lifetime. */
  illuminated?: true
  /** Observed location of the interaction, absent from older memories. */
  position?: Position
  kind: NeuralKind
  /** Resolved composition of a manipulation. Older episodes only identify the gesture. */
  material?: MaterialKind
  otherMaterial?: MaterialKind
  reward: number
}

/** Arrays are ordinary finite numbers so game saves and offline replays need no model runtime. */
export interface NeuralMemory {
  version: 1
  recent: NeuralEpisode[]
  retained: NeuralEpisode[]
  learned: number
  inputWeights: number[]
  outputWeights: number[]
}
