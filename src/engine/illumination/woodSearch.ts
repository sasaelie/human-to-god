import type { Position } from '../../types/simulation'
import type { AgentPerception } from '../brain/AgentBrain'
import { chooseWoodcuttingTool } from './implements'
import { explorationRoute, routeTo, type KnownRoute } from './routes'
import type { BuildingChoice } from './woodSupply'

export interface WoodTrip {
  project: 'cabane' | 'pirogue'
  origin: Position
  treeId: string
  startedAt: number
  destination?: Position
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const searchTime = 28

/** Recognised loose stone and abandoned axes are personal observations, including when a site has since been emptied. */
export function rememberToolStone(view: AgentPerception): Position[] {
  const places: Position[] = []
  for (const piece of view.workshop?.options ?? []) {
    if (piece.kind !== 'stoneAxe' || places.some(p => distance(p, piece) < 1)) continue
    places.push({ x: piece.x, y: piece.y })
    if (places.length === 4) return places
  }
  for (const prior of view.illuminationMind?.toolStones ?? []) {
    if (distance(prior, view) > 1.5 && !places.some(p => distance(p, prior) < 1)) places.push(prior)
    if (places.length === 4) break
  }
  return places
}

function travel(trip: WoodTrip, path: KnownRoute | undefined, thought: string, reason: 'recall' | 'explore' = 'recall'): BuildingChoice | undefined {
  if (!path || path.distance < 0.05) return
  return { woodTrip: trip, thought, preparingCutter: true, excursionSeconds: path.seconds,
    decision: { type: 'move', reason, direction: path.direction, waypoint: path.waypoint } }
}

function search(view: AgentPerception, trip: WoodTrip): BuildingChoice | undefined {
  const cutter = chooseWoodcuttingTool(view)
  if (cutter) return { ...cutter, woodTrip: trip, preparingCutter: true, thought: cutter.thought + ' Il manque du bois pour la ' + trip.project + '.' }
  if (view.time - trip.startedAt >= searchTime) return
  for (const place of view.illuminationMind?.toolStones ?? []) {
    if (distance(view, place) <= 1.5) continue
    const choice = travel(trip, routeTo(view, place, 0.9), 'Je retourne vérifier si la pierre que j’ai vue est toujours là.')
    if (choice) return choice
  }
  const route = explorationRoute(view, trip.destination)
  if (!route) return
  return travel({ ...trip, destination: route.destination }, route, 'Il me faut une pierre pour ma hache. Je vais en chercher et je retiens le chemin du retour.', 'explore')
}

export function chooseStoneSearch(view: AgentPerception, project: WoodTrip['project'], tree: { id: string }): BuildingChoice | undefined {
  const previous = view.illuminationMind?.woodTrip
  const same = previous?.project === project && previous.treeId === tree.id
  const trip = same && view.time - previous.startedAt < searchTime * 2 ? previous :
    { origin: { x: view.x, y: view.y }, startedAt: view.time, treeId: tree.id, project }
  return search(view, trip)
}

export function continueStoneSearch(view: AgentPerception): (BuildingChoice & { pursuit: 'hut' | 'canoe' }) | undefined {
  const trip = view.illuminationMind?.woodTrip
  if (!trip || !view.illuminated || distance(view, trip.origin) < 1.6 || view.time - trip.startedAt >= 3 * searchTime ||
      view.onBurningGround || view.energy < 30 || view.health < 55 || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  const equipped = !!view.workshop?.equipped.stoneAxe
  const returning = equipped || view.time - trip.startedAt >= searchTime
  const choice = returning ? travel(trip, routeTo(view, trip.origin, 0.65), equipped ?
    'Je rapporte ma hache là où j’avais besoin de bois.' : 'Je reviens au chantier après avoir cherché une pierre.') : search(view, trip)
  if (choice) return { ...choice, pursuit: trip.project === 'cabane' ? 'hut' : 'canoe' }
}
