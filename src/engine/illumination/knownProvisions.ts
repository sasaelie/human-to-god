import type { AgentPerception } from '../brain/AgentBrain'
import { HYDRATION, RESOURCES, WILDLIFE } from '../constants'
import { observesCell, routeTo } from './routes'

/** Before an optional excursion, estimate a journey back to a real provision or an unverified recollection. */
export function travelTimeToProvision(view: AgentPerception, kind: 'food' | 'water'): number | undefined {
  const reach = kind === 'water' ? HYDRATION.drinkRadius : RESOURCES.eatRadius
  for (const entity of view.nearby) {
    if (kind === 'water' ? entity.kind !== 'fresh_water' : entity.kind !== 'berry_safe' && entity.kind !== 'prey') continue
    if (entity.inReach) return 0
    const path = routeTo(view, entity, entity.kind === 'prey' ? WILDLIFE.contactRange : reach)
    if (path?.complete) return path.seconds
  }
  const memories = [...view.spatialMemory.filter(site => site.strength > 0.1), ...(view.illuminationMind?.landmarks ?? [])]
  const checked = view.illuminationMind?.survival?.rejected ?? view.illuminationMind?.checkedSites
  for (const site of memories) {
    if (site.kind !== kind || observesCell(view, site)) continue
    if (checked?.some(s => s.need === kind &&
        view.time - s.at < RESOURCES.regrowthSeconds && Math.hypot(s.x - site.x, s.y - site.y) < 1.5)) continue
    const path = routeTo(view, site, reach)
    if (path) return path.seconds
  }
}
