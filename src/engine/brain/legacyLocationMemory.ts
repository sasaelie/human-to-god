import type { Human, Position } from '../../types/simulation'
import { legacyResourceLocation, limitLocationSightings, type LocationSighting } from './resourceSightings'

const placeKey = (family: string, place: Position) => `${family}/${place.x}/${place.y}`

/** Promote only sightings actually recorded in 0.17. Other spatial memories keep their original provenance. */
export function readLocationSightings(human: Human): LocationSighting[] | undefined {
  if (human.locationSightings !== undefined) return human.locationSightings
  const mind = human.illuminationMind
  if (!human.resourceSightings?.length && !mind?.landmarks?.length) return

  const sightings = new Map<string, LocationSighting>()
  function remember(sighting: LocationSighting) {
    const key = placeKey(sighting.kind, sighting)
    const older = sightings.get(key)
    if (!older) {
      sightings.set(key, sighting)
      return
    }
    const latest = older.seenAt >= sighting.seenAt ? older : sighting
    const checkedEmptyAt = Math.max(older.checkedEmptyAt ?? -Infinity, sighting.checkedEmptyAt ?? -Infinity)
    sightings.set(key, checkedEmptyAt >= latest.seenAt ? { ...latest, checkedEmptyAt } : latest)
  }

  for (const site of human.resourceSightings ?? []) remember({ ...legacyResourceLocation(site), lastPresentAt: site.seenAt })
  for (const { kind, at: seenAt, x, y } of mind?.landmarks ?? []) {
    if (kind === 'water') remember({ family: 'water', kind: 'fresh_water', x, y, seenAt, lastPresentAt: seenAt })
    else remember({ family: 'food', kind: 'berry_safe', x, y, seenAt, lastPresentAt: seenAt })
  }

  const checked = new Map<string, number>()
  for (const group of [mind?.checkedSites, mind?.survival?.rejected]) {
    for (const site of group ?? []) {
      const key = placeKey(site.need, site)
      checked.set(key, Math.max(site.at, checked.get(key) ?? 0))
    }
  }
  return limitLocationSightings([...sightings.values()].map(sighting => {
    // The old generic checks only looked for fresh water and edible food.
    if (sighting.kind !== 'fresh_water' && sighting.kind !== 'berry_safe') return sighting
    const at = checked.get(placeKey(sighting.family, sighting))
    return at !== undefined && at >= sighting.seenAt && at > (sighting.checkedEmptyAt ?? -Infinity)
      ? { ...sighting, checkedEmptyAt: at } : sighting
  }))
}

export function restoreLocationSightings(human: Human): void {
  if (human.locationSightings !== undefined) return
  const sightings = readLocationSightings(human)
  if (sightings?.length) human.locationSightings = sightings
}
