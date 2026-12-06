import { useState } from 'react'
import { MapPin } from 'lucide-react'
import { readLocationSightings } from '../engine/brain/legacyLocationMemory'
import type { LocationSighting } from '../engine/brain/resourceSightings'
import { animalNames } from '../engine/family'
import { treeSpeciesNames } from '../engine/forest'
import { implementNames } from '../engine/implementUse'
import { materialNames } from '../engine/materials'
import type { Human } from '../types/simulation'
import { formatIslandDuration } from './worldDate'

const families = {
  material: 'Matières et outils', tree: 'Arbres', food: 'Buissons', water: 'Eaux',
  animal: 'Animaux', remains: 'Dépouilles', human: 'Humains', shelter: 'Abris', fire: 'Feux', canoe: 'Pirogues',
} satisfies Record<LocationSighting['family'], string>
const tools = { ...implementNames, basket: 'panier', barkGuard: 'protection en écorce' }
const forms = { attached: 'à prélever', tool: 'outil', deposit: 'gisement', loose: 'au sol', composite: 'assemblage' }
const foodStages = { raw: 'crue', cooked: 'cuite', spoiled: 'avariée' }
const coord = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const pageSize = 6

function nameOf(site: LocationSighting): string {
  switch (site.family) {
    case 'material': {
      const material = site.foodStage ? 'viande ' + foodStages[site.foodStage] : materialNames[site.kind]
      if (site.tool) return tools[site.tool] + ' · ' + material
      return site.form && site.form !== 'loose' ? material + ' · ' + forms[site.form] : material
    }
    case 'food': return site.kind === 'berry_safe' ? 'Buisson ambré' : 'Buisson pourpre'
    case 'water': return 'Point d’eau'
    case 'animal': return animalNames[site.kind]
    case 'remains': return site.kind === 'human' ? 'Dépouille humaine' : 'Dépouille · ' + animalNames[site.kind]
    case 'tree': return treeSpeciesNames[site.kind]
    case 'shelter': return site.kind === 'cave' ? 'Grotte' : 'Cabane'
    case 'human': return 'Humain'
    case 'fire': return 'Feu'
    case 'canoe': return 'Pirogue'
  }
}

function statusOf(site: LocationSighting): string {
  if (site.checkedEmptyAt !== undefined) return 'Lieu revu vide'
  if (site.stock === 'depleted') return 'Stock vu épuisé'
  if (site.stock === 'carried') return 'Vu porté'
  if (site.directPathBlocked) return 'Passage direct bloqué'
  if (site.family === 'animal' || site.family === 'human') return 'Dernier passage observé'
  return 'Vu sur place'
}

export function ObservedResources({ human, at }: { human: Human; at: number }) {
  const [family, setFamily] = useState('all')
  const [expanded, setExpanded] = useState(false)
  const sites = readLocationSightings(human) ?? []
  const options = Object.entries(families).filter(([key]) => sites.some(site => site.family === key))
  const filter = options.some(([key]) => key === family) ? family : 'all'
  const timeOf = (site: LocationSighting) => site.checkedEmptyAt ?? site.seenAt
  const filtered = sites.filter(site => filter === 'all' || site.family === filter).sort((a, b) => timeOf(b) - timeOf(a))
  return <section className="obs-sightings">
    <h3>Ressources aperçues</h3>
    {!sites.length && <p>Aucun emplacement observé pour le moment.</p>}
    {options.length > 1 && <label>Afficher
      <select value={filter} onChange={event => { setFamily(event.target.value); setExpanded(false) }}>
        <option value="all">Toutes les observations ({sites.length})</option>
        {options.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>}
    <ul className="obs-places">
      {(expanded ? filtered : filtered.slice(0, pageSize)).map(site => (
        <li key={site.family + '/' + (site.id ?? [site.kind, site.x, site.y].join('/'))}>
          <MapPin aria-hidden="true" size={17} />
          <div><strong>{nameOf(site)}</strong><span className="obs-number">x {coord.format(site.x)} · y {coord.format(site.y)}</span></div>
          <small>{statusOf(site)}<br />il y a {formatIslandDuration(Math.max(0, at - timeOf(site)))}</small>
        </li>
      ))}
    </ul>
    {filtered.length > pageSize && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Réduire la liste' : 'Voir les ' + (filtered.length - pageSize) + ' autres'}
    </button>}
  </section>
}
