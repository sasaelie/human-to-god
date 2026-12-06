import type { AgentPerception } from '../brain/AgentBrain'
import { availableLocationSighting, type LocationSighting } from '../brain/resourceSightings'
import { materialProperties, materialReach } from '../materials'
import { routeTo, type KnownRoute } from './routes'

type MaterialSighting = Readonly<Extract<LocationSighting, { family: 'material' }>>

export function rememberedPieceMass(site: MaterialSighting): number {
  const unit = materialProperties[site.kind].mass
  const stock = site.stockKg ?? unit
  return site.form === 'attached' ? (stock >= unit ? unit : Infinity) : stock
}

/** Sightings can justify a trip. A project can use a piece only after a new percept. */
export function rememberedMaterialRoute(view: AgentPerception, suitable: (site: MaterialSighting) => boolean):
  { route: KnownRoute; site: MaterialSighting } | undefined {
  let best: { route: KnownRoute; site: MaterialSighting } | undefined
  let cost = Infinity
  for (const site of view.locationSightings ?? []) {
    if (site.family !== 'material' || !availableLocationSighting(site, view.time) || !suitable(site)) continue
    // Seeing the terrain is not enough to determine whether a remembered piece has disappeared.
    // A real local affordance takes over, or a close check disproves the sighting.
    const seen = view.visibleResources?.some(piece => piece.family === 'material' &&
      (site.id ? piece.id === site.id : piece.kind === site.kind && piece.x === site.x && piece.y === site.y))
    if (seen) continue
    const route = routeTo(view, site, materialReach * 0.8)
    if (!route?.complete || route.distance < 0.05) continue
    const estimate = route.seconds + (route.dangerSeconds ?? 0)
    if (estimate < cost) { cost = estimate; best = { route, site } }
  }
  return best
}
