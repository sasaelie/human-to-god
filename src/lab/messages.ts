import type { ProjectQuestion } from '../engine/illumination/projectObservation'
import type { Vote } from './choice'

export type Request = { type: 'load' } | { type: 'compare'; serial: number; question: ProjectQuestion }
export type LabError = 'quota' | 'runtime' | 'download' | 'timeout' | 'unavailable' | 'cache'
export type ResponseMessage =
  | { type: 'progress'; percent: number }
  | { type: 'ready' }
  | { type: 'error'; reason: LabError }
  | { type: 'votes'; serial: number; first: Vote; reverse: Vote }
