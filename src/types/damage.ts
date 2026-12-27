export const injuryLabels = {
  cold: 'Froid', heat: 'Chaleur', hunger: 'Faim', thirst: 'Soif',
  bite: 'Morsures', poison: 'Baies toxiques', salt: 'Eau salée',
  smoke: 'Fumée', wildfire: 'Incendie', hearth: 'Foyer', torch: 'Branche en feu',
  impact: 'Astéroïde', wave: 'Tsunami', lightning: 'Foudre', other: 'Autre blessure',
} as const

export type InjuryKind = keyof typeof injuryLabels

/** One bounded counter per physical source. No list of ticks or model inputs. */
export interface HealthHistory {
  initial: number
  losses: Partial<Record<InjuryKind, number>>
  healed: number
  finalLoss?: number
}
