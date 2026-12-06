import { useEffect, useRef, useState } from 'react'
import { Check, Focus, Layers3, Map, Minus, Mountain, PawPrint, Plus } from 'lucide-react'
import type { MapLayers } from '../renderer/CanvasRenderer'
import type { MapView } from '../renderer/camera'

const layerOptions = [
  { key: 'relief', title: 'Relief et végétation', icon: Mountain },
  { key: 'entities', title: 'Habitants et ressources', icon: PawPrint },
  { key: 'labels', title: 'Noms des îles', icon: Map },
] as const
const scaleUnits = [100, 50, 20, 10, 5, 2, 1, .5, .2, .1]
const scaleNumbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

interface MapControlsProps {
  view?: MapView
  layers: MapLayers
  onLayer: (key: keyof MapLayers) => void
  onReset: () => void
  onZoomIn: () => void
  onZoomOut: () => void
}

export function MapControls({ view, layers, onLayer, onReset, onZoomIn, onZoomOut }: MapControlsProps) {
  const [open, setOpen] = useState(false)
  const layerControl = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !layerControl.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  const scale = view?.scale ?? 4
  const units = scaleUnits.find(value => value * scale <= 90) ?? .1
  return (
    <>
      <div className="map-actions" role="group" aria-label="Navigation cartographique">
        <div className="map-tools glass">
          <div ref={layerControl} className="layers-control">
            <button
              ref={trigger}
              className="map-tool"
              aria-label="Calques de la carte"
              title="Calques de la carte"
              aria-expanded={open}
              aria-controls={open ? 'map-layers' : undefined}
              onClick={() => setOpen(!open)}
            >
              <Layers3 size={18} />
            </button>
            {open && (
              <section id="map-layers" className="layers-popover glass">
                <h2>Calques de la carte</h2>
                {layerOptions.map(({ key, title, icon: Icon }) => (
                  <label key={key}>
                    <Icon size={16} />
                    <span>{title}</span>
                    <input type="checkbox" checked={layers[key]} onChange={() => onLayer(key)} />
                    <span className="toggle-check" aria-hidden="true">
                      {layers[key] && <Check size={12} />}
                    </span>
                  </label>
                ))}
              </section>
            )}
          </div>
          <button
            className="map-tool"
            onClick={onReset}
            aria-label="Recentrer l’archipel"
            title="Recentrer l’archipel"
          >
            <Focus size={18} />
          </button>
        </div>
        <div className="zoom-stack glass">
          <button
            onClick={onZoomIn}
            aria-label="Zoom avant"
            title="Zoom avant"
            disabled={view?.canZoomIn === false}
          >
            <Plus size={19} />
          </button>
          <output aria-label="Niveau de zoom">
            {view?.zoomPercent ?? 100}
            <span>%</span>
          </output>
          <button
            onClick={onZoomOut}
            aria-label="Zoom arrière"
            title="Zoom arrière"
            disabled={view?.canZoomOut === false}
          >
            <Minus size={19} />
          </button>
        </div>
      </div>
      <div className="scale-key" aria-hidden="true">
        <span>{scaleNumbers.format(units)} {units > 1 ? 'tuiles' : 'tuile'}</span>
        <i style={{ width: units * scale }} />
      </div>
    </>
  )
}
