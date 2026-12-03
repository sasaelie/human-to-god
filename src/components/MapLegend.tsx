import { useLayoutEffect, useRef, useState } from 'react'
import type { CraftedImplementKind, MaterialKind } from '../types/materials'
import { paintHut, paintCanoe } from '../renderer/settlementIllustration'
import { paintCave, paintHearthBed, paintTorchFlame } from '../renderer/landmarkIllustration'
import { paintBrinePool, paintMaterial } from '../renderer/materialIllustration'
import { paintApparition } from '../renderer/apparitionIllustration'
import { paintTreeSwatch } from '../renderer/landscapeSymbols'
import { paintAnimalSwatch } from '../renderer/entityIllustration'
import { treeSpeciesNames } from '../engine/forest'
import { fauna } from '../engine/fauna'
import { animalSpecies, isAnimalSpecies, treeSpeciesKinds, type AnimalSpecies, type TreeSpecies } from '../types/simulation'
import {
  Axe, Bone, Beef, CloudFog, Hammer, House, Logs, Pickaxe, Sailboat, TreeDeciduous,
  BookOpen,
  Circle,
  CircleAlert,
  ChevronDown,
  ChevronUp,
  CircleDot,
  CircleHelp,
  Droplets,
  Feather, Flame, Gem, Ghost, GitBranch, Mountain, Orbit, Wheat, Zap,
  Hexagon,
  Link2,
  PersonStanding,
  Rabbit,
  PawPrint,
  Cherry,
  Shirt,
  ShoppingBasket, Shield, Skull,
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

export const mapGroundStates = [
  { title: 'Neige au sol', color: '#e8f2ed', text: 'Le voile blanc s’épaissit avec les chutes de neige. Lors du dégel, il se dissipe et l’eau de fonte humidifie le sol.' },
  { title: 'Sol sec', color: '#ca9e53', text: 'La teinte ocre apparaît quand le terrain perd son eau.' },
  { title: 'Sol humide', color: '#2d5d58', text: 'Les teintes sombres apparaissent là où la pluie ou la fonte a humidifié le terrain.' },
] as const

export const mapEntities = [
  { title: 'Ange', color: '#f6e8bc', icon: Feather },
  { title: 'Apparition inquiétante', color: '#b3a5cc', icon: Ghost },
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

export const mapLandmarks = [
  { kind: 'cutTree', title: 'Arbre en cours de coupe', icon: TreeDeciduous, color: '#dcb47d', text: 'Des copeaux clairs au pied du tronc signalent une entaille. Touchez l’arbre pour suivre la coupe.' },
  { kind: 'fallen', title: 'Tronc couché', icon: Logs, color: '#b08961', text: 'Le tronc repose près de la souche. Sa fiche indique la masse de bois qu’il reste à débiter.' },
  { kind: 'stump', title: 'Souche', icon: TreeDeciduous, color: '#d2ab77', text: 'La petite surface claire marque l’emplacement de l’arbre une fois le stock du tronc épuisé.' },
  { kind: 'cave', title: 'Grotte', icon: Mountain, color: '#b3b9a7', text: 'Repérez la voûte grise et son entrée sombre sur le calque Relief. Touchez la roche pour voir les places occupées par les humains et les animaux, ainsi que les objets et les aliments déposés.' },
  { kind: 'hut', title: 'Cabane', icon: House, color: '#d2b380', text: 'Les perches marquent le chantier. Le toit de la cabane achevée couvre cinq places. Touchez sa toiture avec Inspecter pour consulter les places libres et les noms des occupants.' },
  { kind: 'canoe', title: 'Pirogue', icon: Sailboat, color: '#c4a06e', text: 'Une coque de bois effilée flotte sur l’eau. Touchez son bord pour inspecter la pirogue et son pilote. Les pièces posées au chantier indiquent une construction en cours.' },
  { kind: 'hearth', title: 'Foyer', icon: Flame, color: '#ffac50', text: 'Une flamme entre deux bûches marque un foyer. Les habitants peuvent s’y réchauffer et y cuire leur viande. Touchez le feu pour voir son combustible et son contenu.' },
] as const

export const mapSensorySigns = [
  { title: 'Empreintes animales', icon: PawPrint, color: '#91aaa4', text: 'Zoomez sur la neige ou la boue pour voir les pas. Les doigts et les pointes des sabots indiquent le sens du passage. Les marques pâlissent en s’effaçant. Touchez-en une pour lire le sens et l’âge du passage.' },
  { title: 'Fumée de grotte', icon: CloudFog, color: '#cdc8b8', text: 'Un panache gris au-dessus de l’entrée signale de la fumée dans la grotte. Touchez sa voûte pour comparer l’entrée et le fond.' },
] as const

export const mapMaterials = [
  { kind: 'fireStone', title: 'Pierre à feu', icon: Gem, color: '#eed49a', text: 'Ce galet strié d’or peut être ramassé. Deux pierres à feu réunies au sol avec une branche sèche permettent d’allumer un foyer.' },
  { kind: 'torch', title: 'Branche enflammée', icon: Flame, color: '#ffab53', text: 'Une branche déposée sur les flammes peut prendre feu. Un habitant peut la reprendre et se déplacer avec elle tant qu’il reste du bois.' },
  { kind: 'meat', title: 'Viande crue', icon: Beef, color: '#cb8172', text: 'La portion rosée peut être transportée, déposée et consommée. Sur un foyer, elle commence à cuire.' },
  { kind: 'roast', title: 'Viande cuite', icon: Beef, color: '#ae7343', text: 'La portion brunie rassasie davantage à quantité égale. Touchez-la pour vérifier la cuisson et l’origine.' },
  { kind: 'stone', title: 'Pierre', icon: Mountain, color: '#b7bab1', text: 'Le galet gris est un objet ramassable, distinct du relief rocheux.' },
  { kind: 'branch', title: 'Branche', icon: GitBranch, color: '#cba17a', text: 'Le bois tombé garde son origine quand la branche provient d’un arbre identifié.' },
  { kind: 'billet', title: 'Bois débité', icon: Logs, color: '#d2ab77', text: 'Un billon présente une extrémité claire. Touchez-le pour retrouver l’arbre dont il provient.' },
  { kind: 'fiber', title: 'Fibre végétale', icon: Wheat, color: '#dfc98b', text: 'Les brins clairs représentent une matière souple que les humains peuvent essayer d’assembler.' },
  { kind: 'bone', title: 'Os détaché', icon: Bone, color: '#ecdfbd', text: 'Un os détaché du squelette peut être transporté. Sa fiche indique la dépouille d’origine.' },
  { kind: 'hide', title: 'Peau détachée', icon: Shirt, color: '#c9a67d', text: 'Une peau peut être transportée, déposée ou portée sur les épaules.' },
  { kind: 'basket', title: 'Panier tressé', icon: ShoppingBasket, color: '#c4a26c', text: 'La fibre façonnée en panier conserve son origine. Un panier déposé peut encore contenir une baie.' },
  { kind: 'barkGuard', title: 'Brassard d’écorce', icon: Shield, color: '#a07f59', text: 'Un humain peut façonner une branche en protection et la porter ou la laisser au sol.' },
  { kind: 'scraper', title: 'Racloir', icon: Gem, color: '#bab9a6', text: 'L’outil court et clair facilite le prélèvement de viande sur une dépouille.' },
  { kind: 'mallet', title: 'Maillet', icon: Hammer, color: '#bc9667', text: 'Sa silhouette épaisse présente une large tête. Le maillet facilite le travail de construction.' },
  { kind: 'stoneAxe', title: 'Hache de pierre', icon: Axe, color: '#acb9b3', text: 'Cette pierre façonnée sert à couper un arbre puis à débiter son tronc. La fiche de l’outil indique son usure.' },
  { kind: 'huntingStaff', title: 'Bâton de chasse', icon: Pickaxe, color: '#c49a64', text: 'Le long bâton accompagne la chasse. Ouvrez sa fiche dans les objets de son porteur pour voir ses utilisations restantes.' },
  { kind: 'salt', title: 'Cristaux de sel', icon: Gem, color: '#e7e5cd', text: 'Les cristaux clairs peuvent apparaître au sol quand une saumure se concentre.' },
  { kind: 'charcoal', title: 'Charbon de bois', icon: Flame, color: '#93978a', text: 'Le bois exposé au feu assez longtemps peut se transformer en charbon.' },
  { kind: 'clay', title: 'Argile', icon: CircleDot, color: '#ca906d', text: 'Le dépôt ocre contient des minéraux argileux. Touchez-le pour en voir la masse et la composition.' },
  { kind: 'mineral', title: 'Roche ferrugineuse', icon: Mountain, color: '#cf926c', text: 'Une roche sombre veinée d’ocre contient des minéraux riches en fer.' },
  { kind: 'pool', title: 'Bassin côtier', icon: Droplets, color: '#bbd7d0', text: 'Touchez la cuvette pour mesurer son eau et son sel. Une source créée dans le bassin dilue la saumure. Quand le bassin déborde, du sel peut être emporté.' },
] as const satisfies readonly { kind: MaterialKind | CraftedImplementKind | 'pool' | 'basket' | 'barkGuard' | 'torch' | 'fireStone' | 'roast' | 'billet'; title: string; icon: LucideIcon; color: string; text: string }[]

function MaterialSwatch({ kind }: { kind: typeof mapMaterials[number]['kind'] | typeof mapLandmarks[number]['kind'] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.resetTransform()
    ctx.clearRect(0, 0, 52, 40)
    ctx.setTransform(2, 0, 0, 2, 25, 26)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    if (kind === 'cave') {
      ctx.setTransform(1.76, 0, 0, 1.76, 26, 29)
      paintCave(ctx)
    } else if (kind === 'hut' || kind === 'canoe') {
      ctx.setTransform(1.48, 0, 0, 1.48, 26, kind === 'hut' ? 28 : 20)
      if (kind === 'hut') paintHut(ctx, true)
      else paintCanoe(ctx, true)
    } else if (kind === 'cutTree' || kind === 'fallen' || kind === 'stump') {
      if (kind === 'cutTree') ctx.setTransform(.38, 0, 0, .38, 26, 38)
      else if (kind === 'fallen') ctx.setTransform(.49, 0, 0, .49, 11, 27)
      else ctx.setTransform(1, 0, 0, 1, 26, 26)
      paintTreeSwatch(ctx, kind === 'cutTree' ? 'oak' : kind, kind === 'cutTree')
    } else if (kind === 'scraper' || kind === 'mallet' || kind === 'huntingStaff' || kind === 'stoneAxe') {
      paintMaterial(ctx, { x: 0, y: 0, first: kind === 'huntingStaff' ? 'branch' : 'stone', implement: kind, wet: false })
    } else if (kind === 'billet') {
      paintMaterial(ctx, { x: 0, y: 0, first: 'branch', billet: true, wet: false })
    } else if (kind === 'hearth') {
      paintHearthBed(ctx)
      paintTorchFlame(ctx)
    } else if (kind === 'torch' || kind === 'fireStone' || kind === 'roast') {
      if (kind === 'torch') ctx.setTransform(1.7, 0, 0, 1.7, 25, 30)
      paintMaterial(ctx, { x: 0, y: 0, first: kind === 'torch' ? 'branch' : kind === 'roast' ? 'meat' : 'stone',
        wet: false, burning: kind === 'torch', fireStone: kind === 'fireStone', cooking: kind === 'roast' ? 'cooked' : undefined })
    } else if (kind === 'pool') paintBrinePool(ctx, { x: 0, y: 0, waterKg: 1 })
    else if (kind === 'basket' || kind === 'barkGuard') paintMaterial(ctx, { x: 0, y: 0, first: kind === 'basket' ? 'fiber' : 'branch', tool: kind, wet: false })
    else paintMaterial(ctx, { x: 0, y: 0, first: kind, wet: false })
  }, [kind])
  return <canvas aria-hidden="true" ref={ref} width={52} height={40} style={{width:26,height:20}} />
}

function ApparitionSwatch({ angel }: { angel: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.resetTransform()
    ctx.clearRect(0, 0, 64, 48)
    ctx.setTransform(1.7, 0, 0, 1.7, 32, 43)
    paintApparition(ctx, angel ? 'angel' : 'dread')
  }, [angel])
  return <canvas aria-hidden="true" ref={ref} width={64} height={48} style={{width:32,height:24}} />
}

function SpeciesSwatch({ species }: { species: AnimalSpecies | TreeSpecies }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.resetTransform()
    ctx.clearRect(0, 0, 64, 48)
    if (isAnimalSpecies(species)) {
      ctx.setTransform(1.7, 0, 0, 1.7, 32, 43)
      paintAnimalSwatch(ctx, species)
    } else {
      ctx.setTransform(.45, 0, 0, .45, 32, 45)
      paintTreeSwatch(ctx, species)
    }
  }, [species])
  return <canvas aria-hidden="true" ref={ref} width={64} height={48} style={{width:32,height:24}} />
}

interface SignalKey {
  label: string
  icon: LucideIcon
  color: string
  symbol?: 'discovery' | 'transmission' | 'danger' | 'teaching'
  text: string
}

export const mapSignals: readonly SignalKey[] = [
  { label: 'Foudre', icon: Zap, color: '#ffdb84', text: 'L’éclair marque le point frappé. La jauge avant l’impact donne le pourcentage de charge.' },
  { label: 'Astéroïde et cratère', icon: Orbit, color: '#e5b383', text: 'Une traînée indique la chute. Plus la charge est élevée, plus le cratère terrestre est large et profond.' },
  { label: 'Tsunami', icon: Waves, color: '#a4f0e2', text: 'Les anneaux marquent la naissance de la vague. Sa crête claire suit l’eau qui avance depuis la mer. Une charge élevée porte la vague plus loin et lui permet de franchir des terrains plus hauts.' },
  { label: 'Signaux de la carte', icon: Sparkles, color: '#79d3f4', text: 'Touchez Signaux dans la barre du haut pour afficher ou masquer les micro-icônes de découverte, de transmission et de blessure.' },
  { label: 'Découverte', icon: Sparkle, color: '#38bdf8', symbol: 'discovery', text: 'Une étoile cyan marque une découverte par expérience.' },
  { label: 'Transmission', icon: Link2, color: '#7dd3fc', symbol: 'transmission', text: 'Un lien bleu suit un témoignage humain, un appel entre animaux ou le transport de pollen entre deux arbres.' },
  { label: 'Blessure', icon: CircleAlert, color: '#ff7670', symbol: 'danger', text: 'Un point d’exclamation rouge indique une perte de santé.' },
  { label: 'Éclat de révélation', icon: Circle, color: '#fbbf49', symbol: 'teaching', text: 'Des cercles dorés s’élargissent pendant 1,5 seconde quand un humain reçoit l’Illumination.' },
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
          </ul> : tab === 'entities' ? <ul className="legend-rows legend-species" tabIndex={0} aria-label="Silhouettes de la carte">
            {animalSpecies.map(species => <li key={species}><SpeciesSwatch species={species} />{fauna[species].label}</li>)}
            {treeSpeciesKinds.map(species => <li key={species}><SpeciesSwatch species={species} />{treeSpeciesNames[species]}</li>)}
            {mapEntities.filter(entry => entry.title !== 'Proie' && entry.title !== 'Prédateur').map(({ title, color, icon: Icon }) =>
              <li key={title}>{title === 'Ange' || title === 'Apparition inquiétante' ? <ApparitionSwatch angel={title === 'Ange'} /> :
                <Icon size={15} style={{color}} aria-hidden="true" />}{title}</li>)}
          </ul> : <ul className="legend-rows legend-terrain">
            {tab === 'terrain'
              ? [...mapBiomes, ...mapGroundStates.map(({ title, color }) => [title, color] as const)].map(([title, color]) => (
                  <li key={title}>
                    <Hexagon className="biome-swatch" size={14} style={{ fill: color }} />
                    <span>{title}</span>
                  </li>
                ))
              : mapWaters.map(({ title, color, icon: Icon }) => (
                  <li key={title}>
                    <Icon size={15} style={{ color }} aria-hidden="true" />
                    <span>{title}</span>
                  </li>
                ))}
            {tab === 'terrain' && mapLandmarks.map(({ title, kind }) => <li key={kind}><MaterialSwatch kind={kind} />{title}</li>)}
            {tab === 'terrain' && mapSensorySigns.map(({title, icon: Icon, color}) =>
              <li key={title}><Icon size={15} style={{color}} aria-hidden="true" />{title}</li>)}
          </ul>}
          {tab === 'water' && <p className="mx-3 mb-3 text-xs leading-relaxed text-[#c4d2cc]">
            Entrer dans une rivière ou un haut-fond mouille le corps. Dans la fiche d’un humain, suivez son humidité après sa sortie de l’eau.
          </p>}
          {tab === 'entities' && <p className="mx-3 mb-3 text-xs leading-relaxed text-[#c4d2cc]">
            Touchez une silhouette avec Inspecter. Le calque Relief montre les arbres. Les humains apprennent à reconnaître les proies et les prédateurs par groupe, et peuvent craindre un renard après une morsure de loup.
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
