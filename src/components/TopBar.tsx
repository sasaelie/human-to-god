import { BookOpenText, ChartNoAxesCombined, ChevronDown, CircleHelp, CloudRain, CloudSnow, FolderOpen, Pause, Play, Sparkles, Sun, UsersRound } from 'lucide-react'
import type { Climate } from '../engine/climate'
import { formatAgeYears, formatWorldYear } from '../engine/time'
import { simulationSpeeds, type RunningSpeed, type SimulationSpeed } from '../types/simulation'
import type { IslandClock } from './worldDate'
import './god-controls.css'

interface TopBarProps {
  climate: Climate
  speed: SimulationSpeed
  effectiveSpeed?: number
  resumeSpeed: RunningSpeed
  clock: IslandClock
  population: number
  showSignals: boolean
  onSpeedChange: (speed: SimulationSpeed) => void
  onToggleSignals: () => void
  onStats: () => void
  onWeather: () => void
  onJournal: () => void
  onHelp: () => void
  onGame: () => void
  hasSaveError?: boolean
}

const seasons = { spring: 'Printemps', summer: 'Été', autumn: 'Automne', winter: 'Hiver' } as const
const weather = {
  clear: { name: 'Ciel clair', icon: Sun },
  rain: { name: 'Pluie', icon: CloudRain },
  snow: { name: 'Neige', icon: CloudSnow },
} as const
const oneDecimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

export function describeClimate(climate: Climate) {
  return { ...weather[climate.weather], season: seasons[climate.season], degrees: oneDecimal.format(climate.temperature || 0) }
}

export function TopBar({
  climate, speed, effectiveSpeed, resumeSpeed, clock, population, showSignals, onSpeedChange, onToggleSignals, onStats, onHelp, onGame, onWeather, onJournal, hasSaveError = false,
}: TopBarProps) {
  const gameLabel = hasSaveError ? 'Gérer la partie — problème de sauvegarde' : 'Gérer la partie'
  const elapsed = `${formatAgeYears(clock.years)} ${clock.years < 2 ? 'écoulé' : 'écoulés'}`
  const dateDescription = `${elapsed}. Jour ${clock.day} sur 365, ${clock.hour} h. ${formatWorldYear(clock.years)}.`
  const { name: sky, icon: WeatherIcon, season, degrees: temperature } = describeClimate(climate)
  return (
    <header className="atlas-header god-header">
      <div className="god-header__identity">
        <div className="brand">
          <img src="/atlas.svg" alt="" width="44" height="44" />
          <div>
            <div className="wordmark">Human to God</div>
            <p className="god-world-date" title={dateDescription}>
              <span aria-hidden="true"><span className="god-world-date__era">{formatWorldYear(clock.years, true)} · </span>
                <span className="god-world-date__age">{elapsed}</span> · Jour {clock.day} · {clock.hour} h</span>
              <span className="sr-only">{dateDescription}</span>
            </p>
            <button type="button" className="god-climate" data-weather={climate.weather} id="weather-trigger"
              onClick={event => { event.currentTarget.focus({ preventScroll: true }); onWeather() }}
              aria-haspopup="dialog" aria-label="Modifier la météo" aria-describedby="weather-reading"
              title={`Modifier la météo · ${season} · ${sky} · ${temperature} °C`}>
              <span id="weather-reading" className="sr-only">{season}, {sky}, {temperature} °C</span>
              <span aria-hidden="true">{season}</span>
              <WeatherIcon size={14} aria-hidden="true" />
              <span className="god-climate__sky" aria-hidden="true">{sky}</span>
              <span className="god-climate__temp" aria-hidden="true">{temperature} °C</span>
              <ChevronDown size={11} className="god-climate__chevron" aria-hidden="true" />
            </button>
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
          {simulationSpeeds.map((rate) => {
            const resume = rate === 0 && speed === 0
            const label = resume ? `Reprendre à ×${resumeSpeed}` : rate === 0 ? 'Pause' : `Vitesse ×${rate}`
            const measured = rate === 50 && speed === 50 && effectiveSpeed !== undefined
            return (
              <button
                key={rate} type="button" aria-label={label} title={label}
                className={measured ? 'god-clock__measured' : undefined}
                aria-describedby={measured ? 'god-effective-speed' : undefined}
                aria-pressed={speed === rate} onClick={() => onSpeedChange(resume ? resumeSpeed : rate)}
              >
                {rate === 0 ? (resume ? <Play aria-hidden="true" size={15} /> : <Pause aria-hidden="true" size={15} />) : `×${rate}`}
                {measured && <small id="god-effective-speed" className="god-clock__effective">×{oneDecimal.format(effectiveSpeed)} réel</small>}
              </button>
            )
          })}
        </div>
        <div className="god-view-controls">
          <button type="button" id="island-journal-trigger" className="god-journal-button"
            aria-haspopup="dialog" aria-label="Journal de l’île" title="Journal de l’île"
            onClick={event => { event.currentTarget.focus({ preventScroll: true }); onJournal() }}>
            <BookOpenText aria-hidden="true" size={17} />
            <span className="god-journal-label">Journal</span>
          </button>
          <button
            type="button" className="god-signals-button" aria-label="Signaux de la carte (micro-icônes)"
            aria-pressed={showSignals} title={showSignals ? 'Masquer les micro-icônes sur la carte' : 'Afficher les micro-icônes sur la carte'}
            onClick={onToggleSignals}
          >
            <Sparkles aria-hidden="true" size={17} />
            <span className="god-signals-label">Signaux</span>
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
