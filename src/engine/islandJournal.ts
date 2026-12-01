import type { Human, IslandJournalEntry, World } from '../types/simulation'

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
  world: World, category: IslandJournalEntry['category'], message: string, subject?: string | { newbornId: string } | { prayingHumanId: string },
  at = world.elapsedSeconds,
): void {
  const text = message.trim()
  if (!text) return
  const journal = world.journal ??= []
  const entry: IslandJournalEntry = { at, category, message: text }
  if (typeof subject === 'string') entry.humanId = subject
  else if (subject && 'prayingHumanId' in subject) {
    entry.humanId = subject.prayingHumanId
    entry.prayer = true
  } else if (subject) {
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
  // A pair of people can leave the population on the same tick, one from an earlier bite,
  // the other from the hunger sustained during the tick. Keep their times in order.
  let index = journal.length
  while (index > 0 && journal[index - 1].at > at) index--
  if (index === journal.length) journal.push(entry)
  else journal.splice(index, 0, entry)
  if (journal.length > capacity) journal.splice(0, journal.length - capacity)
}

/** Supplying the world also records this significant observation in the island's journal. */
export function logHuman(human: Human, text: string, world?: World): void {
  if (!text) return
  if (world) recordIslandEvent(world, 'human', `${human.name} ${text[0].toLocaleLowerCase('fr-FR')}${text.slice(1)}`, human.id)
  if (human.logs.at(-1) === text) return
  human.logs.push(text)
  if (human.logs.length > 10) human.logs.splice(0, human.logs.length - 10)
}
