import { ChartNoAxesCombined, CircleHelp, Pause, Sparkles, UsersRound } from 'lucide-react'
import type { SimulationSpeed } from '../types/simulation'
import './god-controls.css'

interface TopBarProps {
  speed: SimulationSpeed
  population: number
  showSignals: boolean
  onSpeedChange: (speed: SimulationSpeed) => void
  onToggleSignals: () => void
  onStats: () => void
  onHelp: () => void
}

const speeds = [0, 1, 3, 10] as const satisfies readonly SimulationSpeed[]

export function TopBar({
  speed, population, showSignals, onSpeedChange, onToggleSignals, onStats, onHelp,
}: TopBarProps) {
  return (
    <header className="atlas-header god-header">
      <div className="god-header__identity">
        <div className="brand">
          <img src="/atlas.svg" alt="" width="44" height="44" />
          <div>
            <div className="wordmark">Human to God</div>
            <div className="brand-subtitle">À l’aube de l’humanité</div>
          </div>
        </div>
        <span className="god-population" title="Population humaine">
          <UsersRound aria-hidden="true" size={17} />
          <span className="sr-only">Population humaine </span>
          <b>{population}</b>
          <span className="god-population__unit" aria-hidden="true">
            {population > 1 ? 'humains' : 'humain'}
          </span>
        </span>
        <span className="mode">
          <span className="mode-dot" />
          Mode Dieu
        </span>
        <button
          type="button" id="navigation-help-trigger" className="god-help-button"
          aria-label="Guide de navigation" title="Guide de navigation"
          aria-haspopup="dialog" onClick={onHelp}
        >
          <CircleHelp aria-hidden="true" size={19} />
        </button>
      </div>

      <div className="god-header__controls">
        <div role="group" aria-label="Vitesse de simulation" className="god-clock">
          {speeds.map((rate) => {
            const label = rate === 0 ? 'Pause' : `Vitesse ×${rate}`
            return (
              <button
                key={rate} type="button" aria-label={label} title={label}
                aria-pressed={speed === rate} onClick={() => onSpeedChange(rate)}
              >
                {rate === 0 ? <Pause aria-hidden="true" size={15} /> : `×${rate}`}
              </button>
            )
          })}
        </div>
        <div className="god-view-controls">
          <button
            type="button" className="god-signals-button" aria-label="Micro-icônes"
            aria-pressed={showSignals} title="Micro-icônes" onClick={onToggleSignals}
          >
            <Sparkles aria-hidden="true" size={17} />
            <span>Micro-icônes</span>
          </button>
          <button
            type="button" className="god-stats-button" aria-label="Statistiques de l’île"
            aria-haspopup="dialog" title="Statistiques de l’île" onClick={onStats}
          >
            <ChartNoAxesCombined aria-hidden="true" size={18} />
            <span>Statistiques</span>
          </button>
        </div>
      </div>
    </header>
  )
}
