import { completedAgeMonths, formatAgeYears } from '../engine/time'

/** Show only months an individual has actually lived through. */
export function formatIndividualAge(age: number): string {
  const totalMonths = completedAgeMonths(age)
  const years = Math.floor(totalMonths / 12)
  const months = totalMonths % 12
  if (years === 0) return `${months} mois`
  return months ? `${formatAgeYears(years)} et ${months} mois` : formatAgeYears(years)
}
