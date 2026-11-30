import { Cherry, Droplets, PawPrint, Rabbit, ScanEye, UserRoundPlus, Zap, type LucideIcon } from 'lucide-react'
import type { MapPower } from '../engine/godPowers'

interface GodDockProps {
  active: MapPower
  onSelect: (power: MapPower) => void
}

interface Tool {
  power: MapPower
  icon: LucideIcon
  label: string
  description: string
}

export const mapPowerTools: readonly Tool[] = [
  { power: 'inspect', icon: ScanEye, label: 'Inspecter', description: 'Inspecter un humain' },
  { power: 'spawn_human', icon: UserRoundPlus, label: 'Humain', description: 'Faire apparaître un humain' },
  { power: 'spawn_prey', icon: Rabbit, label: 'Proie', description: 'Faire apparaître une proie' },
  { power: 'spawn_predator', icon: PawPrint, label: 'Loup', description: 'Faire apparaître un loup' },
  { power: 'spawn_food', icon: Cherry, label: 'Baies', description: 'Faire pousser des baies' },
  { power: 'spawn_spring', icon: Droplets, label: 'Source', description: 'Faire jaillir une source d’eau douce' },
  { power: 'smite', icon: Zap, label: 'Foudre', description: 'Foudre divine' },
]

export function GodDock({ active, onSelect }: GodDockProps) {
  return (
    <div className="god-dock glass" role="group" aria-label="Pouvoirs divins">
      {mapPowerTools.map(({ power, icon: Icon, label, description }) => (
        <button
          key={power} type="button" className="god-dock__tool"
          data-power={power} aria-pressed={active === power}
          aria-label={description} title={power === 'smite' ? 'Frapper une entité ou le terrain avec la foudre' : description}
          onClick={() => onSelect(power)}
        >
          <Icon aria-hidden="true" size={20} strokeWidth={1.7} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  )
}
