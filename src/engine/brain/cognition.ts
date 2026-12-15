import type { DNA } from '../../types/simulation'

/** Keep differences between temperaments. Neither DNA nor the upper bound changes. */
export function effectiveCuriosity(dna: Readonly<DNA>, illuminated = false): number {
  return evidenceGain(dna.curiosity, illuminated)
}

/** Give fresh evidence more weight, retaining the original bounds and the first observation. */
export function evidenceGain(base: number, illuminated = false): number {
  return illuminated ? base + 0.5 * base * (1 - base) : base
}

export function revisionRate(confidence: number, illuminated = false): number {
  const ordinary = 1 / (1 + 2 * confidence)
  // Already certain lessons (including divine knowledge) keep their normal revision rate.
  return evidenceGain(ordinary, illuminated && confidence < 1)
}
