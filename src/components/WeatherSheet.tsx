import { useId } from 'react'
import { Check, CloudRain, CloudSun, Droplets, Sun, Wind } from 'lucide-react'
import type { Climate } from '../engine/climate'
import type { WeatherControl } from '../types/simulation'
import { CloseObservation, ObservationDialog } from './InspectorSheet'
import { describeClimate } from './TopBar'

interface WeatherProps {
  climate: Climate
  moisture: number
  mode: WeatherControl
  onChange(mode: WeatherControl): void
  onClose(): void
}

const choices = [
  { mode: 'natural', title: 'Météo naturelle', icon: CloudSun,
    text: 'Les saisons et l’humidité de l’île déterminent les précipitations.' },
  { mode: 'wet', title: 'Faire tomber la pluie ou la neige', icon: CloudRain,
    text: 'Les précipitations continuent. La température détermine s’il pleut ou s’il neige.' },
  { mode: 'dry', title: 'Arrêter les précipitations', icon: Sun,
    text: 'Le ciel reste dégagé et le sol sèche progressivement.' },
] as const

export function WeatherSheet({ climate, moisture, mode, onChange, onClose }: WeatherProps) {
  const title = useId()
  const current = describeClimate(climate)
  const WeatherIcon = current.icon
  return (
    <ObservationDialog variant="weather" titleId={title} onClose={onClose}>
      <header className="obs-head">
        <span className="obs-seal"><WeatherIcon aria-hidden="true" /></span>
        <div className="obs-head-copy">
          <h2 id={title}>Météo de l’île</h2>
          <p className="obs-subtitle">{current.season} · {current.name} · {current.degrees} °C</p>
        </div>
        <CloseObservation onClose={onClose} />
      </header>
      <dl className="island-weather-readings">
        <div><dt><Wind size={16} aria-hidden="true" />Vent</dt><dd>{Math.round(climate.windKph)} km/h</dd></div>
        <div><dt><Droplets size={16} aria-hidden="true" />Humidité du sol</dt><dd>{Math.round(moisture * 100)} %</dd></div>
      </dl>
      <div className="obs-scroll island-weather-choices" role="group" aria-label="Régler les précipitations">
        {choices.map(({ mode: value, title: label, text, icon: Icon }) => (
          <button key={value} type="button" aria-label={label} aria-describedby={`${title}-${value}`}
            aria-pressed={mode === value} onClick={() => { if (mode !== value) onChange(value) }}>
            <Icon size={20} aria-hidden="true" />
            <span><strong>{label}</strong><small id={`${title}-${value}`}>{text}</small></span>
            <span className="island-weather-check" aria-hidden="true">{mode === value && <Check size={14} />}</span>
          </button>
        ))}
      </div>
    </ObservationDialog>
  )
}
