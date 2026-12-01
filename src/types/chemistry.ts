/** Approximate NaCl solubility near 25 °C in kg salt per kg water. */
export const SALT_SOLUBILITY_KG_PER_KG_WATER = 0.36

/** A small coastal depression. Masses are measured in kilograms. */
export interface BrinePool {
  id: string
  x: number
  y: number
  waterKg: number
  dissolvedSaltKg: number
  capacityKg: number
  /** Dissolved salt carried away when rain exceeds the basin capacity. */
  runoffSaltKg?: number
}
