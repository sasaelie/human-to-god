import {
  forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef,
} from 'react'
import type { IslandId, Position, World, WorldEvent } from '../types/simulation'
import type { ChargeablePower } from '../engine/godPowers'
import { climateOf, type Climate } from '../engine/climate'
import { forestRevision } from '../engine/forest'
import { CanvasRenderer, type MapLayers } from '../renderer/CanvasRenderer'
import { bindCamera, Camera, chargeAt, type ChargeMode, type ChargePress, type MapBounds, type MapView } from '../renderer/camera'
import { pickTrack } from '../renderer/sensoryIllustration'
import { pickSettlement } from '../renderer/settlementIllustration'
import { pickCave, pickHearth } from '../renderer/landmarkIllustration'
import { canHarvestMeat } from '../engine/cooking'
import { groundDropPoint, pickBody, pickGroundMaterial, pickIllustration, type MapHit } from '../renderer/entityIllustration'
import { drawKeyboardTarget, drawSelection, isDivineEffect, MapEffects } from '../renderer/mapEffects'
import { drawApparitions, pickApparition } from '../renderer/apparitionIllustration'
import { drawWeather } from '../renderer/weatherIllustration'

export type { MapHit } from '../renderer/entityIllustration'

// A 6-megapixel RGBA surface costs 24 MiB. Most phones and tablets fit at native density.
const maxCanvasPixels = 6 * 1024 * 1024
const maxCanvasEdge = 4096

export interface GameCanvasHandle {
  focusMap(): void
  refreshEntities(): void
  showEvent(event: WorldEvent): void
  zoomIn(): void
  zoomOut(): void
  resetView(): void
}

interface GameCanvasProps {
  speed: number
  world: World
  layers: MapLayers
  selectedId?: string
  showSignals: boolean
  chargePower?: ChargeablePower
  chargeMode: ChargeMode
  angelOrigin?: Position | null
  inspecting: boolean
  movingObjects?: boolean
  movingSourceId?: string | null
  onZoomChange?: (percent: number) => void
  onViewChange?: (view: MapView) => void
  onTap?: (point: Position, radius: number, hit: MapHit, charge?: number) => void
}

/** Fit the actual coastline across seeds and place names just clear of its southern edge. */
function mapLayout(world: World) {
  const bounds: MapBounds = { left: world.width, top: world.height, right: 0, bottom: 0 }
  const southernEdges = new Map<IslandId, number>()
  world.tiles.forEach((tile, index) => {
    if (!tile.island || tile.biome === 'deep_water' || tile.biome === 'shallow_water') return
    const x = index % world.width
    const y = Math.floor(index / world.width)
    bounds.left = Math.min(bounds.left, x)
    bounds.right = Math.max(bounds.right, x + 1)
    bounds.top = Math.min(bounds.top, y)
    bounds.bottom = Math.max(bounds.bottom, y + 1)
    southernEdges.set(tile.island, Math.max(southernEdges.get(tile.island) ?? 0, y + 1))
  })
  const labels = world.islands.map((island) => ({
    ...island,
    y: southernEdges.get(island.id) ?? island.y,
  }))
  return { bounds, labels }
}

export const GameCanvas = forwardRef<GameCanvasHandle, GameCanvasProps>(function GameCanvas(
  { world, speed, layers, selectedId, showSignals, inspecting, movingObjects, movingSourceId, chargePower, chargeMode, angelOrigin, onZoomChange, onViewChange, onTap }, ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const meter = useRef<HTMLDivElement>(null)
  const cancelInput = useRef<(() => void) | null>(null)
  const anchors = useRef(new Map<IslandId, HTMLSpanElement>())
  const controls = useRef<Omit<GameCanvasHandle, 'focusMap'> | null>(null)
  const invalidate = useRef<(() => void) | null>(null)
  const current = useRef({ speed, layers, selectedId, showSignals, inspecting, movingObjects, movingSourceId, chargePower, chargeMode, angelOrigin, onZoomChange, onViewChange, onTap })
  const layout = useMemo(() => mapLayout(world), [world])

  useLayoutEffect(() => {
    current.current = { speed, layers, selectedId, showSignals, inspecting, movingObjects, movingSourceId, chargePower, chargeMode, angelOrigin, onZoomChange, onViewChange, onTap }
  }, [speed, layers, selectedId, showSignals, inspecting, movingObjects, movingSourceId, chargePower, chargeMode, angelOrigin, onZoomChange, onViewChange, onTap])

  useLayoutEffect(() => { invalidate.current?.() }, [layers, selectedId, showSignals, angelOrigin])
  useLayoutEffect(() => { cancelInput.current?.() }, [chargePower, chargeMode])

  useImperativeHandle(ref, () => ({
    focusMap: () => canvasRef.current?.focus({ preventScroll: true }),
    refreshEntities: () => controls.current?.refreshEntities(),
    showEvent: (event) => controls.current?.showEvent(event),
    zoomIn: () => controls.current?.zoomIn(),
    zoomOut: () => controls.current?.zoomOut(),
    resetView: () => controls.current?.resetView(),
  }), [])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const camera = new Camera(layout.bounds)
    const effects = new MapEffects()
    let renderer: CanvasRenderer | undefined
    let frame = 0
    let lastZoom = -1
    let lastView: MapView | undefined
    let labelsVisible: boolean | undefined
    let resolutionQuery: MediaQueryList | undefined
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    let lastWeather: Climate['weather'] | undefined
    let drawnWaterVersion: number | undefined
    let drawnBurnVersion: number | undefined
    let drawnForestVersion: number | undefined
    let hadFire = false
    let hadCaveSmoke = false
    let hadDisaster = false
    let previewFrame = 0

    function preview(press?: ChargePress) {
      window.cancelAnimationFrame(previewFrame)
      const element = meter.current
      if (!element) return
      element.hidden = !press
      if (!press) return
      element.style.left = `clamp(28px, ${press.point.x}px, calc(100% - 28px))`
      element.style.top = `max(38px, ${press.point.y}px)`
      const draw = (now: number) => {
        const value = chargeAt(press, now)
        const percent = String(Math.floor(value * 100))
        if (element.getAttribute('aria-valuenow') !== percent) {
          element.setAttribute('aria-valuenow', percent)
          element.style.setProperty('--charge', percent + '%')
          element.textContent = percent + ' %'
        }
        if (press.mode === 'hold' && value < 1) previewFrame = window.requestAnimationFrame(draw)
      }
      draw(performance.now())
    }

    function redraw(now: number): void {
      frame = 0
      if (!ctx || !canvas) return
      const view = camera.view
      // Each axis is rounded to whole physical pixels; pointer and label coordinates stay in CSS pixels.
      const ratioX = canvas.width / view.width
      const ratioY = canvas.height / view.height
      renderer ??= new CanvasRenderer(world)
      ctx.setTransform(ratioX * view.scale, 0, 0, ratioY * view.scale, ratioX * view.offsetX, ratioY * view.offsetY)
      ctx.save()
      const { layers, selectedId, showSignals } = current.current
      renderer.draw(ctx, layers, view.scale, motionPreference.matches, current.current.speed)
      if (layers.entities && world.apparitions?.length) drawApparitions(ctx, world, view.scale)
      drawnWaterVersion = world.hydrologyVersion ?? 0
      drawnBurnVersion = world.burnRevision ?? 0
      drawnForestVersion = forestRevision(world)
      hadFire = !!world.fires?.length
      hadCaveSmoke = layers.relief && !!world.caveSmoke
      hadDisaster = !!(world.tsunamis?.length || world.fallingAsteroids?.length)
      const climate = climateOf(world)
      lastWeather = climate.weather
      if (lastWeather !== 'clear') {
        ctx.save()
        ctx.setTransform(ratioX, 0, 0, ratioY, 0, 0)
        drawWeather(ctx, view, climate, world, motionPreference.matches)
        ctx.restore()
      }
      if (layers.entities && selectedId) {
        const human = world.humans.find(person => person.id === selectedId && person.health > 0)
        if (human) drawSelection(ctx, human, view.scale)
      }
      if (effects.draw(ctx, world, view.scale, now, showSignals && layers.entities, motionPreference.matches, layers.entities)) schedule()
      if (canvas.hasAttribute('data-revelation') && !effects.hasRevelation) {
        canvas.removeAttribute('data-revelation')
        labelsVisible = undefined
      }
      ctx.restore()
      if (current.current.angelOrigin) {
        const point = current.current.angelOrigin
        ctx.setTransform(ratioX, 0, 0, ratioY, 0, 0)
        drawKeyboardTarget(ctx, point.x * view.scale + view.offsetX, point.y * view.scale + view.offsetY)
      }
      if (canvas.dataset.keyboardTarget === 'true') {
        ctx.setTransform(ratioX, 0, 0, ratioY, 0, 0)
        drawKeyboardTarget(ctx, view.width / 2, view.height / 2)
      }
      // Simulation ticks move entities. Only a camera or layer change needs new label positions.
      const viewChanged =
        lastView?.width !== view.width || lastView.height !== view.height ||
        lastView.scale !== view.scale || lastView.offsetX !== view.offsetX || lastView.offsetY !== view.offsetY
      if (!viewChanged && labelsVisible === current.current.layers.labels) return
      labelsVisible = current.current.layers.labels
      for (const label of layout.labels) {
        const anchor = anchors.current.get(label.id)
        if (!anchor) continue
        let x = label.x * view.scale + view.offsetX
        const y = label.y * view.scale + view.offsetY + 8
        // Small islets can approach a portrait screen edge even when all land is in view.
        if (x >= 0 && x <= view.width && view.zoomPercent <= 100) {
          const gutter = Math.min(view.width / 2, anchor.offsetWidth / 2 + 6)
          x = Math.min(view.width - gutter, Math.max(gutter, x))
        }
        anchor.style.transform = `translate(${x}px, ${y}px)`
      }
      if (lastZoom !== view.zoomPercent) {
        lastZoom = view.zoomPercent
        current.current.onZoomChange?.(lastZoom)
      }
      if (viewChanged) {
        lastView = view
        current.current.onViewChange?.(view)
      }
    }

    function schedule(): void {
      if (!frame) frame = window.requestAnimationFrame(redraw)
    }

    function resize(): void {
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      camera.resize(rect.width, rect.height)
      const dpr = window.devicePixelRatio || 1
      const nativeWidth = Math.max(1, Math.round(rect.width * dpr))
      const nativeHeight = Math.max(1, Math.round(rect.height * dpr))
      const factor = Math.min(1, maxCanvasEdge / Math.max(nativeWidth, nativeHeight),
        Math.sqrt(maxCanvasPixels / (nativeWidth * nativeHeight)))
      const width = Math.max(1, Math.floor(nativeWidth * factor))
      const height = Math.max(1, Math.floor(nativeHeight * factor))
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      schedule()
    }

    function watchResolution(): void {
      resolutionQuery?.removeEventListener('change', watchResolution)
      resolutionQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      resolutionQuery.addEventListener('change', watchResolution)
      resize()
    }

    function zoomByButton(factor: number): void {
      const { layers, selectedId } = current.current
      const human = layers.entities && selectedId && world.humans.find(person => person.id === selectedId && person.health > 0)
      const at = human ? camera.toScreen(human) : undefined
      const { width, height } = camera.view
      const anchor = at && at.x >= 0 && at.x < width && at.y >= 0 && at.y < height ? at : undefined
      camera.zoomBy(factor, anchor)
      schedule()
    }

    controls.current = {
      refreshEntities() {
        if (current.current.layers.entities || drawnWaterVersion !== (world.hydrologyVersion ?? 0) ||
            drawnBurnVersion !== (world.burnRevision ?? 0) || drawnForestVersion !== forestRevision(world) || hadFire || world.fires?.length ||
            hadCaveSmoke || (current.current.layers.relief && world.caveSmoke) ||
            hadDisaster || world.tsunamis?.length || world.fallingAsteroids?.length) {
          schedule()
          return
        }
        const { weather } = climateOf(world)
        if (renderer?.groundWeather.needsRedraw() || weather !== lastWeather || (weather !== 'clear' && !motionPreference.matches)) schedule()
      },
      showEvent(event) {
        if (!isDivineEffect(event.kind) && !(current.current.showSignals && current.current.layers.entities)) return
        if (event.kind === 'teaching') {
          canvas.setAttribute('data-revelation', '')
          const view = camera.view
          const from = camera.toScreen(event.from)
          camera.transform(from, { x: view.width * 0.53, y: view.height / 2 })
        }
        effects.add(event, performance.now())
        schedule()
      },
      zoomIn() { zoomByButton(1.25) },
      zoomOut() { zoomByButton(1 / 1.25) },
      resetView() { camera.reset(); schedule() },
    }
    invalidate.current = schedule
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    const binding = bindCamera(canvas, camera, schedule, (point, radius, scale, charge) => {
      const { layers, inspecting, movingObjects, movingSourceId } = current.current
      if (movingObjects) {
        if (movingSourceId) {
          const destination = groundDropPoint(world, point, scale, movingSourceId)
          current.current.onTap?.(destination, radius, {}, charge)
          return
        }
        const objectId = pickGroundMaterial(world, point, scale)
        const remainsId = objectId ? undefined : pickBody(world, point, scale, canHarvestMeat)
        current.current.onTap?.(point, radius, { objectId, remainsId }, charge)
        return
      }
      let hit: MapHit = layers.entities ? pickIllustration(world, point, scale, false, renderer?.actorMotion) : {}
      const foreground = hit.entityId || hit.remainsId || hit.objectId || hit.poolId
      if ((layers.relief || world.burnScars?.length) && (inspecting || !foreground)) {
        renderer ??= new CanvasRenderer(world)
        const tree = renderer.pickTree(point, layers.relief, inspecting ? Math.min(3, radius / 3) : 0)
        if (tree) {
          if (foreground) hit = pickIllustration(world, point, scale, true, renderer?.actorMotion)
          hit.treePoint = tree
          hit.treeId = tree.id
        }
      }
      if (layers.entities && inspecting) {
        hit.apparitionId = pickApparition(world, point, scale, !!(foreground || hit.treeId))
      }
      if (inspecting && !hit.apparitionId) {
        hit.landmark = pickHearth(world, point, scale)
        if (!hit.landmark && layers.entities) {
          const site = pickSettlement(world, point, scale)
          if (site) {
            // A tap on a rider's body opens the person; the gunwales and roof open the structure.
            const actual = hit.entityId ? pickIllustration(world, point, scale, true, renderer?.actorMotion) : undefined
            if (!actual?.animalId && !actual?.humanId) hit.landmark = site
          }
        }
        if (!hit.landmark && layers.relief && !hit.entityId && !hit.objectId && !hit.remainsId && !hit.poolId) {
          hit.landmark = pickCave(world, point, scale)
        }
        if (!hit.landmark && layers.entities && !hit.entityId && !hit.objectId && !hit.remainsId && !hit.poolId && !hit.treeId) {
          hit.landmark = pickTrack(world, point, scale)
        }
      }
      current.current.onTap?.(point, radius, hit, charge)
    }, { mode: () => current.current.chargePower && current.current.chargeMode, preview })
    cancelInput.current = binding.cancel
    window.addEventListener('resize', resize)
    motionPreference.addEventListener('change', schedule)
    watchResolution()
    return () => {
      resolutionQuery?.removeEventListener('change', watchResolution)
      window.removeEventListener('resize', resize)
      motionPreference.removeEventListener('change', schedule)
      binding()
      cancelInput.current = null
      window.cancelAnimationFrame(previewFrame)
      observer.disconnect()
      window.cancelAnimationFrame(frame)
      canvas.removeAttribute('data-revelation')
      controls.current = null
      invalidate.current = null
    }
  }, [world, layout])

  return (
    <div className="game-canvas" style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <canvas
        ref={canvasRef}
        className="terrain-canvas"
        tabIndex={0}
        aria-label="Carte de l’archipel. Déplacez la vue avec les flèches et ajustez le viseur avec Maj et les flèches. Entrée utilise le pouvoir choisi au centre. Pour charger la foudre, un astéroïde ou un tsunami, maintenez Espace puis relâchez. Échap annule. Plus et moins règlent le zoom. Début recentre la carte."
        style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', backgroundColor: '#1B3B4B' }}
      >
        L’archipel comprend l’île d’Auréa et deux îlots voisins.
      </canvas>
      <div ref={meter} hidden role="progressbar" aria-label="Charge du phénomène en cours"
        aria-valuemin={0} aria-valuemax={100} className="charge-meter" />
      <div className="island-names" style={{ display: layers.labels ? 'block' : 'none', pointerEvents: 'none' }}>
        {layout.labels.map((label) => (
          <span
            key={label.id}
            ref={(element) => {
              if (element) anchors.current.set(label.id, element)
              else anchors.current.delete(label.id)
            }}
            className="island-label-anchor"
            style={{ position: 'absolute', top: 0, left: 0 }}
          >
            <span className={`island-label island-label--${label.id}`}>{label.name}</span>
          </span>
        ))}
      </div>
    </div>
  )
})
