import type { AnimalSpecies, Position } from './simulation'

/** One visible impression in the ground. It contains no identity or current location of its maker. */
export interface AnimalTrack extends Position {
  species: AnimalSpecies
  heading: number
  surface: 'snow' | 'mud'
  at: number
  strength: number
}
