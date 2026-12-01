import { useLayoutEffect, useRef, useState } from 'react'
import type { MaterialKind } from '../types/materials'
import { paintBrinePool, paintMaterial } from '../renderer/materialIllustration'
import {
  Bone,
  BookOpen,
  Circle,
  CircleAlert,
  ChevronDown,
  ChevronUp,
  CircleDot,
  CircleHelp,
  Droplets,
  Flame, Gem, GitBranch, Mountain, Wheat,
  Hexagon,
  Link2,
  PersonStanding,
  Rabbit,
  PawPrint,
  Cherry,
  Shirt,
  Skull,
  Sparkle,
  Sparkles,
  Spline,
  Waves,
  type LucideIcon,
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
  { title: 'Dépouille', color: '#b8a58d', icon: Skull },
  { title: 'Peau animale', color: '#cba376', icon: Shirt },
  { title: 'Ossements', color: '#e4d7b6', icon: Bone },
] as const

export const mapWaters = [
  { title: 'Source d’eau douce', color: '#91dfd3', icon: Droplets },
  { title: 'Lac d’eau douce', color: '#72c7c2', icon: CircleDot },
  { title: 'Rivière d’eau douce', color: '#87d6d5', icon: Spline },
  { title: 'Mer salée', color: '#8bb2d0', icon: Waves },
] as const

export const mapMaterials = [
  { kind: 'stone', title: 'Pierre', icon: Mountain, color: '#b7bab1', text: 'Le galet gris est un objet ramassable, distinct du relief rocheux.' },
  { kind: 'branch', title: 'Branche', icon: GitBranch, color: '#cba17a', text: 'Le bois tombé garde son origine quand la branche provient d’un arbre identifié.' },
  { kind: 'fiber', title: 'Fibre végétale', icon: Wheat, color: '#dfc98b', text: 'Les brins clairs représentent une matière souple que les humains peuvent essayer d’assembler.' },
  { kind: 'bone', title: 'Os détaché', icon: Bone, color: '#ecdfbd', text: 'Un os détaché du squelette peut être transporté. Sa fiche indique la dépouille d’origine.' },
  { kind: 'hide', title: 'Peau détachée', icon: Shirt, color: '#c9a67d', text: 'Une peau peut être transportée, déposée ou portée sur les épaules.' },
  { kind: 'salt', title: 'Cristaux de sel', icon: Gem, color: '#e7e5cd', text: 'Les cristaux clairs peuvent apparaître au sol quand une saumure se concentre.' },
  { kind: 'charcoal', title: 'Charbon de bois', icon: Flame, color: '#93978a', text: 'Le bois exposé au feu assez longtemps peut se transformer en charbon.' },
  { kind: 'clay', title: 'Argile', icon: CircleDot, color: '#ca906d', text: 'Le dépôt ocre contient des minéraux argileux. Touchez-le pour en voir la masse et la composition.' },
  { kind: 'mineral', title: 'Roche ferrugineuse', icon: Mountain, color: '#cf926c', text: 'Une roche sombre veinée d’ocre contient des minéraux riches en fer.' },
  { kind: 'pool', title: 'Bassin côtier', icon: Droplets, color: '#bbd7d0', text: 'Touchez la cuvette pour mesurer son eau et son sel. Une source créée dans le bassin dilue la saumure. Quand le bassin déborde, du sel peut être emporté.' },
] as const satisfies readonly { kind: MaterialKind | 'pool'; title: string; icon: LucideIcon; color: string; text: string }[]

function MaterialSwatch({ kind }: { kind: MaterialKind | 'pool' }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.resetTransform()
    ctx.clearRect(0, 0, 52, 40)
    ctx.setTransform(2, 0, 0, 2, 25, 26)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    if (kind === 'pool') paintBrinePool(ctx, { x: 0, y: 0, waterKg: 1 })
    else paintMaterial(ctx, { x: 0, y: 0, first: kind, wet: false })
  }, [kind])
  return <canvas aria-hidden="true" ref={ref} width={52} height={40} style={{width:26,height:20}} />
}

interface SignalKey {
  label: string
  icon: LucideIcon
  color: string
  symbol?: 'discovery' | 'transmission' | 'danger' | 'teaching'
  text: string
}

export const mapSignals: readonly SignalKey[] = [
  { label: 'Signaux de la carte', icon: Sparkles, color: '#79d3f4', text: 'Touchez Signaux dans la barre du haut pour afficher ou masquer les micro-icônes de découverte, de transmission et de blessure.' },
  { label: 'Découverte', icon: Sparkle, color: '#38bdf8', symbol: 'discovery', text: 'Une étoile cyan marque une découverte par expérience.' },
  { label: 'Transmission', icon: Link2, color: '#7dd3fc', symbol: 'transmission', text: 'Un lien bleu suit un témoignage humain, un appel entre animaux ou le transport de pollen entre deux arbres.' },
  { label: 'Blessure', icon: CircleAlert, color: '#ff7670', symbol: 'danger', text: 'Un point d’exclamation rouge indique une perte de santé.' },
  { label: 'Éclat de révélation', icon: Circle, color: '#fbbf49', symbol: 'teaching', text: 'Des cercles dorés s’élargissent pendant 1,5 seconde quand vous enseignez directement des savoirs ou des mots à un humain.' },
  { label: 'Halo du destinataire', icon: Circle, color: '#fbbf49', text: 'Un halo doré entoure toute sa vie l’humain à qui vous avez enseigné directement. Il reste visible en pause et quand les micro-icônes sont masquées. Le calque Habitants et ressources l’affiche avec sa silhouette.' },
]

const legendTabs = [['terrain', 'Biomes'], ['water', 'Eaux'], ['entities', 'Entités'], ['materials', 'Objets'], ['signals', 'Signaux']] as const

export function MapLegend({ onGuide }: { onGuide: () => void }) {
  const [open, setOpen] = useState(
    () => window.matchMedia('(min-width: 740px) and (min-height: 580px)').matches,
  )
  const [tab, setTab] = useState<typeof legendTabs[number][0]>('terrain')
  return (
    <aside className={'legend glass' + (open ? ' is-open' : '')} data-tab={tab}>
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
          {tab === 'signals' ? <ul className="legend-signals">
            {mapSignals.map(({ label, color, icon: Icon, symbol, text }) => (
              <li key={label}>
                <span aria-hidden="true" className="guide-icon legend-signal-icon" data-symbol={symbol} style={{ color }}>
                  {symbol ? <span className="guide-symbol" /> : <Icon size={17} />}
                </span>
                <div><strong>{label}</strong><p>{text}</p></div>
              </li>
            ))}
          </ul> : tab === 'materials' ? <ul className="legend-rows legend-materials">
            {mapMaterials.map(({title,kind}) => <li key={kind}><MaterialSwatch kind={kind} />{title}</li>)}
          </ul> : <ul className="legend-rows">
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
          </ul>}
          {tab === 'water' && <p className="mx-3 mb-3 text-xs leading-relaxed text-[#c4d2cc]">
            Entrer dans une rivière ou un haut-fond mouille le corps. Dans la fiche d’un humain, suivez son humidité après sa sortie de l’eau.
          </p>}
          {tab === 'entities' && <p className="mx-3 mb-3 text-xs leading-relaxed text-[#c4d2cc]">
            Inspectez une silhouette pour consulter sa famille. Le filtre Naissances du journal de l’île permet de retrouver les enfants et les petits.
          </p>}
          {tab === 'materials' && <p className="mx-3 mb-3 text-xs leading-relaxed text-[#c4d2cc]">
            Avec Inspecter, touchez un objet au sol. Deux formes superposées représentent un assemblage. Ces objets apparaissent avec le calque Habitants et ressources.
          </p>}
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
