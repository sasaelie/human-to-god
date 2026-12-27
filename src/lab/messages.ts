import type { ProjectQuestion } from '../engine/illumination/projectObservation'
import type { ProjectScores } from './choice'
import type { Part } from './assets'

export type Request =
  | { type: 'load' }
  | { type: 'evaluate'; serial: number; question: ProjectQuestion }
export type LabError = 'quota' | 'runtime' | 'download' | 'timeout' | 'unavailable' | 'cache' | 'access' | 'integrity' | 'storage'
export type ResponseMessage =
  | { type: 'progress'; percent: number }
  | { type: 'ready' }
  | { type: 'error'; reason: LabError; part?: Part }
  | { type: 'scores'; serial: number; scores: ProjectScores }
