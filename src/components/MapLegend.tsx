import { useState } from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Hexagon,
  PersonStanding,
  Rabbit,
  PawPrint,
  Cherry,
} from 'lucide-react'

export const mapBiomes = [
  ['Eau profonde', '#1b3b4b'],
  ['Eau peu profonde', '#28536b'],
  ['Plage', '#e6d5b8'],
  ['Prairie', '#6b8e63'],
  ['Forêt', '#3e5c45'],
  ['Rochers', '#64748b'],
] as const

export const mapEntities = [
  { title: 'Humain', color: '#fef3c7', icon: PersonStanding },
  { title: 'Proie', color: '#d6d3d1', icon: Rabbit },
  { title: 'Prédateur', color: '#eb8d7d', icon: PawPrint },
  { title: 'Baie ambre', color: '#f59e0b', icon: Cherry },
  { title: 'Baie pourpre', color: '#b785e1', icon: Cherry },
] as const

export function MapLegend({ onGuide }: { onGuide: () => void }) {
  const [open, setOpen] = useState(
    () => window.matchMedia('(min-width: 740px) and (min-height: 580px)').matches,
  )
  const [tab, setTab] = useState<'terrain' | 'entities'>('terrain')
  return (
    <aside className={'legend glass' + (open ? ' is-open' : '')}>
      <button
        type="button"
        className="legend-title"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="legend-content"
      >
        <BookOpen size={16} />
        <span>Légende</span>
        {open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      </button>
      {open && (
        <div id="legend-content">
          <div className="legend-tabs" aria-label="Contenu de la légende">
            <button aria-pressed={tab === 'terrain'} onClick={() => setTab('terrain')}>
              Biomes
            </button>
            <button aria-pressed={tab === 'entities'} onClick={() => setTab('entities')}>
              Entités
            </button>
          </div>
          <ul className="legend-rows">
            {tab === 'terrain'
              ? mapBiomes.map(([title, color]) => (
                  <li key={title}>
                    <Hexagon className="biome-swatch" size={14} style={{ fill: color }} />
                    <span>{title}</span>
                  </li>
                ))
              : mapEntities.map(({ title, color, icon: Icon }) => (
                  <li key={title}>
                    <Icon size={15} style={{ color }} />
                    <span>{title}</span>
                  </li>
                ))}
          </ul>
          <button type="button" className="legend-guide-link" aria-haspopup="dialog" onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            onGuide()
          }}>
            <CircleHelp size={15} aria-hidden="true" />Guide de jeu
          </button>
        </div>
      )}
    </aside>
  )
}
