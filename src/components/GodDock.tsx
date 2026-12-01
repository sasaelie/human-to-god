import { Droplets, PawPrint, Rabbit, ScanEye, Sprout, Trees, UserRoundPlus, Zap, type LucideIcon } from 'lucide-react'
import type { MapPower } from '../engine/godPowers'
import { fauna } from '../engine/fauna'
import { treeSizeNames, treeSpeciesNames } from '../engine/forest'
import { preySpecies as prey, predatorSpecies as predators, treeSpeciesKinds as trees, treeSizes as sizes,
  type BerryKind, type PredatorSpecies, type PreySpecies, type TreeSize, type TreeSpecies } from '../types/simulation'
const berries = { berry_safe: 'Baies ambre', berry_toxic: 'Baies pourpres' } satisfies Record<BerryKind, string>

export interface SpawnChoices {
  prey: PreySpecies
  predator: PredatorSpecies
  tree: TreeSpecies
  treeSize: TreeSize
  berry: BerryKind
  flora: 'spawn_food' | 'spawn_tree'
}
export const initialChoices: SpawnChoices = {
  prey: 'rabbit', predator: 'wolf', tree: 'oak', treeSize: 'adult', berry: 'berry_safe', flora: 'spawn_food',
}

interface GodDockProps {
  active: MapPower
  choices: SpawnChoices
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
  { power: 'spawn_prey', icon: Rabbit, label: 'Proie', description: 'Faire apparaître une proie' },
  { power: 'spawn_predator', icon: PawPrint, label: 'Prédateur', description: 'Faire apparaître un prédateur' },
  { power: 'spawn_food', icon: Sprout, label: 'Flore', description: 'Flore · placer un arbre ou un buisson' },
  { power: 'spawn_tree', icon: Trees, label: 'Arbre', description: 'Planter un arbre' },
  { power: 'spawn_spring', icon: Droplets, label: 'Source', description: 'Faire jaillir une source d’eau douce' },
  { power: 'smite', icon: Zap, label: 'Foudre', description: 'Foudre divine' },
]

export function GodDock({ active, choices, onSelect, onChange }: GodDockProps) {
  const flora = active === 'spawn_tree' || active === 'spawn_food'
  const animal = active === 'spawn_prey' || active === 'spawn_predator'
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
      {mapPowerTools.filter(tool => tool.power !== 'spawn_tree').map(({ power, icon: Icon, label, description }) => (
        <button
          key={power} type="button" className="god-dock__tool"
          data-power={power} aria-pressed={active === power || (flora && power === 'spawn_food')}
          aria-label={description} title={power === 'smite' ? 'Frapper une entité ou le terrain avec la foudre' : description}
          onClick={() => onSelect(power === 'spawn_food' ? choices.flora : power)}
        >
          <Icon aria-hidden="true" size={20} strokeWidth={1.7} />
          <span>{label}</span>
        </button>
      ))}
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
