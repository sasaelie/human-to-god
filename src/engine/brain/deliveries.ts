import type { Human, Position } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from './AgentBrain'
import { bearing, canAdjustRoute } from './routeLearning'

const purposes = ['hut', 'canoe', 'hearth'] as const
export interface DeliveryTarget extends Position {
  project: typeof purposes[number]
}
export interface DeliveryEstimate extends DeliveryTarget {
  direction: number
  value: number
}

/** Use the actual work cell, not a waypoint where a traveller happened to stop. */
export function deliveryTarget(project: DeliveryTarget['project'], site: Readonly<Position>): DeliveryTarget {
  return { project, x: Math.floor(site.x), y: Math.floor(site.y) }
}

export function sameDelivery(a?: DeliveryTarget, b?: DeliveryTarget): boolean {
  return a === b || !!a && !!b && a.project === b.project && a.x === b.x && a.y === b.y
}

export function validDelivery(value: unknown, width: number, height: number): value is DeliveryTarget {
  if (!value || typeof value !== 'object') return false
  const site = value as Partial<DeliveryTarget>
  return !!site.project && purposes.includes(site.project) &&
    site.x !== undefined && Number.isInteger(site.x) && site.x >= 0 && site.x < width &&
    site.y !== undefined && Number.isInteger(site.y) && site.y >= 0 && site.y < height
}

/** A deposit needs a receipt for this attempt with matter actually moved. */
export function confirmedDelivery(person: Human, decision: AgentDecision, at: number, width: number): DeliveryTarget | undefined {
  const receipt = person.lastAction
  if (receipt?.kind !== 'work' || receipt.at !== at || receipt.action !== decision.type ||
      receipt.state !== 'performed' || !(receipt.massKg && receipt.massKg > 0)) return
  if (decision.type === 'buildHut' && receipt.targetId === decision.objectId) return deliveryTarget('hut', decision.site)
  if (decision.type === 'canoe' && decision.verb === 'supply' && receipt.targetId === decision.objectId) {
    return deliveryTarget('canoe', decision.bank)
  }
  if (decision.type === 'setHearthPiece' && receipt.targetId === decision.targetId) {
    return deliveryTarget('hearth', { x: decision.cell % width, y: Math.floor(decision.cell / width) })
  }
}

/** A minor tie-break between viable paths. Route duration and measured danger remain unchanged. */
export function deliveryPreference(view: AgentPerception, site: DeliveryTarget, step: Position): number {
  if (!view.carrying || !view.deliveryEstimates || !canAdjustRoute(view)) return 0
  const direction = bearing(step.x - view.x, step.y - view.y)
  const prior = view.deliveryEstimates.find(hint => hint.direction === direction && sameDelivery(hint, site))
  return 0.25 * (prior?.value ?? 0)
}
