import type { ProjectQuestion } from '../engine/illumination/projectObservation'
import type { ProjectScores } from './choice'

export type Request =
  | { type: 'load' }
  | { type: 'evaluate'; serial: number; question: ProjectQuestion }
export type LabError = 'quota' | 'runtime' | 'download' | 'timeout' | 'unavailable' | 'cache'
export type ResponseMessage =
  | { type: 'progress'; percent: number }
  | { type: 'ready' }
  | { type: 'error'; reason: LabError }
  | { type: 'scores'; serial: number; scores: ProjectScores }
