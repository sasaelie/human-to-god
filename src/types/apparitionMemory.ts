import type { Knowledge, Position } from './simulation'

export const GUIDE_SITE_RADIUS = 1.65
export const guideResponses = ['noticed', 'followed', 'declined', 'helped', 'hurt', 'neutral'] as const
export type GuideResponse = typeof guideResponses[number]

interface SeenPlace extends Position {
  sourceId: string
  /** Time of the actual observation, in simulated seconds. */
  at: number
}

export interface ApparitionMemory {
  fright?: SeenPlace & { strength: number }
  guide?: SeenPlace & { response: GuideResponse }
  guideTrust?: Knowledge
}
