import { Droplet, Heart, Wheat, Zap } from 'lucide-react'
import { HYDRATION } from '../engine/constants'
import type { Human } from '../types/simulation'

export function HumanVitals({ human, compact = false }: {
  human: Pick<Human, 'health' | 'hunger' | 'thirst' | 'energy'>
  compact?: boolean
}) {
  const gauges = [
    { name: 'Santé', value: human.health, icon: Heart, colour: '#9dcc9b' },
    { name: 'Faim', value: human.hunger, icon: Wheat, colour: '#e3b96d' },
    { name: 'Soif', value: human.thirst ?? HYDRATION.initialThirst, icon: Droplet, colour: '#8bdfcd' },
    { name: 'Énergie', value: human.energy, icon: Zap, colour: '#7dc8dc' },
  ]
  return (
    <dl className={compact ? 'map-person__vitals' : 'obs-vitals'} aria-label="Physiologie">
      {gauges.map(({ name, value, icon: Icon, colour }) => (
        <div key={name}>
          <dt><Icon aria-hidden="true" size={14} color={colour} />{name}</dt>
          <dd><span className="obs-number">{Math.round(value)}<small>/100</small></span>
            <span className="obs-track" aria-hidden="true"><i style={{ width: `${value}%`, background: colour }} /></span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
