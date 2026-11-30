import type { IslandJournalEntry, World } from '../types/simulation'

const capacity = 120
const repeatInterval = 10

/** Snapshot an occurrence at simulation time, including during offline catch-up. */
export function recordIslandEvent(
  world: World, category: IslandJournalEntry['category'], message: string, humanId?: string,
): void {
  const text = message.trim()
  if (!text) return
  const journal = world.journal ??= []
  const at = world.elapsedSeconds
  if (category === 'human') {
    // Consecutive wolf bites or retellings can interleave with other island events.
    for (let index = journal.length - 1; index >= 0; index--) {
      const recent = journal[index]
      if (at - recent.at > repeatInterval) break
      if (recent.category === category && recent.humanId === humanId && recent.message === text) return
    }
  }
  journal.push(humanId === undefined ? { at, category, message: text } : { at, category, message: text, humanId })
  if (journal.length > capacity) journal.splice(0, journal.length - capacity)
}
