import { DamageSummary } from './DamageSummary'
import { useId, useState } from 'react'
import { BookOpenText, Leaf, ScanEye, Sparkles, UsersRound } from 'lucide-react'
import { seasonAt, type Climate } from '../engine/climate'
import { formatIslandDate } from './worldDate'
import { journalNewborn } from '../engine/islandJournal'
import { archivedIndividual } from '../engine/family'
import type { FamilyRecord, Human, IslandJournalEntry, World } from '../types/simulation'
import { formatIndividualAge } from './formatIndividualAge'
import { CloseObservation, ObservationDialog } from './InspectorSheet'

interface JournalProps {
  entries: readonly IslandJournalEntry[]
  humans: readonly Human[]
  archive?: FamilyRecord[]
  calendar?: World['calendar']
  onInspect(id: string, initialTab?: 'Paroles'): void
  onClose(): void
}

const filters = [['all', 'Tous'], ['human', 'Humains'], ['divine', 'Divin'], ['nature', 'Nature'], ['birth', 'Naissances'], ['death', 'Décès'], ['prayer', 'Prières']] as const
const categories = {
  human: { name: 'Humains', icon: UsersRound }, divine: { name: 'Divin', icon: Sparkles }, nature: { name: 'Nature', icon: Leaf },
} as const
const seasons = { spring: 'printemps', summer: 'été', autumn: 'automne', winter: 'hiver' } satisfies Record<Climate['season'], string>
const seconds = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

function islandDate(at: number, calendar?: World['calendar']): string {
  return `${formatIslandDate(at, calendar)} · ${seasons[seasonAt(at, calendar)]} · ${seconds.format(at)} s`
}

function RecordedDeaths({ archive, calendar, onInspect }: Pick<JournalProps, 'archive' | 'calendar' | 'onInspect'>) {
  const [limit, setLimit] = useState(30)
  const recent: FamilyRecord[] = []
  for (let i = (archive?.length ?? 0) - 1; archive && i >= 0 && recent.length <= limit; i--) {
    if (archive[i].species === 'human' || archive[i].death) recent.push(archive[i])
  }
  if (!recent.length) return <p className="obs-empty">Aucun décès enregistré.</p>
  return <><ol className="island-journal-list">
    {recent.slice(0, limit).map(person => <li key={person.id} data-category={person.species === 'human' ? 'human' : 'nature'}>
      <BookOpenText size={16} aria-hidden="true" />
      <div>
        <p className="island-journal-meta"><strong>{person.label}</strong>{person.death && <time dateTime={`PT${person.death.at.toFixed(2)}S`}>{islandDate(person.death.at, calendar)}</time>}</p>
        <p>{person.death ? `A succombé ${person.death.cause}${person.death.age === undefined ? '' : ` à ${formatIndividualAge(person.death.age)}`}.` : 'Cause du décès inconnue dans cette archive.'}</p>
        <DamageSummary history={person.death?.healthHistory} brief />
        {person.death?.decisions?.length ? <p><strong>Dernière décision observée</strong> · {person.death.decisions.at(-1)}</p> : null}
        <button type="button" className="island-journal-person" onClick={() => onInspect(person.id)}><ScanEye size={14} aria-hidden="true" />Voir son journal et sa famille</button>
      </div>
    </li>)}
  </ol>{recent.length > limit && <button type="button" className="island-journal-person" onClick={() => setLimit(limit + 30)}>Afficher les décès plus anciens</button>}</>
}

export function IslandJournalSheet({ entries, humans, archive, calendar, onInspect, onClose }: JournalProps) {
  const title = useId()
  const [filter, setFilter] = useState<typeof filters[number][0]>('all')
  const living = new Map(humans.filter(person => person.health > 0).map(person => [person.id, person]))
  const duplicates = new Map<string, number>()
  const rows = entries.slice(-120).flatMap(entry => {
    const newborn = journalNewborn(entry)
    if (filter !== 'all' && filter !== entry.category && !(filter === 'birth' && newborn) && !(filter === 'prayer' && entry.prayer)) return []
    // Repeated divine actions can share both the same text and the same paused instant.
    const signature = `${entry.at}/${entry.category}/${entry.humanId ?? entry.individualId ?? ''}/${entry.message}`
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
      <section className="obs-scroll island-journal-content" aria-label={filter === 'death' ? 'Décès' : 'Événements récents'} tabIndex={0}>
        {filter === 'death' ? <RecordedDeaths archive={archive} calendar={calendar} onInspect={onInspect} /> : rows.length === 0 ? <p className="obs-empty">{filter === 'prayer' ? 'Aucune prière dans les événements récents.' : filter === 'birth' ? 'Aucune naissance dans les événements récents.' : entries.length
          ? 'Aucun événement dans cette catégorie.' : 'Aucun événement consigné pour le moment.'}</p> :
          <ol className="island-journal-list">
            {rows.map(({ entry, newborn, key }) => {
              const { icon: Icon, name } = categories[entry.category]
              const individualId = entry.individualId
              const human = entry.humanId ? living.get(entry.humanId) : undefined
              const deceased = !human && entry.humanId ? archivedIndividual({ familyArchive: archive }, entry.humanId) : undefined
              return (
                <li key={key} data-category={entry.category}>
                  <Icon size={16} aria-hidden="true" />
                  <div>
                    <p className="island-journal-meta"><strong>{name}</strong>
                      <time dateTime={`PT${entry.at.toFixed(2)}S`}>{islandDate(entry.at, calendar)}</time>
                    </p>
                    <p>{entry.message}</p>
                    {newborn ? <button type="button" className="island-journal-person" onClick={() => onInspect(newborn)}>
                      <ScanEye size={14} aria-hidden="true" />{entry.category === 'nature' ? 'Voir la fiche du petit' : 'Voir la fiche de l’enfant'}
                    </button> : individualId ? <button type="button" className="island-journal-person" onClick={() => onInspect(individualId)}>
                      <ScanEye size={14} aria-hidden="true" />Voir la fiche de l’individu
                    </button> : deceased ? <button type="button" className="island-journal-person" onClick={() => onInspect(deceased.id)}>
                      <ScanEye size={14} aria-hidden="true" />Voir le journal de {deceased.label}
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
