import type { Remains } from '../types/simulation'

/** Reserve the serial even if this was the last animal with a given ID on an old save. */
export function reserveSerial(current: number, id: string, prefix: string): number {
  if (!id.startsWith(prefix)) return current
  const used = Number(id.slice(prefix.length))
  return Number.isSafeInteger(used) && used > 0 ? Math.max(current, used + 1) : current
}

export function nextSerial(
  entities: readonly { id: string }[], prefix: string, counter = 1, remains?: readonly Remains[],
): number {
  let next = Math.max(1, Number.isSafeInteger(counter) ? counter : 1)
  for (const entity of entities) next = reserveSerial(next, entity.id, prefix)
  if (remains) for (const body of remains) next = reserveSerial(next, body.sourceId, prefix)
  return next
}
