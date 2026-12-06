import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { WOOD_BILLET_KG, woodcutReach } from '../woodcutting'
import { routeTo } from './routes'
import { chooseStoneSearch, type WoodTrip } from './woodSearch'
import type { HutTrip } from './huts'

export interface BuildingChoice {
  decision: AgentDecision
  thought: string
  excursionSeconds?: number
  preparingCutter?: true
  woodTrip?: WoodTrip
  hutTrip?: HutTrip
}

/** A trunk is worth working only for an identified shortage at a viable building site. */
export function chooseWoodSupply(view: AgentPerception, project: 'cabane' | 'pirogue',
  neededKg: number, availableKg: number): BuildingChoice | undefined {
  if (!view.illuminated || !view.woodcutting?.sites.length || neededKg <= availableKg + 1e-8 ||
      view.onBurningGround || view.energy < 28 || view.health < 45 || (view.senses?.air?.pressure ?? 0) >= 0.16) return

  const sites = view.woodcutting.sites.flatMap(site => {
    if (site.remainingKg <= 0) return []
    const path = routeTo(view, site, woodcutReach * 0.88)
    if (!path?.complete) return []
    return [{ site, path, cost: path.seconds + (path.dangerSeconds ?? 0) + site.work }]
  })
  // Recover fallen wood before felling a living tree. Within each group, favour less walking and remaining labour.
  sites.sort((a, b) => Number(a.site.stage === 'standing') - Number(b.site.stage === 'standing') || a.cost - b.cost)
  const target = sites[0]
  if (!target) return
  const { site, path } = target
  const room = view.illuminationProject?.freeKg ?? 0
  if (room + 1e-8 < Math.min(WOOD_BILLET_KG, site.remainingKg)) {
    // The building planner delivers usable stock already held before taking this alternative.
    // Leave meals, hides and lit branches in their normal roles. The dropped object remains at the worksite.
    const spare = view.illuminationProject?.pieces.find(piece => piece.held && piece.parts.length === 1 &&
      piece.parts[0].kind !== 'hide' && (view.workshop?.equipped.stoneAxe || piece.parts[0].kind !== 'stone'))
    const action = spare && view.materialOptions?.find(a => a.gesture === 'drop' && a.targetId === spare.id)
    if (action) return { decision: { type: 'manipulate', action }, thought: 'Je pose cet objet ici pour pouvoir transporter le bois.' }
    if (view.workshop?.equipped.stoneAxe) return
  }
  if (!view.workshop?.equipped.stoneAxe) return chooseStoneSearch(view, project, site)
  const fell = site.stage === 'standing'
  if (path.distance > 0.001) return {
    decision: { type: 'move', reason: 'approach', direction: path.direction, waypoint: path.waypoint }, excursionSeconds: path.seconds,
    thought: `Je rejoins ${fell ? 'l’arbre' : 'le tronc tombé'} avec ma hache pour obtenir le bois de la ${project}.`,
  }
  return { decision: { type: 'workTree', treeId: site.id, job: fell ? 'fell' : 'split' },
    thought: fell ? `Les branches accessibles ne suffisent pas. Je coupe cet arbre pour la ${project}.` :
      `Je débite un morceau transportable du tronc pour la ${project}.` }
}
