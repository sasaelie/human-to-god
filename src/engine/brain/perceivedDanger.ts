export const minimumDangerPressure = 0.06

/** Negative experiences gain urgency with proximity, vulnerability and individual caution. */
export function dangerPressure(evidence: number, caution: number, health: number, distance: number): number {
  if (evidence <= 0) return 0
  const risk = evidence * (0.55 + caution + 0.35 * (1 - health / 100))
  return risk * (1 - distance / (1.8 + 9 * risk))
}
