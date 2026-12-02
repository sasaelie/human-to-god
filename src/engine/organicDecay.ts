import type { MaterialObject } from '../types/materials'

export const FRESH_DECAY_LIMIT = 0.32
const temperateLifetimeSeconds = 120

/** Attached and detached flesh undergo the same ageing from elapsed time and ambient temperature. */
export function decayStep(seconds: number, temperature: number): number {
  const temperatureFactor = Math.max(0.3, Math.min(1.55, 1 + (temperature - 15) * 0.03))
  return seconds * temperatureFactor / temperateLifetimeSeconds
}

export function advanceDecay(previous: number, change: number): number {
  const next = previous + change
  return next >= 1 - 1e-12 ? 1 : next
}

/** Other parts of an assembly survive the disappearance of a fully decomposed constituent. */
export function decomposeMeat(object: MaterialObject, progress: number): void {
  for (let i = object.parts.length - 1; i >= 0; i--) {
    const part = object.parts[i]
    if (part.kind !== 'meat') continue
    part.decay = advanceDecay(part.decay ?? 0, progress)
    if (part.decay === 1) object.parts.splice(i, 1)
  }
  if (object.parts.length && object.id !== object.parts[0].id) object.id = object.parts[0].id
}
