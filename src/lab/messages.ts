import type { ProjectQuestion } from '../engine/illumination/projectObservation'
import type { ProjectScores } from './choice'
import type { Part } from './assets'

// UTF-8 bytes of the JSON question, excluding the message envelope and the model files.
export const maxQuestionBytes = 1024
const encoder = new TextEncoder()

export function measureQuestion(question: ProjectQuestion): number | undefined {
  if (question.options.length !== 2 || (question.memories?.length ?? 0) > 2) return
  try {
    const text = JSON.stringify(question)
    if (text.length > maxQuestionBytes) return
    const size = encoder.encode(text).byteLength
    return size <= maxQuestionBytes ? size : undefined
  } catch {
    // Cycles cannot be a legitimate project summary.
    return
  }
}

export type Request =
  | { type: 'load' }
  | { type: 'evaluate'; serial: number; question: ProjectQuestion }
export type LabError = 'quota' | 'runtime' | 'download' | 'timeout' | 'unavailable' | 'cache' | 'access' | 'integrity' | 'storage' | 'question'
export type ResponseMessage =
  | { type: 'progress'; percent: number }
  | { type: 'ready' }
  | { type: 'error'; reason: LabError; part?: Part }
  | { type: 'scores'; serial: number; scores: ProjectScores }
