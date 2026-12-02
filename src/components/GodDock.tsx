import { Hand, ChevronUp, Sparkles, Feather, Ghost, Orbit, Waves, Droplets, PawPrint, Rabbit, ScanEye, Sprout, Trees, UserRoundPlus, Zap, type LucideIcon } from 'lucide-react'
import { chargeablePowers, type ChargeablePower, type MapPower } from '../engine/godPowers'
import { fauna } from '../engine/fauna'
import { treeSizeNames, treeSpeciesNames } from '../engine/forest'
import { preySpecies as prey, predatorSpecies as predators, treeSpeciesKinds as trees, treeSizes as sizes,
  type BerryKind, type PredatorSpecies, type PreySpecies, type TreeSize, type TreeSpecies } from '../types/simulation'
import type { ChargeMode } from '../renderer/camera'

const presences = ['spawn_human', 'illuminate', 'spawn_dread', 'spawn_angel'] as const
const chargeNames = { hold: 'Appui prolongé', half: '50 % · au toucher', full: '100 % · au toucher' } satisfies Record<ChargeMode,string>
const berries = { berry_safe: 'Baies ambre', berry_toxic: 'Baies pourpres' } satisfies Record<BerryKind, string>

export interface SpawnChoices {
  phenomenon: ChargeablePower
  presence: typeof presences[number]
  chargeMode: ChargeMode
  prey: PreySpecies
  predator: PredatorSpecies
  tree: TreeSpecies
  treeSize: TreeSize
  berry: BerryKind
  flora: 'spawn_food' | 'spawn_tree'
}
export const initialChoices: SpawnChoices = {
  phenomenon: 'smite', presence: 'spawn_human', chargeMode: 'hold',
  prey: 'rabbit', predator: 'wolf', tree: 'oak', treeSize: 'adult', berry: 'berry_safe', flora: 'spawn_food',
}

interface GodDockProps {
  active: MapPower
  choices: SpawnChoices
  movingObject?: boolean
  placingAngel: boolean
  onCancelAngel(): void
  onChange(choices: SpawnChoices, power: MapPower): void
  onSelect(power: MapPower): void
}

interface Tool {
  power: MapPower
  icon: LucideIcon
  label: string
  description: string
}

export const mapPowerTools: readonly Tool[] = [
  { power: 'inspect', icon: ScanEye, label: 'Inspecter', description: 'Inspecter un individu ou un objet' },
  { power: 'spawn_human', icon: UserRoundPlus, label: 'Humain', description: 'Faire apparaître un humain' },
  { power: 'illuminate', icon: Sparkles, label: 'Illumination', description: 'Illuminer un humain' },
  { power: 'spawn_prey', icon: Rabbit, label: 'Proie', description: 'Faire apparaître une proie' },
  { power: 'spawn_predator', icon: PawPrint, label: 'Prédateur', description: 'Faire apparaître un prédateur' },
  { power: 'spawn_food', icon: Sprout, label: 'Flore', description: 'Flore · placer un arbre ou un buisson' },
  { power: 'spawn_tree', icon: Trees, label: 'Arbre', description: 'Planter un arbre' },
  { power: 'move_object', icon: Hand, label: 'Déplacer', description: 'Déplacer un objet au sol' },
  { power: 'spawn_spring', icon: Droplets, label: 'Source', description: 'Faire jaillir une source d’eau douce' },
  { power: 'spawn_dread', icon: Ghost, label: 'Apparition inquiétante', description: 'Placer une apparition inquiétante' },
  { power: 'spawn_angel', icon: Feather, label: 'Ange', description: 'Placer un ange et désigner un lieu' },
  { power: 'asteroid', icon: Orbit, label: 'Astéroïde', description: 'Faire tomber un astéroïde' },
  { power: 'tsunami', icon: Waves, label: 'Tsunami', description: 'Déclencher un tsunami en mer' },
  { power: 'smite', icon: Zap, label: 'Foudre', description: 'Foudre divine' },
]

const mainTools = mapPowerTools.filter(tool => !(tool.power === 'spawn_tree' || tool.power === 'move_object' ||
  tool.power === 'illuminate' || tool.power === 'spawn_dread' || tool.power === 'spawn_angel' || tool.power === 'asteroid' || tool.power === 'tsunami'))

export function GodDock({ active, choices, onSelect, onChange, placingAngel, onCancelAngel, movingObject }: GodDockProps) {
  const flora = active === 'spawn_tree' || active === 'spawn_food'
  const terrain = active === 'spawn_spring' || active === 'move_object'
  const animal = active === 'spawn_prey' || active === 'spawn_predator'
  const phenomenon = chargeablePowers.find(item => item === active)
  const presence = presences.find(item => item === active)
  function changeSpecies(value: string) {
    if (active === 'spawn_prey') {
      const species = prey.find(item => item === value)
      if (species) onChange({ ...choices, prey: species }, active)
    } else if (active === 'spawn_predator') {
      const species = predators.find(item => item === value)
      if (species) onChange({ ...choices, predator: species }, active)
    } else {
      const tree = trees.find(item => item === value)
      if (tree) onChange({ ...choices, flora: 'spawn_tree', tree }, 'spawn_tree')
      else if (value === 'berry_safe' || value === 'berry_toxic') onChange({ ...choices, flora: 'spawn_food', berry: value }, 'spawn_food')
    }
  }
  const species = active === 'spawn_tree' ? choices.tree : active === 'spawn_food' ? choices.berry :
    active === 'spawn_prey' ? choices.prey : choices.predator
  return (
    <div className="god-dock glass" role="group" aria-label="Pouvoirs divins">
      {mainTools.map(tool => {
        const { power } = tool
        const current = power === 'spawn_food' ? choices.flora : power === 'smite' ? choices.phenomenon :
          power === 'spawn_human' ? choices.presence : power === 'spawn_spring' && active === 'move_object' ? active : power
        const display = mapPowerTools.find(item => item.power === current) ?? tool
        const { icon: Icon } = display
        const groupName = power === 'smite' ? 'Phénomènes : foudre, astéroïde ou tsunami' :
          power === 'spawn_human' ? 'Humains et présences divines' :
          power === 'spawn_spring' ? 'Terrain · créer une source ou déplacer un objet au sol' : tool.description
        return <button key={power} type="button" className="god-dock__tool"
          data-power={power} aria-pressed={active === current} aria-label={groupName} title={groupName}
          onClick={() => onSelect(current)}>
          <Icon aria-hidden="true" size={20} strokeWidth={1.7} />
          {(power === 'smite' || power === 'spawn_human' || power === 'spawn_food' ||
            power === 'spawn_prey' || power === 'spawn_predator' || power === 'spawn_spring') && <ChevronUp aria-hidden="true" size={9} className="dock-more" />}
          <span>{current === 'spawn_dread' ? 'Apparition' : power === 'spawn_food' ? 'Flore' : current === 'spawn_spring' ? 'Terrain' : display.label}</span>
        </button>
      })}
      {(presence || phenomenon) && <div className="spawn-options intervention-options glass" role="group" aria-label="Réglages du pouvoir">
        {phenomenon && <label>Phénomène à provoquer
          <select aria-label="Phénomène à provoquer" value={phenomenon} onChange={event => {
            const next = chargeablePowers.find(item => item === event.target.value)
            if (next) onChange({ ...choices, phenomenon: next }, next)
          }}>{chargeablePowers.map(power => <option key={power} value={power}>{mapPowerTools.find(tool => tool.power === power)?.label}</option>)}</select>
        </label>}
        {phenomenon && <label>Charge du phénomène
          <select aria-label="Charge du phénomène" value={choices.chargeMode} onChange={event => {
            const next = event.target.value
            if (next === 'hold' || next === 'half' || next === 'full') onChange({ ...choices, chargeMode: next }, phenomenon)
          }}>{Object.entries(chargeNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        </label>}
        {presence && <label>Intervention à choisir
          <select aria-label="Intervention à choisir" value={presence} onChange={event => {
            const next = presences.find(item => item === event.target.value)
            if (next) onChange({ ...choices, presence: next }, next)
          }}>{presences.map(power => <option key={power} value={power}>{mapPowerTools.find(tool => tool.power === power)?.label}</option>)}</select>
        </label>}
        {placingAngel && <button className="cancel-placement" type="button" onClick={onCancelAngel}>Annuler le placement</button>}
        {active !== 'spawn_human' && <p className="intervention-tip" role="status">{
          phenomenon && choices.chargeMode === 'hold' ? (
            phenomenon === 'tsunami' ? 'Maintenez en mer puis relâchez. Glissez pour annuler.' :
              'Maintenez sur le point d’impact puis relâchez. Glissez pour annuler.'
          ) : phenomenon ? (phenomenon === 'tsunami' ? 'Touchez la mer pour lancer la vague.' : 'Touchez le point d’impact.') :
          active === 'illuminate' ? 'Touchez l’humain qui recevra l’Illumination.' :
          active === 'spawn_angel' ? (placingAngel ? '2/2 · Désignez la destination du signe.' : '1/2 · Touchez le lieu d’apparition de l’ange.') :
          'Touchez le lieu d’apparition de la silhouette.'
        }</p>}
      </div>}
      {terrain && <div className="spawn-options glass" role="group" aria-label="Actions sur le terrain">
        <label>Action sur le terrain
          <select value={active} onChange={event => {
            const next = event.target.value
            if (next === 'move_object' || next === 'spawn_spring') onSelect(next)
          }}>
            <option value="spawn_spring">Créer une source</option>
            <option value="move_object">Déplacer un objet</option>
          </select>
        </label>
        {active === 'move_object' && <p className="intervention-tip" role="status">
          {movingObject ? '2/2 · Touchez le sol où déposer l’objet.' : '1/2 · Touchez un objet au sol ou une dépouille fraîche.'}
        </p>}
      </div>}
      {(animal || flora) && <div className="spawn-options glass" role="group" aria-label="Réglages du pouvoir">
        <label>Espèce à placer
          <select value={species} onChange={event => changeSpecies(event.target.value)}>
            {flora ? <>
              <optgroup label="Buissons">{Object.entries(berries).map(([id, name]) => <option value={id} key={id}>{name}</option>)}</optgroup>
              <optgroup label="Arbres">{trees.map(id => <option key={id} value={id}>{treeSpeciesNames[id]}</option>)}</optgroup>
            </> : (active === 'spawn_prey' ? prey : predators).map(id => <option key={id} value={id}>{fauna[id].label}</option>)}
          </select>
        </label>
        {active === 'spawn_tree' && <label>Taille à planter
          <select value={choices.treeSize} onChange={event => {
            const size = sizes.find(item => item === event.target.value)
            if (size) onChange({ ...choices, treeSize: size }, active)
          }}>{sizes.map(id => <option key={id} value={id}>{treeSizeNames[id]}</option>)}</select>
        </label>}
      </div>}
    </div>
  )
}
