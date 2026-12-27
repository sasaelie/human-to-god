import { ChevronRight, X } from 'lucide-react'
import type { Human } from '../types/simulation'
import { HumanVitals, type readGauges } from './HumanVitals'
import './selected-human.css'

export type SelectedHuman = Pick<Human, 'id' | 'name'> & { readings: ReturnType<typeof readGauges> }

export function SelectedHumanPanel({ human, onInspect, onClear }: {
  human: SelectedHuman
  onInspect(): void
  onClear(): void
}) {
  return (
    <aside className="map-person" aria-label="Personnage sélectionné">
      <header>
        <h2>{human.name}</h2>
        <button type="button" className="map-person__clear" aria-label="Désélectionner le personnage" onClick={onClear}>
          <X size={15} aria-hidden="true" />
        </button>
      </header>
      <HumanVitals readings={human.readings} compact />
      <button type="button" className="map-person__inspect" aria-label={`Fiche de ${human.name}`} aria-haspopup="dialog" onClick={onInspect}>
        Fiche <ChevronRight size={14} aria-hidden="true" />
      </button>
    </aside>
  )
}
