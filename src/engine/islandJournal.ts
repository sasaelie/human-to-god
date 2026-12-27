import type { Animal, Human, IslandJournalEntry, World } from '../types/simulation'
import { individualLabel } from './family'

const capacity = 120
const repeatInterval = 10
const damageAmount = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

export function healthPointsLost(loss: number): string {
  if (loss < 0.01) return 'moins de 0,01 point de santé'
  return `${damageAmount.format(loss)} ${loss < 2 ? 'point' : 'points'} de santé`
}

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
  world: World, category: IslandJournalEntry['category'], message: string, subject?: string | { individualId: string } | { newbornId: string } | { prayingHumanId: string },
  at = world.elapsedSeconds, distinctInjury = false,
): void {
  const text = message.trim()
  if (!text) return
  const journal = world.journal ??= []
  const entry: IslandJournalEntry = { at, category, message: text }
  if (typeof subject === 'string') entry.humanId = subject
  else if (subject && 'individualId' in subject) entry.individualId = subject.individualId
  else if (subject && 'prayingHumanId' in subject) {
    entry.humanId = subject.prayingHumanId
    entry.prayer = true
  } else if (subject) {
    entry.newbornId = subject.newbornId
    if (category === 'human') entry.humanId = subject.newbornId
  }
  if (category === 'human' && !distinctInjury) {
    // Retellings can interleave with other island events.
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
export function logHuman(human: Human, text: string, world?: World, at?: number): void {
  if (!text) return
  if (world) recordIslandEvent(world, 'human', `${human.name} ${text[0].toLocaleLowerCase('fr-FR')}${text.slice(1)}`, human.id, at)
  if (human.logs.at(-1) === text) return
  human.logs.push(text)
  if (human.logs.length > 10) human.logs.splice(0, human.logs.length - 10)
}

/** An actual dose is one occurrence. Repeated wording can describe separate injuries. */
export function logInjury(world: World, body: Human | Animal, text: string, at = world.elapsedSeconds): void {
  const logs = body.logs ??= []
  logs.push(text)
  if (logs.length > (body.kind === 'human' ? 10 : 6)) logs.shift()
  const label = individualLabel(body)
  const message = `${label} ${text[0].toLocaleLowerCase('fr-FR')}${text.slice(1)}`
  recordIslandEvent(world, body.kind === 'human' ? 'human' : 'nature', message,
    body.kind === 'human' ? body.id : { individualId: body.id }, at, true)
}
