import type { MaterialAction, MaterialKind } from './materials'
import type { Knowledge } from './simulation'

export const practiceLimit = 24
export const materialGestures = ['take', 'drop', 'detach', 'rub', 'join', 'wear'] as const satisfies readonly MaterialAction['gesture'][]

export interface MaterialPractice extends Knowledge {
  gesture: MaterialAction['gesture']
  material: MaterialKind
  otherMaterial?: MaterialKind
  /** Estimated frequency of a perceptible change to the object or its location. */
  change: number
  source: 'experience' | 'observation' | 'testimony'
}
