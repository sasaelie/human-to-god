/** Repeated 50 ms steps may leave picoseconds at the nominal end of a cooldown. */
export function remainingSeconds(timer: number, elapsed: number): number {
  const remaining = timer - elapsed
  return remaining > 1e-9 ? remaining : 0
}
