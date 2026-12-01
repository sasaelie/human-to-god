import type { IslandJournalEntry, World } from '../types/simulation'

const capacity = 120
const repeatInterval = 10

/** Older journals saved the animal's serial number only in the birth announcement. */
export function journalNewborn(entry: IslandJournalEntry): string | undefined {
  if (entry.newbornId) return entry.newbornId
  if (entry.category === 'human' && entry.message.includes(' ont eu un enfant, ')) return entry.humanId
  if (entry.category !== 'nature') return
  const birth = / ont eu un petit, (?:Lapin|Cerf|Loup) n°(\d+) \(génération \d+\)\.$/u.exec(entry.message)
  return birth ? `animal-${birth[1]}` : undefined
}

/** Snapshot an occurrence at simulation time, including during offline catch-up. */
export function recordIslandEvent(
  world: World, category: IslandJournalEntry['category'], message: string, subject?: string | { newbornId: string },
): void {
  const text = message.trim()
  if (!text) return
  const journal = world.journal ??= []
  const at = world.elapsedSeconds
  const entry: IslandJournalEntry = { at, category, message: text }
  if (typeof subject === 'string') entry.humanId = subject
  else if (subject) {
    entry.newbornId = subject.newbornId
    if (category === 'human') entry.humanId = subject.newbornId
  }
  if (category === 'human') {
    // Consecutive wolf bites or retellings can interleave with other island events.
    for (let index = journal.length - 1; index >= 0; index--) {
      const recent = journal[index]
      if (at - recent.at > repeatInterval) break
      if (recent.category === category && recent.humanId === entry.humanId && recent.message === text) return
    }
  }
  journal.push(entry)
  if (journal.length > capacity) journal.splice(0, journal.length - capacity)
}
