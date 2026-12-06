import type { Position } from '../types/simulation'

export interface MapBounds {
  left: number
  top: number
  right: number
  bottom: number
}

export interface MapView {
  width: number
  height: number
  scale: number
  offsetX: number
  offsetY: number
  zoomPercent: number
  canZoomIn: boolean
  canZoomOut: boolean
}

const minZoom = 0.6
const maxZoom = 16
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Screen coordinates are CSS pixels. Device-pixel scaling belongs to the renderer host. */
export class Camera {
  private width = 1
  private height = 1
  private fitScale = 1
  private zoom = 1
  private center: Position
  private focalPoint: Position = { x: 0.5, y: 0.5 }

  constructor(private readonly bounds: MapBounds) {
    this.center = this.home()
  }

  private home(): Position {
    return {
      x: (this.bounds.left + this.bounds.right) / 2,
      y: (this.bounds.top + this.bounds.bottom) / 2,
    }
  }

  get view(): MapView {
    const scale = this.fitScale * this.zoom
    return {
      width: this.width,
      height: this.height,
      scale,
      offsetX: this.focalPoint.x - this.center.x * scale,
      offsetY: this.focalPoint.y - this.center.y * scale,
      zoomPercent: Math.round(this.zoom * 100),
      canZoomIn: this.zoom < maxZoom,
      canZoomOut: this.zoom > minZoom,
    }
  }

  toWorld(point: Position): Position {
    const view = this.view
    return { x: (point.x - view.offsetX) / view.scale, y: (point.y - view.offsetY) / view.scale }
  }

  toScreen(point: Position): Position {
    const view = this.view
    return { x: point.x * view.scale + view.offsetX, y: point.y * view.scale + view.offsetY }
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    const portrait = this.height > this.width
    const compactLandscape = !portrait && this.height <= 440
    // The canvas fills the stage. Frame the coastline inside its chart furniture,
    // including the island names below the southern shore and the landscape legend.
    const left = portrait ? 18 : Math.min(compactLandscape ? 140 : 150, this.width * 0.16)
    const right = portrait ? 46 : Math.min(44, this.width * 0.06)
    const top = Math.min(this.height * 0.22, compactLandscape ? 14 : portrait ? 108 : 100)
    const bottom = Math.min(this.height * 0.36, compactLandscape ? 92 : portrait ? 160 : 98)
    const clearWidth = Math.max(1, this.width - left - right)
    const clearHeight = Math.max(1, this.height - top - bottom)
    this.focalPoint = { x: left + clearWidth / 2, y: top + clearHeight / 2 }
    this.fitScale = Math.min(
      clearWidth / Math.max(1, this.bounds.right - this.bounds.left),
      clearHeight / Math.max(1, this.bounds.bottom - this.bounds.top),
    )
  }

  reset(): void {
    this.center = this.home()
    this.zoom = 1
  }

  /** Keeps the map point under the old anchor under the new one during a pinch or drag. */
  transform(from: Position, to: Position, factor = 1): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return
    const old = this.view
    const mapX = (from.x - old.offsetX) / old.scale
    const mapY = (from.y - old.offsetY) / old.scale
    this.zoom = clamp(this.zoom * factor, minZoom, maxZoom)
    const scale = this.fitScale * this.zoom
    this.center = {
      x: clamp(mapX - (to.x - this.focalPoint.x) / scale, this.bounds.left, this.bounds.right),
      y: clamp(mapY - (to.y - this.focalPoint.y) / scale, this.bounds.top, this.bounds.bottom),
    }
  }

  zoomBy(factor: number, anchor: Position = this.focalPoint): void {
    this.transform(anchor, anchor, factor)
  }
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const midpoint = (a: Position, b: Position): Position => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

export type ChargeMode = 'hold' | 'half' | 'full'
export interface ChargePress { point: Position; startedAt: number; mode: ChargeMode }

export function chargeAt(press: ChargePress, now: number): number {
  if (press.mode === 'full') return 1
  if (press.mode === 'half') return .5
  return clamp((now - press.startedAt - 200) / 1300, 0, 1)
}

export function bindCamera(
  canvas: HTMLCanvasElement,
  camera: Camera,
  invalidate: () => void,
  onTap: (point: Position, radius: number, scale: number, charge?: number) => void,
  charging?: { mode(): ChargeMode | undefined; preview(press?: ChargePress): void },
) {
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const pointers = new Map<number, Position>()
  let tapOrigin: Position | undefined
  let pendingTap: { point: Position; touch: boolean } | undefined

  let press: ChargePress | undefined
  let keyHeld = false

  function cancel() {
    tapOrigin = undefined
    pendingTap = undefined
    keyHeld = false
    if (press) charging?.preview()
    press = undefined
  }

  function begin(point: Position): boolean {
    const mode = charging?.mode()
    if (!mode) return false
    press = { point, mode, startedAt: performance.now() }
    charging?.preview(press)
    return true
  }

  function act(point: Position, touch: boolean, charge?: number): void {
    const { scale } = camera.view
    onTap(camera.toWorld(point), (touch ? 20 : 12) / scale, scale, charge)
  }

  function markKeyboardTarget(visible: boolean): void {
    if (visible) canvas.dataset.keyboardTarget = 'true'
    else delete canvas.dataset.keyboardTarget
    invalidate()
  }

  canvas.addEventListener('focus', () => markKeyboardTarget(canvas.matches(':focus-visible')), options)
  canvas.addEventListener('blur', () => { cancel(); markKeyboardTarget(false) }, options)
  window.addEventListener('blur', cancel, options)
  window.addEventListener('keydown', event => { if (event.key === 'Escape') cancel() }, options)
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel() }, options)
  // A second finger can land on the HUD without sending a pointer event to the canvas.
  window.addEventListener('pointerdown', event => { if (event.target !== canvas || press) cancel() }, { ...options, capture: true })
  canvas.addEventListener('contextmenu', event => { if (charging?.mode()) event.preventDefault() }, options)

  function position(event: MouseEvent): Position {
    const rect = canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  canvas.addEventListener('pointerdown', (event) => {
    pendingTap = undefined
    if (event.button !== 0) return
    markKeyboardTarget(false)
    const point = position(event)
    tapOrigin = pointers.size === 0 ? point : undefined
    if (tapOrigin) begin(point)
    pointers.set(event.pointerId, point)
    canvas.setPointerCapture(event.pointerId)
    canvas.dataset.dragging = 'true'
  }, options)

  canvas.addEventListener('pointermove', (event) => {
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    const point = position(event)
    const start = tapOrigin ?? previous
    if (tapOrigin && distance(point, tapOrigin) <= 6) return
    cancel()
    const before = [...pointers.values()]
    pointers.set(event.pointerId, point)
    if (pointers.size === 1) {
      camera.transform(start, point)
    } else {
      const [oldA, oldB] = before
      const [newA, newB] = pointers.values()
      if (!oldA || !oldB || !newA || !newB) return
      const span = distance(oldA, oldB)
      if (span < 1) return
      camera.transform(midpoint(oldA, oldB), midpoint(newA, newB), distance(newA, newB) / span)
    }
    invalidate()
  }, options)

  function release(event: PointerEvent): void {
    if (!pointers.delete(event.pointerId)) return
    if (event.type === 'pointerup' && tapOrigin && distance(position(event), tapOrigin) <= 6) {
      const touch = event.pointerType === 'touch'
      if (press) {
        const { point } = press
        const charge = chargeAt(press, performance.now())
        cancel()
        // Long presses on touch screens do not always generate a click.
        act(point, touch, charge)
      } else {
        pendingTap = { point: position(event), touch }
      }
    }
    if (press) cancel()
    tapOrigin = undefined
    if (!pointers.size) delete canvas.dataset.dragging
  }
  canvas.addEventListener('pointerup', release, options)
  canvas.addEventListener('pointercancel', release, options)
  canvas.addEventListener('lostpointercapture', release, options)
  // Opening a dialog on pointerup would let the following native click land on its controls.
  canvas.addEventListener('click', () => {
    const tap = pendingTap
    pendingTap = undefined
    if (tap) act(tap.point, tap.touch)
  }, options)

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault()
    cancel()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1
    const delta = clamp(event.deltaY * unit, -240, 240)
    camera.zoomBy(Math.exp(-delta * 0.0025), position(event))
    invalidate()
  }, { ...options, passive: false })

  canvas.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (pointers.size && (event.key === ' ' || event.key === 'Enter')) {
      cancel()
      event.preventDefault()
      return
    }
    const origin = { x: 0, y: 0 }
    const step = event.shiftKey ? 4 : 52
    if (event.key !== ' ') cancel()
    switch (event.key) {
      case 'Escape': return
      case 'Enter':
      case ' ': {
        if (!event.repeat) {
          const { width, height } = camera.view
          const center = { x: width / 2, y: height / 2 }
          if (event.key === ' ' && begin(center)) keyHeld = true
          else {
            const mode = charging?.mode()
            act(center, false, mode && chargeAt({ point: center, mode, startedAt: 0 }, 0))
          }
        }
        break
      }
      case 'ArrowLeft': camera.transform(origin, { x: step, y: 0 }); break
      case 'ArrowRight': camera.transform(origin, { x: -step, y: 0 }); break
      case 'ArrowUp': camera.transform(origin, { x: 0, y: step }); break
      case 'ArrowDown': camera.transform(origin, { x: 0, y: -step }); break
      case '+':
      case '=': camera.zoomBy(1.25); break
      case '-': camera.zoomBy(1 / 1.25); break
      case 'Home': camera.reset(); break
      default: return
    }
    event.preventDefault()
    markKeyboardTarget(true)
  }, options)

  canvas.addEventListener('keyup', event => {
    if (event.key !== ' ' || !keyHeld || !press) return
    const { point } = press
    const charge = chargeAt(press, performance.now())
    cancel()
    event.preventDefault()
    act(point, false, charge)
  }, options)

  function unbind() {
    cancel()
    controller.abort()
    for (const id of pointers.keys()) {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    }
    delete canvas.dataset.dragging
    delete canvas.dataset.keyboardTarget
  }
  return Object.assign(unbind, { cancel })
}
