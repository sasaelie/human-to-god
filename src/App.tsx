import { useCallback, useEffect, useRef, useState } from 'react'
import { Fingerprint, PawPrint, Sprout } from 'lucide-react'
import { GameCanvas, type GameCanvasHandle, type MapHit } from './components/GameCanvas'
import { CompassRose } from './components/CompassRose'
import { GodDock } from './components/GodDock'
import { InspectorSheet } from './components/InspectorSheet'
import { IslandStatsModal } from './components/IslandStatsModal'
import { MapControls } from './components/MapControls'
import { MapLegend } from './components/MapLegend'
import { NavigationGuide } from './components/NavigationGuide'
import { TopBar } from './components/TopBar'
import type { MapPower, TeachingKind } from './engine/godPowers'
import { GameMenu } from './components/GameMenu'
import { HomeScreen } from './components/HomeScreen'
import { useWorldSession } from './hooks/useWorldSession'
import type { SimulationEngine } from './engine/SimulationEngine'
import type { MapLayers } from './renderer/CanvasRenderer'
import type { MapView } from './renderer/camera'
import type { Human, Position, SimulationSpeed, World, WorldStats } from './types/simulation'

function entityCounts(world: World) {
  return {
    humans: world.humans.length,
    animals: world.animals.length,
    resources: world.resources.length,
  }
}

type Observation = { kind: 'person'; human: Human } | { kind: 'stats'; stats: WorldStats }
type ObservationTarget = { kind: 'person'; id: string } | { kind: 'stats' }

interface GameProps {
  simulation: SimulationEngine
  restored: boolean
  game: ReturnType<typeof useWorldSession>
}

function Game({ simulation, restored, game }: GameProps) {
  const { world } = simulation
  const [counts, setCounts] = useState(() => entityCounts(world))
  const [view, setView] = useState<MapView>()
  const [layers, setLayers] = useState<MapLayers>({ relief: true, entities: true, labels: true })
  const [power, setPower] = useState<MapPower>('inspect')
  const [speed, setSpeed] = useState<SimulationSpeed>(simulation.speed)
  const [showSignals, setShowSignals] = useState(true)
  const [showWelcome, setShowWelcome] = useState(!restored)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [observation, setObservation] = useState<Observation | null>(null)
  const target = useRef<ObservationTarget | null>(null)
  const canvas = useRef<GameCanvasHandle>(null)

  const refreshCounts = useCallback(() => {
    setCounts((previous) =>
      previous.humans === world.humans.length &&
      previous.animals === world.animals.length &&
      previous.resources === world.resources.length
        ? previous
        : entityCounts(world),
    )
  }, [world])

  const closeObservation = useCallback(() => {
    target.current = null
    setObservation(null)
  }, [])

  // React receives snapshots. The simulation can keep advancing while a sheet is open.
  const refreshObservation = useCallback(() => {
    const watching = target.current
    if (!watching) return
    if (watching.kind === 'stats') {
      setObservation({ kind: 'stats', stats: simulation.getStats() })
      return
    }
    const human = world.humans.find((candidate) => candidate.id === watching.id && candidate.health > 0)
    if (human) {
      setObservation({ kind: 'person', human: structuredClone(human) })
    } else {
      closeObservation()
      setNotice({ text: 'Cet humain est mort.' })
    }
  }, [world, simulation, closeObservation])

  const updateScale = useCallback((next: MapView) => {
    setView((previous) =>
      previous?.scale === next.scale && previous.zoomPercent === next.zoomPercent ? previous : next,
    )
  }, [])

  useEffect(() => simulation.subscribeEvents((event) => canvas.current?.showEvent(event)), [simulation])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 2800)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    let frame: number | undefined
    let previousTime: number | undefined
    let lastHUD = -Infinity
    function animate(time: number) {
      if (previousTime !== undefined) {
        const realSeconds = Math.min((time - previousTime) / 1000, 0.25)
        if (simulation.advance(realSeconds) > 0) {
          canvas.current?.refreshEntities()
          if (time - lastHUD >= 200) {
            refreshCounts()
            refreshObservation()
            lastHUD = time
          }
        }
      }
      previousTime = time
      frame = window.requestAnimationFrame(animate)
    }
    function resume() {
      if (!document.hidden && frame === undefined) frame = window.requestAnimationFrame(animate)
    }
    function suspend() {
      if (frame !== undefined) window.cancelAnimationFrame(frame)
      frame = undefined
      previousTime = undefined
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    document.addEventListener(
      'visibilitychange',
      () => (document.hidden ? suspend() : resume()),
      options,
    )
    window.addEventListener('pagehide', suspend, options)
    window.addEventListener('pageshow', resume, options)
    window.addEventListener('blur', suspend, options)
    window.addEventListener('focus', resume, options)
    resume()
    return () => {
      events.abort()
      suspend()
    }
  }, [simulation, refreshCounts, refreshObservation])

  function changeSpeed(next: SimulationSpeed) {
    simulation.setSpeed(next)
    setSpeed(next)
    refreshCounts()
    refreshObservation()
  }

  function mapTap(point: Position, radius: number, hit: MapHit) {
    setShowWelcome(false)
    if ((power === 'inspect' || power === 'smite') && !layers.entities) {
      setNotice({ text: 'Affichez le calque Habitants et ressources pour choisir une cible.' })
      return
    }
    const targetId = power === 'inspect' ? hit.humanId : power === 'smite' ? hit.entityId : undefined
    const result = simulation.usePower({ power, point, radius, targetId })
    if (power === 'inspect' && result.ok && result.humanId) {
      target.current = { kind: 'person', id: result.humanId }
      setNotice(null)
    } else {
      setNotice({ text: result.message })
    }
    refreshObservation()
    refreshCounts()
    canvas.current?.refreshEntities()
  }

  function teach(kind: TeachingKind) {
    if (target.current?.kind !== 'person') return
    const result = simulation.usePower({ power: 'teach', humanId: target.current.id, kind })
    setNotice({ text: result.message })
    refreshObservation()
    canvas.current?.refreshEntities()
  }

  function openStats() {
    target.current = { kind: 'stats' }
    refreshObservation()
  }

  const selectedId = observation?.kind === 'person' ? observation.human.id : undefined
  const message =
    notice?.text ??
    (showWelcome ? 'Mode Dieu actif — touchez un humain pour observer son apprentissage' : '')
  return (
    <div className="atlas-shell flex flex-col" onClickCapture={() => setShowWelcome(false)}>
      <TopBar
        speed={speed}
        population={counts.humans}
        showSignals={showSignals}
        onSpeedChange={changeSpeed}
        onToggleSignals={() => setShowSignals((previous) => !previous)}
        onStats={openStats}
        onHelp={() => setHelpOpen(true)}
        onGame={() => setMenuOpen(true)}
        hasSaveError={game.status === 'error'}
      />
      <main className="map-stage">
        <GameCanvas
          ref={canvas}
          world={world}
          layers={layers}
          onViewChange={updateScale}
          onTap={mapTap}
          selectedId={selectedId}
          showSignals={showSignals}
        />
        <div className="map-vignette" aria-hidden="true" />
        <div className="chart-frame" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <section className="map-title">
          <div className="eyebrow">
            <span />
            Atlas du monde
          </div>
          <h1>Archipel d’Auréa</h1>
          <div className="map-summary">
            <span>{world.islands.length} îles</span>
            <i />6 biomes
          </div>
        </section>
        <CompassRose />
        <MapLegend />
        <MapControls
          layers={layers}
          view={view}
          onLayer={(key) => setLayers((previous) => ({ ...previous, [key]: !previous[key] }))}
          onReset={() => canvas.current?.resetView()}
          onZoomIn={() => canvas.current?.zoomIn()}
          onZoomOut={() => canvas.current?.zoomOut()}
        />
        <div className={'map-notice' + (message ? ' visible' : '')} role="status">
          {message}
        </div>
        <GodDock
          active={power}
          onSelect={(next) => {
            setPower(next)
            setNotice(null)
          }}
        />
      </main>
      <footer className="status-bar">
        <div className="counts">
          <span title="Faune présente">
            <PawPrint />
            <b>{counts.animals}</b> animaux
          </span>
          <span title="Plants de baies">
            <Sprout />
            <b>{counts.resources}</b> ressources
          </span>
        </div>
        <div className="seed">
          <Fingerprint />
          <span>Graine</span>
          <b>{String(world.seed).padStart(6, '0')}</b>
        </div>
      </footer>
      {observation?.kind === 'person' && (
        <InspectorSheet
          key={observation.human.id}
          human={observation.human}
          onClose={closeObservation}
          onTeach={teach}
        />
      )}
      {observation?.kind === 'stats' && (
        <IslandStatsModal stats={observation.stats} onClose={closeObservation} />
      )}
      {helpOpen && <NavigationGuide onClose={() => setHelpOpen(false)} />}
      {menuOpen && (
        <GameMenu
          status={game.status}
          lastSavedAt={game.lastSavedAt}
          error={game.error}
          confirmRestore={game.confirmRestore}
          onSave={game.onSave}
          onHome={game.onHome}
          onRetry={game.onRetry}
          onReset={game.onReset}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </div>
  )
}
export default function App() {
  const game = useWorldSession()
  if (game.screen === 'home' || !game.session) {
    return (
      <HomeScreen
        canContinue={game.session !== null}
        hasProgress={game.session !== null || game.hasUnreadableSave}
        lastSavedAt={game.lastSavedAt}
        busy={game.status === 'loading' || game.status === 'saving' || game.status === 'resetting'}
        error={game.error}
        canSave={game.played && !game.confirmRestore}
        confirmRestore={game.played && game.confirmRestore}
        onContinue={game.onContinue}
        onNew={game.onReset}
        onSave={game.onSave}
        onRetry={game.onRetry}
      />
    )
  }
  return (
    <Game
      key={game.session.id}
      simulation={game.session.engine}
      restored={game.session.restored}
      game={game}
    />
  )
}
