import { Droplet, Heart, TriangleAlert, Wheat, Zap } from 'lucide-react'
import { reserveDisplay, reserveLevel, vitalSigns } from '../engine/vitals'
import type { Human } from '../types/simulation'

const gauges = [
  { key: 'health', name: 'Santé', icon: Heart, colour: '#9dcc9b' },
  { key: 'nutrition', name: 'Nutrition', icon: Wheat, colour: '#e3b96d' },
  { key: 'hydration', name: 'Hydratation', icon: Droplet, colour: '#8bdfcd' },
  { key: 'energy', name: 'Énergie', icon: Zap, colour: '#7dc8dc' },
] as const

const levels = {
  stable: 'Stable', watch: 'À surveiller', low: 'Faible', critical: 'Critique', empty: 'Épuisée',
} satisfies Record<ReturnType<typeof reserveLevel>, string>

// Use the original measurement to assess danger, then round the display once in both views.
export function readGauges(human: Pick<Human, 'health' | 'hunger' | 'thirst' | 'energy'>) {
  const signs = vitalSigns(human)
  return gauges.map(({ key }) => ({
    value: reserveDisplay(signs[key]),
    level: reserveLevel(key, signs[key]),
  }))
}

export function HumanVitals({ readings, compact = false }: {
  readings: ReturnType<typeof readGauges>
  compact?: boolean
}) {
  return (
    <dl className={compact ? 'map-person__vitals' : 'obs-vitals'} aria-label="Physiologie">
      {gauges.map(({ name, icon: Icon, colour }, index) => {
        const { value, level } = readings[index]
        const danger = level === 'critical' || level === 'empty'
        return (
          <div className="human-gauge" key={name} data-level={level} title={levels[level]}>
            <dt><Icon aria-hidden="true" size={14} color={colour} />{name}</dt>
            <dd>
              <span className="obs-number">{value}<small>/100</small>
                {danger && <TriangleAlert size={12} aria-hidden="true" />}
              </span>
              <span className="obs-sr-only"> · {levels[level]}</span>
              <span className="obs-track" aria-hidden="true"><i style={{ width: `${value}%`, background: `var(--gauge-warning, ${colour})` }} /></span>
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
