import type { NewWorldChoice } from '../types/simulation'
export type { NewWorldChoice } from '../types/simulation'
import { useId, useState } from 'react'
import { CalendarDays, ChevronDown, CloudRain, CloudSnow, Sun } from 'lucide-react'
import { climateAt, HEAT_ALERT_C, COLD_ALERT_C } from '../engine/climate'
import { newCalendar } from '../engine/time'
import './starting-date.css'

export function useStartingDate(fixedSeed?: number) {
  const [seed] = useState(() => fixedSeed ?? Math.floor(Math.random() * 1_000_000))
  const [day, setDay] = useState(1)
  return { choice: { seed, day } satisfies NewWorldChoice, setDay }
}

const options = [1, 65, 138, 214, 320] as const
const seasons = { spring: 'Printemps', summer: 'Été', autumn: 'Automne', winter: 'Hiver' }
const sky = { clear: 'Ciel clair', rain: 'Pluie', snow: 'Neige' }
const icons = { clear: Sun, rain: CloudRain, snow: CloudSnow }
const degrees = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

export function StartingDate({ choice, setDay, disabled }: ReturnType<typeof useStartingDate> & { disabled: boolean }) {
  const id = useId()
  const { seed, day } = choice
  const weather = climateAt(seed, 0, newCalendar(day))
  const t = weather.temperature
  const risk = t <= COLD_ALERT_C ? 'Grand froid' : t <= 0 ? 'Gel' : t < 12 ? 'Froid' :
    t >= HEAT_ALERT_C ? 'Canicule' : t > 28 ? 'Chaleur' : 'Tempéré'
  const Icon = icons[weather.weather]
  return <section className="start-date" aria-label="Climat de la nouvelle partie">
    <label>
      <CalendarDays size={16} aria-hidden="true" />
      <span>Départ</span>
      <select aria-label="Date de départ" aria-describedby={id} disabled={disabled} value={day}
        onChange={event => setDay(Number(event.target.value))}>
        {options.map(value => <option key={value} value={value}>
          {seasons[climateAt(seed, 0, newCalendar(value)).season]} · Jour {value}
        </option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </label>
    <output id={id} aria-live="polite">
      <Icon aria-hidden="true" size={15} />
      {sky[weather.weather]} · {degrees.format(t)} °C · {weather.windKph} km/h
      <strong>{risk}</strong>
    </output>
  </section>
}
