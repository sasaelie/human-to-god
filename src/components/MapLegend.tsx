import { useState } from 'react'
import {
  Bone,
  BookOpen,
  ChevronDown,
  ChevronUp,
  CircleDot,
  CircleHelp,
  Droplets,
  Hexagon,
  PersonStanding,
  Rabbit,
  PawPrint,
  Cherry,
  Spline,
  Waves,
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
  { title: 'Dépouille', color: '#e4d7b6', icon: Bone },
] as const

export const mapWaters = [
  { title: 'Source d’eau douce', color: '#91dfd3', icon: Droplets },
  { title: 'Lac d’eau douce', color: '#72c7c2', icon: CircleDot },
  { title: 'Rivière d’eau douce', color: '#87d6d5', icon: Spline },
  { title: 'Mer salée', color: '#8bb2d0', icon: Waves },
] as const

const legendTabs = [['terrain', 'Biomes'], ['water', 'Eaux'], ['entities', 'Entités']] as const

export function MapLegend({ onGuide }: { onGuide: () => void }) {
  const [open, setOpen] = useState(
    () => window.matchMedia('(min-width: 740px) and (min-height: 580px)').matches,
  )
  const [tab, setTab] = useState<typeof legendTabs[number][0]>('terrain')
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
          <div className="legend-tabs" role="group" aria-label="Contenu de la légende">
            {legendTabs.map(([key, title]) => (
              <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{title}</button>
            ))}
          </div>
          <ul className="legend-rows">
            {tab === 'terrain'
              ? mapBiomes.map(([title, color]) => (
                  <li key={title}>
                    <Hexagon className="biome-swatch" size={14} style={{ fill: color }} />
                    <span>{title}</span>
                  </li>
                ))
              : (tab === 'water' ? mapWaters : mapEntities).map(({ title, color, icon: Icon }) => (
                  <li key={title}>
                    <Icon size={15} style={{ color }} aria-hidden="true" />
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
