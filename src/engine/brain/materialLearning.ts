import type { MaterialAction, MaterialKind, MaterialOpportunity, MaterialOutcome } from '../../types/materials'
import { practiceLimit, type MaterialPractice } from '../../types/materialPractice'
import type { Human, World } from '../../types/simulation'
import { materialNames } from '../materials'
import { logHuman } from '../islandJournal'
import { terrainElevationAt } from '../disasterTerrain'

type Pattern = Pick<MaterialPractice, 'gesture' | 'material' | 'otherMaterial'>

export const gestureLabels: Record<MaterialAction['gesture'], string> = {
  take: 'Ramasser', drop: 'Déposer', detach: 'Détacher', rub: 'Frotter', join: 'Assembler', wear: 'Porter sur les épaules',
}

export function samePractice(first: Pattern, second: Pattern): boolean {
  return first.gesture === second.gesture && first.material === second.material && first.otherMaterial === second.otherMaterial
}

export function describeGesture(pattern: { gesture: MaterialAction['gesture']; material: MaterialKind; otherMaterial?: MaterialKind }): string {
  const subject = materialNames[pattern.material]
  return pattern.otherMaterial ? `${gestureLabels[pattern.gesture]} · ${subject} / ${materialNames[pattern.otherMaterial]}`
    : `${gestureLabels[pattern.gesture]} · ${subject}`
}

export function describePractice(practice: MaterialPractice): string {
  const origin = { experience: 'Essai personnel', observation: 'Geste observé', testimony: 'Savoir transmis' }[practice.source]
  return `${describeGesture(practice)}. ${origin}. Effet perceptible estimé à ${Math.round(practice.change * 100)} %.`
}

/** Worlds and newborns start empty. A report never replaces a more reliable observation. */
export function storePractice(human: Human, incoming: MaterialPractice): boolean {
  const practices = human.materialKnowledge ??= []
  const i = practices.findIndex(known => samePractice(known, incoming))
  if (i >= 0) {
    if (incoming.source !== 'experience' && incoming.confidence <= practices[i].confidence) return false
    practices.splice(i, 1)
  } else if (practices.length >= practiceLimit) {
    let weakest = 0
    for (let j = 1; j < practices.length; j++) if (practices[j].confidence < practices[weakest].confidence) weakest = j
    if (incoming.source !== 'experience' && incoming.confidence <= practices[weakest].confidence) return false
    practices.splice(weakest, 1)
  }
  practices.push({ ...incoming })
  return true
}

/** Trace the short eye-to-hands segment over the height field. Open water can be seen across. */
function seesTrial(world: World, witness: Human, actor: Human, dx: number, dy: number): boolean {
  const cell = (x: number, y: number) => Math.floor(y) * world.width + Math.floor(x)
  const origin = cell(witness.x, witness.y), destination = cell(actor.x, actor.y)
  if (!world.tiles[origin] || !world.tiles[destination]) return false
  const steps = Math.ceil(4 * Math.max(Math.abs(dx), Math.abs(dy)))
  // Eye/hand height as a fraction of this map's normalized relief, not a height in metres.
  const eyes = terrainElevationAt(world, origin) + 0.06, hands = terrainElevationAt(world, destination) + 0.04
  for (let i = 1; i < steps; i++) {
    const along = i / steps
    const index = cell(witness.x - dx * along, witness.y - dy * along)
    if (index !== origin && index !== destination && terrainElevationAt(world, index) >= eyes + (hands - eyes) * along) return false
  }
  return true
}

/** Witnesses see movements and changes to materials. Only the actor felt the muscular effort. */
export function observeMaterialTrial(world: World, actor: Human, outcome: MaterialOutcome, changed: boolean): void {
  if (outcome.gesture === 'wear' && outcome.material === 'hide' && outcome.success) {
    observeWearingHide(world, actor)
    return
  }
  const effect = outcome.joined ? 'les pièces ont tenu ensemble' : outcome.abrasionGain > 0 ? 'une surface est devenue plus lisse'
    : outcome.massMoved > 0 ? 'l’objet a changé de place' : 'aucune modification visible'
  observeGesture(world, actor, outcome, changed, effect)
}

export function observeWearingHide(world: World, actor: Human): void {
  observeGesture(world, actor, { gesture: 'wear', material: 'hide' }, true, 'la peau couvrait ses épaules')
}

function observeGesture(world: World, actor: Human, outcome: Pattern, changed: boolean, effect: string): void {
  for (const witness of world.humans) {
    if (witness === actor || witness.health <= 0 || witness.activity === 'sleeping') continue
    const dx = witness.x - actor.x, dy = witness.y - actor.y
    if (dx * dx + dy * dy > 9 || !seesTrial(world, witness, actor, dx, dy)) continue
    const known = witness.materialKnowledge?.find(entry => samePractice(entry, outcome))
    if (known?.source === 'experience' || (known?.confidence ?? 0) >= 0.55) continue
    const prior = known?.confidence ?? 0
    const change = known ? known.change + 0.4 * (Number(changed) - known.change) : Number(changed)
    if (!storePractice(witness, { gesture: outcome.gesture, material: outcome.material,
      ...(outcome.otherMaterial && { otherMaterial: outcome.otherMaterial }),
      source: 'observation', change, value: known?.value ?? 0, confidence: prior + 0.35 * (0.55 - prior) })) continue
    if (known?.source !== 'observation' || (known.change >= 0.5) !== (change >= 0.5)) {
      logHuman(witness, `A vu ${actor.name} essayer le geste « ${describeGesture(outcome)} » (${effect}).`, world)
    }
  }
}

/** Candidates with identical visible materials offer the same experiment. Keep the first local representative. */
export function distinctTrials(options: readonly MaterialOpportunity[]): MaterialOpportunity[] {
  const seen = new Set<string>()
  const distinct: MaterialOpportunity[] = []
  for (const option of options) {
    const key = `${option.gesture}/${option.material}/${option.otherMaterial ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    distinct.push(option)
  }
  return distinct
}
