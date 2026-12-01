import { useId, useState } from 'react'
import { BookOpenText, Leaf, ScanEye, Sparkles, UsersRound } from 'lucide-react'
import { seasonAt, type Climate } from '../engine/climate'
import { formatWorldYear, worldAgeYears } from '../engine/time'
import { journalNewborn } from '../engine/islandJournal'
import type { Human, IslandJournalEntry } from '../types/simulation'
import { CloseObservation, ObservationDialog } from './InspectorSheet'

interface JournalProps {
  entries: readonly IslandJournalEntry[]
  humans: readonly Human[]
  onInspect(id: string, initialTab?: 'Paroles'): void
  onClose(): void
}

const filters = [['all', 'Tous'], ['human', 'Humains'], ['divine', 'Divin'], ['nature', 'Nature'], ['birth', 'Naissances'], ['prayer', 'Prières']] as const
const categories = {
  human: { name: 'Humains', icon: UsersRound }, divine: { name: 'Divin', icon: Sparkles }, nature: { name: 'Nature', icon: Leaf },
} as const
const seasons = { spring: 'printemps', summer: 'été', autumn: 'automne', winter: 'hiver' } satisfies Record<Climate['season'], string>
const seconds = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

function islandDate(at: number): string {
  return `${formatWorldYear(worldAgeYears(at))} · ${seasons[seasonAt(at)]} · ${seconds.format(at)} s`
}

export function IslandJournalSheet({ entries, humans, onInspect, onClose }: JournalProps) {
  const title = useId()
  const [filter, setFilter] = useState<typeof filters[number][0]>('all')
  const living = new Map(humans.filter(person => person.health > 0).map(person => [person.id, person]))
  const duplicates = new Map<string, number>()
  const rows = entries.slice(-120).flatMap(entry => {
    const newborn = journalNewborn(entry)
    if (filter !== 'all' && filter !== entry.category && !(filter === 'birth' && newborn) && !(filter === 'prayer' && entry.prayer)) return []
    // Repeated divine actions can share both the same text and the same paused instant.
    const signature = `${entry.at}/${entry.category}/${entry.humanId ?? ''}/${entry.message}`
    const count = duplicates.get(signature) ?? 0
    duplicates.set(signature, count + 1)
    return [{ entry, newborn, key: signature + '/' + count }]
  }).reverse()

  return (
    <ObservationDialog variant="island-journal" titleId={title} onClose={onClose}>
      <header className="obs-head">
        <span className="obs-seal"><BookOpenText aria-hidden="true" /></span>
        <div className="obs-head-copy"><h2 id={title}>Journal de l’île</h2></div>
        <CloseObservation onClose={onClose} />
      </header>
      <div className="island-journal-filters" role="group" aria-label="Filtrer les événements">
        {filters.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={id === filter} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      <section className="obs-scroll island-journal-content" aria-label="Événements récents" tabIndex={0}>
        {rows.length === 0 ? <p className="obs-empty">{filter === 'prayer' ? 'Aucune prière dans les événements récents.' : filter === 'birth' ? 'Aucune naissance dans les événements récents.' : entries.length
          ? 'Aucun événement dans cette catégorie.' : 'Aucun événement consigné pour le moment.'}</p> :
          <ol className="island-journal-list">
            {rows.map(({ entry, newborn, key }) => {
              const { icon: Icon, name } = categories[entry.category]
              const human = entry.humanId ? living.get(entry.humanId) : undefined
              return (
                <li key={key} data-category={entry.category}>
                  <Icon size={16} aria-hidden="true" />
                  <div>
                    <p className="island-journal-meta"><strong>{name}</strong>
                      <time dateTime={`PT${entry.at.toFixed(2)}S`}>{islandDate(entry.at)}</time>
                    </p>
                    <p>{entry.message}</p>
                    {newborn ? <button type="button" className="island-journal-person" onClick={() => onInspect(newborn)}>
                      <ScanEye size={14} aria-hidden="true" />{entry.category === 'nature' ? 'Voir la fiche du petit' : 'Voir la fiche de l’enfant'}
                    </button> : human && <button type="button" className="island-journal-person"
                      onClick={() => onInspect(human.id, entry.prayer ? 'Paroles' : undefined)}>
                      <ScanEye size={14} aria-hidden="true" />{entry.prayer ? 'Ouvrir les paroles de' : 'Inspecter'} {human.name}
                    </button>}
                  </div>
                </li>
              )
            })}
          </ol>}
      </section>
    </ObservationDialog>
  )
}
