import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  CircleHelp,
  Compass,
  Eye,
  Fingerprint,
  Focus,
  Hand,
  Layers3,
  Map,
  Minus,
  Mountain,
  Mouse,
  PawPrint,
  Plus,
  Sprout,
  UsersRound,
  X,
} from 'lucide-react'
import { GameCanvas, type GameCanvasHandle } from './components/GameCanvas'
import { MapLegend } from './components/MapLegend'
import { CompassRose } from './components/CompassRose'
import { generateWorld } from './engine/mapGenerator'
import { SimulationEngine } from './engine/SimulationEngine'
import type { MapLayers } from './renderer/CanvasRenderer'
import type { MapView } from './renderer/camera'
import type { World } from './types/simulation'

const layerOptions = [
  { key: 'relief', title: 'Relief et végétation', icon: Mountain },
  { key: 'entities', title: 'Habitants et ressources', icon: PawPrint },
  { key: 'labels', title: 'Noms des îles', icon: Map },
] as const

function initialWorld() {
  const query = new URLSearchParams(window.location.search)
  const requested = query.get('seed')
  const seed =
    requested && /^\d{1,10}$/.test(requested) && Number(requested) <= 0xffffffff
      ? Number(requested)
      : Math.floor(Math.random() * 1000000)
  const preset = query.get('layout')
  const layout =
    preset === 'portrait' || preset === 'landscape'
      ? preset
      : window.matchMedia('(orientation: portrait)').matches
        ? 'portrait'
        : 'landscape'
  return generateWorld(seed, layout)
}

function entityCounts(world: World) {
  return {
    humans: world.humans.length,
    animals: world.animals.length,
    resources: world.resources.length,
  }
}

function App() {
  const [simulation] = useState(() => new SimulationEngine(initialWorld()))
  const world = simulation.world
  const [counts, setCounts] = useState(() => entityCounts(world))
  const [view, setView] = useState<MapView>()
  // The HUD only needs the scale. Panning updates the Canvas without rerendering React.
  const updateScale = useCallback((next: MapView) => {
    setView((previous) =>
      previous?.scale === next.scale && previous.zoomPercent === next.zoomPercent ? previous : next,
    )
  }, [])
  const [layers, setLayers] = useState<MapLayers>({ relief: true, entities: true, labels: true })
  const [showLayers, setShowLayers] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const canvas = useRef<GameCanvasHandle>(null)
  const layersPanel = useRef<HTMLDivElement>(null)
  const helpDialog = useRef<HTMLDialogElement>(null)
  const helpButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let frame: number | undefined
    let previousTime: number | undefined
    let lastCounts = entityCounts(world)

    function animate(time: number) {
      if (previousTime !== undefined) {
        // RAF timestamps are monotonic. Limit catch-up after an OS or main-thread stall.
        const realSeconds = Math.min((time - previousTime) / 1000, 0.25)
        if (simulation.advance(realSeconds) > 0) {
          canvas.current?.refreshEntities()
          if (
            lastCounts.humans !== world.humans.length ||
            lastCounts.animals !== world.animals.length ||
            lastCounts.resources !== world.resources.length
          ) {
            lastCounts = entityCounts(world)
            setCounts(lastCounts)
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

    function visibilityChanged() {
      if (document.hidden) suspend()
      else resume()
    }

    const events = new AbortController()
    const options = { signal: events.signal }
    document.addEventListener('visibilitychange', visibilityChanged, options)
    window.addEventListener('pagehide', suspend, options)
    window.addEventListener('pageshow', resume, options)
    window.addEventListener('blur', suspend, options)
    window.addEventListener('focus', resume, options)
    resume()
    return () => {
      events.abort()
      suspend()
    }
  }, [simulation, world])

  useEffect(() => {
    if (!showLayers) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !layersPanel.current?.contains(event.target))
        setShowLayers(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowLayers(false)
        layersPanel.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [showLayers])

  useEffect(() => {
    if (helpOpen && !helpDialog.current?.open) helpDialog.current?.showModal()
  }, [helpOpen])

  const zoom = view?.zoomPercent ?? 100
  const tileScale = view?.scale ?? 4
  const scaleUnits = [1, 2, 5, 10, 20, 50, 100].filter((units) => units * tileScale <= 90).at(-1) ?? 1
  const closeHelp = () => helpDialog.current?.close()

  return (
    <div className="atlas-shell flex flex-col">
      <header className="atlas-header flex items-center justify-between">
        <div className="brand">
          <img src="/atlas.svg" alt="" width="44" height="44" />
          <div>
            <div className="wordmark">Human to God</div>
            <div className="brand-subtitle">À l’aube de l’humanité</div>
          </div>
        </div>
        <div className="header-actions">
          <span className="mode">
            <span className="mode-dot" />
            Mode Dieu
          </span>
          <span className="divider" />
          <button
            className="help-button"
            ref={helpButton}
            onClick={() => setHelpOpen(true)}
            aria-label="Guide de navigation"
            title="Guide de navigation"
          >
            <CircleHelp size={20} />
          </button>
        </div>
      </header>

      <main className="map-stage">
        <GameCanvas ref={canvas} world={world} layers={layers} onViewChange={updateScale} />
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
        <div className="map-dock">
          <div className="dock-inner glass">
            <button
              className="explore-mode"
              title="Explorer la carte au clavier ou au toucher"
              onClick={() => {
                setShowLayers(false)
                canvas.current?.focusMap()
              }}
            >
              <Hand size={16} />
              <span>Explorer</span>
            </button>
            <div className="layers-control" ref={layersPanel}>
              <button
                className={'dock-button' + (showLayers ? ' active' : '')}
                aria-expanded={showLayers}
                aria-controls="map-layers"
                onClick={() => setShowLayers(!showLayers)}
                title="Calques de la carte"
              >
                <Layers3 size={17} />
                <span>Calques</span>
              </button>
              {showLayers && (
                <section className="layers-popover glass" id="map-layers">
                  <h2>Calques de la carte</h2>
                  {layerOptions.map(({ key, title, icon: Icon }) => (
                    <label key={key}>
                      <Icon size={16} />
                      <span>{title}</span>
                      <input
                        type="checkbox"
                        checked={layers[key]}
                        onChange={() =>
                          setLayers((previous) => ({ ...previous, [key]: !previous[key] }))
                        }
                      />
                      <span className="toggle-check" aria-hidden="true">
                        {layers[key] && <Check size={12} />}
                      </span>
                    </label>
                  ))}
                </section>
              )}
            </div>
            <span className="dock-divider" />
            <button
              className="center-button"
              onClick={() => canvas.current?.resetView()}
              aria-label="Recentrer l’archipel"
              title="Recentrer l’archipel"
            >
              <Focus size={18} />
            </button>
          </div>
        </div>
        <div className="zoom-stack glass">
          <button
            onClick={() => canvas.current?.zoomIn()}
            aria-label="Zoom avant"
            title="Zoom avant"
            disabled={view?.canZoomIn === false}
          >
            <Plus size={19} />
          </button>
          <output aria-label="Niveau de zoom">
            {zoom}
            <span>%</span>
          </output>
          <button
            onClick={() => canvas.current?.zoomOut()}
            aria-label="Zoom arrière"
            title="Zoom arrière"
            disabled={view?.canZoomOut === false}
          >
            <Minus size={19} />
          </button>
        </div>
        <div className="scale-key" aria-hidden="true">
          <span>{scaleUnits} tuiles</span>
          <i style={{ width: scaleUnits * tileScale }} />
        </div>
      </main>

      <footer className="status-bar">
        <div className="counts">
          <span title="Population humaine">
            <UsersRound />
            <b>{counts.humans}</b> humains
          </span>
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

      <dialog
        ref={helpDialog}
        className="help-dialog glass"
        aria-labelledby="help-title"
        onClose={() => {
          setHelpOpen(false)
          helpButton.current?.focus()
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeHelp()
        }}
      >
        <div className="help-content">
          <div className="help-heading">
            <BookOpen size={19} />
            <button className="icon-button" onClick={closeHelp} aria-label="Fermer le guide">
              <X size={18} />
            </button>
          </div>
          <h2 id="help-title">Guide de navigation</h2>
          <p>Explorez l’île d’Auréa et ses deux îlots voisins.</p>
          <ul>
            <li>
              <Hand />
              <div>
                <strong>Sur écran tactile</strong>
                <span>Glissez avec un doigt. Pincez ou écartez deux doigts pour zoomer.</span>
              </div>
            </li>
            <li>
              <Mouse />
              <div>
                <strong>À la souris et au clavier</strong>
                <span>
                  Glissez ou utilisez la molette. Sur la carte, les flèches déplacent la vue, + et −
                  règlent le zoom.
                </span>
              </div>
            </li>
            <li>
              <Compass />
              <div>
                <strong>Retrouver l’archipel</strong>
                <span>
                  Utilisez le viseur de recentrage ou la touche Début pour retrouver les trois îles.
                </span>
              </div>
            </li>
            <li>
              <Eye />
              <div>
                <strong>Lire la carte</strong>
                <span>
                  Ouvrez la légende pour identifier un biome ou une entité. Les calques permettent de
                  les afficher séparément.
                </span>
              </div>
            </li>
          </ul>
          <button className="back-map" onClick={closeHelp}>
            Retour à la carte
          </button>
        </div>
      </dialog>
    </div>
  )
}
export default App
