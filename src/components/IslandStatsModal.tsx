import { useId, useState } from 'react'
import { CalendarDays, ChartNoAxesCombined, Dna, GitBranch, Hourglass, Library, PawPrint, Rabbit, Sprout, UsersRound } from 'lucide-react'
import type { IslandResourceStats, WorldStats } from '../types/simulation'
import type { IslandClock } from './worldDate'
import { practicalKinds } from '../engine/teaching'
import { formatAgeYears, formatWorldYear } from '../engine/time'
import { CloseObservation, describeTopic, knowledgeTopics, ObservationDialog, topicKeys, TraitProfile, waterTopics } from './InspectorSheet'

interface StatsProps {
  stats: WorldStats
  clock: IslandClock
  onClose(): void
}

function IslandResources({ rows }: { rows: IslandResourceStats[] }) {
  const [selectedId, setSelectedId] = useState('main')
  const selected = rows.find(row => row.id === selectedId) ?? rows[0]
  if (!selected) return null
  return (
    <section className="obs-island-resources">
      <div className="obs-resource-heading">
        <h3>Ressources par île</h3>
        <select aria-label="Île observée" value={selected.id} onChange={event => setSelectedId(event.currentTarget.value)}>
          {rows.map(island => <option key={island.id} value={island.id}>{island.name}</option>)}
        </select>
      </div>
      <dl className="obs-resource-water"><dt>Sources d’eau douce</dt><dd className="obs-number">{selected.springs}</dd></dl>
      <div className="obs-resource-groups">
        <div>
          <h4>Baies mûres · portions</h4>
          <dl className="obs-holders">
            <div><dt>Ambrées, comestibles</dt><dd className="obs-number">{selected.safeBerries}</dd></div>
            <div><dt>Pourpres, toxiques</dt><dd className="obs-number">{selected.toxicBerries}</dd></div>
          </dl>
        </div>
        <div>
          <h4>Objets libres sur terre ferme</h4>
          <dl className="obs-holders">
            <div><dt>Branches entières, éteintes</dt><dd className="obs-number">{selected.branches}</dd></div>
            <div><dt>Fibres</dt><dd className="obs-number">{selected.fibres}</dd></div>
            <div><dt>Pierres à feu</dt><dd className="obs-number">{selected.fireStones}</dd></div>
          </dl>
        </div>
      </div>
    </section>
  )
}

export function IslandStatsModal({ stats, clock, onClose }: StatsProps) {
  const title = useId()
  const ecology = [
    { name: 'Proies', count: stats.prey, icon: Rabbit },
    { name: 'Prédateurs', count: stats.predators, icon: PawPrint },
    { name: 'Plants mûrs', count: stats.ripePlants, icon: Sprout },
  ]
  const holders = [
    ...topicKeys.map(key => ({ ...knowledgeTopics[key], count: stats.knowledgeHolders[key] })),
    ...waterTopics.map(topic => ({ ...topic, count: stats.waterHolders?.[topic.key] ?? 0 })),
    ...practicalKinds.map(kind => ({ ...describeTopic(kind), count: stats.practicalHolders?.[kind] ?? 0 })),
  ]
  return (
    <ObservationDialog variant="stats" titleId={title} onClose={onClose}>
      <header className="obs-head">
        <span className="obs-seal"><ChartNoAxesCombined aria-hidden="true" /></span>
        <div className="obs-head-copy"><p className="obs-eyebrow">Observatoire</p>
          <h2 id={title}>Statistiques de l’archipel</h2>
        </div>
        <CloseObservation onClose={onClose} />
      </header>
      <div className="obs-scroll obs-stats-body" tabIndex={0} aria-label="Données de l’archipel">
        <dl className="obs-census">
          <div><dt><UsersRound size={16} aria-hidden="true" />Population humaine</dt><dd>{stats.population}</dd></div>
          <div><dt><GitBranch size={16} aria-hidden="true" />Génération maximale</dt><dd>{stats.maxGeneration}</dd></div>
        </dl>
        <dl className="obs-world-calendar">
          <div><dt><CalendarDays size={16} aria-hidden="true" />Jour de l’année</dt><dd>{clock.day} sur 365 · {clock.hour} h</dd></div>
          <div><dt><Hourglass size={16} aria-hidden="true" />Âge du monde</dt><dd>{formatAgeYears(stats.ageYears)}</dd></div>
          <div><dt><CalendarDays size={16} aria-hidden="true" />Année atteinte</dt><dd>{formatWorldYear(stats.ageYears)}</dd></div>
        </dl>
        <dl className="obs-ecology">
          {ecology.map(({ name, count, icon: Icon }) => (
            <div key={name}><dt><Icon size={15} aria-hidden="true" />{name}</dt><dd>{count}</dd></div>
          ))}
        </dl>
        <IslandResources rows={stats.islandResources} />
        <div className="obs-stats-columns">
          <section>
            <h3><Dna size={17} aria-hidden="true" />ADN moyen</h3>
            {stats.meanDNA ? <TraitProfile dna={stats.meanDNA} /> : <p className="obs-empty">Aucun humain vivant.</p>}
          </section>
          <section>
            <h3><Library size={17} aria-hidden="true" />Détenteurs de savoirs</h3>
            <dl className="obs-holders">
              {holders.map(({ name, icon: Icon, colour, count }) => (
                <div key={name}>
                  <dt><Icon size={15} color={colour} aria-hidden="true" />{name}</dt>
                  <dd className="obs-number" aria-label={`${count} sur ${stats.population}`}>
                    {count} <span>/ {stats.population}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </ObservationDialog>
  )
}
