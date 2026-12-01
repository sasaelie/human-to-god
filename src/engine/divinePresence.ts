import type { DivineApparition, Position, World } from '../types/simulation'
import { nextSerial } from './entityIds'
import { recordIslandEvent } from './islandJournal'

/** Lifetimes follow the simulation clock, and therefore stop while the world is paused. */
export const APPARITION_DURATION_SECONDS = 250
export const MAX_APPARITIONS = 8

type PresenceResult = { ok: boolean; message: string; apparitionId?: string }

function withinWorld(world: World, point: Readonly<Position> | undefined): point is Readonly<Position> {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x >= 0 && point.x < world.width && point.y >= 0 && point.y < world.height
}

/** Place a visible presence; the suggested destination has no hidden reward or knowledge. */
export function placeApparition(
  world: World, kind: DivineApparition['kind'], point: Readonly<Position>, destination?: Readonly<Position>,
): PresenceResult {
  if (kind !== 'angel' && kind !== 'dread') return { ok: false, message: 'Cette apparition est inconnue.' }
  if (!withinWorld(world, point)) return { ok: false, message: 'Touchez un endroit sur la carte.' }
  if (kind === 'angel' && !withinWorld(world, destination)) {
    return { ok: false, message: 'Choisissez sur la carte le lieu à indiquer avant de faire apparaître l’ange.' }
  }
  if (kind === 'dread' && destination !== undefined) return { ok: false, message: 'Cette apparition ne donne pas de direction.' }

  const active = (world.apparitions ?? []).filter(apparition => apparition.expiresAt > world.elapsedSeconds)
  if (active.length >= MAX_APPARITIONS) return { ok: false, message: 'Huit apparitions sont déjà présentes sur l’archipel.' }
  const serial = nextSerial(active, 'apparition-', world.nextApparitionId)
  if (!Number.isSafeInteger(serial + 1)) return { ok: false, message: 'Cette partie ne peut plus enregistrer de nouvelle apparition.' }
  const apparition: DivineApparition = {
    id: `apparition-${serial}`, kind, x: point.x, y: point.y,
    appearedAt: world.elapsedSeconds, expiresAt: world.elapsedSeconds + APPARITION_DURATION_SECONDS,
    ...(kind === 'angel' && destination ? { destination: { x: destination.x, y: destination.y } } : {}),
  }
  world.apparitions = [...active, apparition]
  world.nextApparitionId = serial + 1
  return { ok: true, apparitionId: apparition.id, message: kind === 'angel'
    ? 'Un ange apparaît et indique le lieu choisi.' : 'Une apparition inquiétante se manifeste.' }
}

/** Expire only after simulation time has advanced; preserve the identity until then. */
export function updateApparitions(world: World): void {
  if (!world.apparitions?.some(apparition => apparition.expiresAt <= world.elapsedSeconds)) return
  const remaining: DivineApparition[] = []
  for (const apparition of world.apparitions) {
    if (apparition.expiresAt > world.elapsedSeconds) remaining.push(apparition)
    else recordIslandEvent(world, 'divine', apparition.kind === 'angel'
      ? 'Un ange disparaît.' : 'Une apparition inquiétante disparaît.')
  }
  world.apparitions = remaining
}
