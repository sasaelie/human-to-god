import { ChartNoAxesCombined, CircleHelp, CloudRain, CloudSnow, FolderOpen, Pause, Sparkles, Sun, UsersRound } from 'lucide-react'
import type { Climate } from '../engine/climate'
import type { SimulationSpeed } from '../types/simulation'
import './god-controls.css'

interface TopBarProps {
  climate: Climate
  speed: SimulationSpeed
  population: number
  showSignals: boolean
  onSpeedChange: (speed: SimulationSpeed) => void
  onToggleSignals: () => void
  onStats: () => void
  onHelp: () => void
  onGame: () => void
  hasSaveError?: boolean
}

const speeds = [0, 1, 3, 10] as const satisfies readonly SimulationSpeed[]
const seasons = { spring: 'Printemps', summer: 'Été', autumn: 'Automne', winter: 'Hiver' } as const
const weather = {
  clear: { name: 'Ciel clair', icon: Sun },
  rain: { name: 'Pluie', icon: CloudRain },
  snow: { name: 'Neige', icon: CloudSnow },
} as const
const degrees = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

export function TopBar({
  climate, speed, population, showSignals, onSpeedChange, onToggleSignals, onStats, onHelp, onGame, hasSaveError = false,
}: TopBarProps) {
  const gameLabel = hasSaveError ? 'Gérer la partie — problème de sauvegarde' : 'Gérer la partie'
  const { name: sky, icon: WeatherIcon } = weather[climate.weather]
  const season = seasons[climate.season]
  const temperature = degrees.format(climate.temperature || 0)
  return (
    <header className="atlas-header god-header">
      <div className="god-header__identity">
        <div className="brand">
          <img src="/atlas.svg" alt="" width="44" height="44" />
          <div>
            <div className="wordmark">Human to God</div>
            <div className="god-climate" data-weather={climate.weather}
              title={`${season} · ${sky} · ${temperature} °C`}>
              <span>{season}</span>
              <WeatherIcon size={14} aria-hidden="true" />
              <span className="god-climate__sky">{sky}</span>
              <span className="god-climate__temp">{temperature} °C</span>
            </div>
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
          type="button" id="game-menu-trigger" className="god-game-button"
          aria-label={gameLabel} title={gameLabel} aria-haspopup="dialog" onClick={onGame}
        >
          <FolderOpen aria-hidden="true" size={18} />
          <span className="god-game-label">Partie</span>
          {hasSaveError && <i className="god-save-alert" aria-hidden="true" />}
        </button>
        <button
          type="button" id="navigation-help-trigger" className="god-help-button"
          aria-label="Guide de jeu" title="Guide de jeu"
          aria-haspopup="dialog" onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            onHelp()
          }}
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
