import { effectiveCuriosity } from './cognition'
import type { MaterialAction, MaterialKind, MaterialObject, MaterialOpportunity } from '../../types/materials'
import type { Human, World } from '../../types/simulation'
import type { AgentPerception } from './AgentBrain'
import { climateOf } from '../climate'
import { shelteredCave } from '../caves'
import { canopyCoverAt, coverAt, isWadingAt } from '../exposure'
import { cellAt } from '../disasterTerrain'
import { logHuman } from '../islandJournal'
import { canBind, gestureEffort, materialNames, previewMaterialPickup, type BindingPiece, materialShelterAt, supportedArea } from '../materials'
import { DECISION_SECONDS } from '../constants'
import { bodySignals, injuryForecast } from './bodySignals'

const perceptible = 0.025
const list = new Intl.ListFormat('fr', { style: 'long', type: 'conjunction' })
const kindsOf = (piece: BindingPiece) => piece.parts.map(part => part.kind)

/** Subtract individual ingredients, including repeated ones; reject pieces from a different assembly. */
function missingKinds(wanted: MaterialKind[], present: MaterialKind[]): MaterialKind[] | undefined {
  const missing = [...wanted]
  for (const kind of present) {
    const index = missing.indexOf(kind)
    if (index < 0) return
    missing.splice(index, 1)
  }
  return missing
}

export function recordShelterGesture(world: World, human: Human, action: MaterialAction, coverBefore: number): void {
  if (action.gesture === 'join') {
    const object = world.objects?.find(item => item.id === action.targetId)
    if (object && object.parts.length >= 2) {
      human.shelterTrial = { objectId: object.id, materials: kindsOf(object), joinedAt: world.elapsedSeconds }
    }
    return
  }
  const trial = human.shelterTrial
  if (!trial || trial.objectId !== action.targetId || action.gesture !== 'drop') return
  const weather = climateOf(world).weather
  if (weather !== 'clear' && !isWadingAt(world, cellAt(world, human))) trial.placed = { at: world.elapsedSeconds, x: human.x, y: human.y, coverBefore, weather }
}

/** Compare rain on the same spot before/after placing one's own assembly. One placement yields one sample. */
export function assessShelterTrial(world: World, human: Human): void {
  const trial = human.shelterTrial
  if (!trial) return
  const curiosity = effectiveCuriosity(human.dna, human.illuminatedAtAge !== undefined)
  if (world.elapsedSeconds - trial.joinedAt > 20 + 40 * curiosity) {
    delete human.shelterTrial
    return
  }
  const placed = trial.placed
  if (!placed || world.elapsedSeconds <= placed.at) return
  delete human.shelterTrial
  if (world.elapsedSeconds - placed.at > 3 || Math.hypot(human.x - placed.x, human.y - placed.y) > 0.1 ||
      climateOf(world).weather !== placed.weather || isWadingAt(world, cellAt(world, human))) return
  const object = world.objects?.find(piece => piece.id === trial.objectId)
  if (object?.location.kind !== 'ground' || Math.hypot(object.location.x - placed.x, object.location.y - placed.y) > 0.1 ||
      missingKinds(trial.materials, kindsOf(object))?.length !== 0) return

  if (shelteredCave(world, human)) return
  const canopy = canopyCoverAt(world, human.x, human.y)
  const otherShelter = materialShelterAt(world, human.x, human.y, object)
  const background = 1 - (1 - canopy) * (1 - otherShelter)
  const difference = coverAt(world, human.x, human.y, human) - placed.coverBefore
  // Background changes or an existing roof can mask the effect of this particular object.
  if (Math.abs(background - placed.coverBefore) >= perceptible || (background >= perceptible && difference < perceptible)) return
  const previous = human.shelterLesson
  const matched = previous && missingKinds(previous.materials, trial.materials)?.length === 0
  if (difference < perceptible && !matched) return
  const evidence = Math.max(0, Math.min(1, difference))
  if (previous && !matched && evidence < previous.relief * previous.confidence) return
  const confidence = matched ? previous.confidence : 0
  const relief = matched ? previous.relief + (evidence - previous.relief) / (1 + 3 * confidence) : evidence
  human.shelterLesson = { materials: trial.materials, relief,
    confidence: confidence + (1 - confidence) * (0.32 + 0.25 * curiosity), at: world.elapsedSeconds }
  const precipitation = placed.weather === 'rain' ? 'la pluie' : 'la neige'
  logHuman(human, evidence >= perceptible
    ? `J’ai posé mon assemblage (${list.format(trial.materials.map(kind => materialNames[kind]))}). À cet endroit, ${precipitation} m’atteint moins.`
    : `Après avoir posé le même assemblage, je sens toujours autant ${precipitation}.`, world)
}

interface PerceivedPiece { id: string; kinds: MaterialKind[] }
export interface ShelterPerception {
  materials: MaterialKind[]
  expectedRelief: number
  source: 'experience' | 'revelation'
  held: PerceivedPiece[]
  pickups: PerceivedPiece[]
}

/** Only divine knowledge permits estimating a new combination's function without ever trying it. */
export function perceiveShelter(world: World, human: Human, cover: number, options: MaterialOpportunity[],
  held: MaterialObject[], ground: { object: MaterialObject }[]): ShelterPerception | undefined {
  const learned = human.shelterLesson, illuminated = human.illuminatedAtAge !== undefined
  if ((!learned && !illuminated) || cover > 0.45 || climateOf(world).weather === 'clear' || isWadingAt(world, cellAt(world, human))) return
  const hand = held.map(piece => ({ id: piece.id, kinds: kindsOf(piece) }))
  const pickups: PerceivedPiece[] = []
  const local: BindingPiece[] = [...held]
  for (const option of options) {
    const piece = previewMaterialPickup(option, ground)
    if (!piece) continue
    local.push(piece)
    pickups.push({ id: option.targetId, kinds: kindsOf(piece) })
  }
  if (illuminated) {
    let best: MaterialKind[] | undefined
    let bestArea = perceptible
    for (const [i, a] of local.entries()) {
      if (a.parts.length >= 2) {
        const area = supportedArea(a.parts)
        if (area > bestArea) { bestArea = area; best = kindsOf(a) }
      }
      for (let j = i + 1; j < local.length; j++) {
        const b = local[j]
        if (!canBind(a, b)) continue
        const parts = [...a.parts, ...b.parts]
        const area = supportedArea(parts)
        if (area > bestArea) { bestArea = area; best = parts.map(part => part.kind) }
      }
    }
    if (best) return { materials: best, expectedRelief: bestArea * 0.75, source: 'revelation', held: hand, pickups }
  }
  if (!learned || learned.relief <= perceptible) return
  const retention = 1 / (1 + (world.elapsedSeconds - learned.at) / (600 + 2400 * learned.confidence))
  return { materials: [...learned.materials], expectedRelief: learned.relief * retention, source: 'experience', held: hand, pickups }
}

/** Re-use a material sequence only when its effect is wanted and the necessary gesture is possible. */
export function shelterChoice(view: AgentPerception): { action: MaterialAction; score: number } | undefined {
  const memory = view.shelter, options = view.materialOptions
  if (!memory || !options?.length) return
  const { materials, held, pickups } = memory
  // Compare protection, not raw surface. The cover here already includes any roof on the ground.
  // An empirical lesson measures additional relief, whereas revelation predicts total roof cover.
  const gain = memory.expectedRelief - (view.neuralContext?.canopyCover ?? 0)
  if (memory.source === 'revelation' && gain < perceptible) return
  const assembled = held.find(item => missingKinds(materials, item.kinds)?.length === 0)
  let action: MaterialOpportunity | undefined
  if (assembled) {
    action = options.find(option => option.gesture === 'drop' && option.targetId === assembled.id)
  } else {
    const matching = held.filter(item => missingKinds(materials, item.kinds) !== undefined)
    const missing = missingKinds(materials, matching.flatMap(item => item.kinds))
    if (!missing) return
    if (matching.length >= 2) {
      action = options.find(option => option.gesture === 'join' && option.revealedChange !== false &&
        matching.some(item => item.id === option.targetId) && matching.some(item => item.id === option.otherId))
    } else {
      action = options.find(option => (option.gesture === 'take' || option.gesture === 'detach') &&
        pickups.some(piece => piece.id === option.targetId && missingKinds(missing, piece.kinds) !== undefined &&
          (piece.kinds.length < materials.length || gain >= perceptible)))
    }
  }
  if (!action) return
  if (!assembled && memory.source === 'revelation') {
    // At most two pieces form the proposed roof. A roof already in hand is free to put down.
    const whole = pickups.some(piece => piece.id === action.targetId && piece.kinds.length === materials.length)
    const takes = whole ? 1 : Math.max(0, 2 - held.filter(piece => missingKinds(materials, piece.kinds) !== undefined).length)
    const joins = whole ? 0 : 1
    const work = (takes + joins) * DECISION_SECONDS
    const state = bodySignals(view)
    if (view.energy < takes * gestureEffort.take + joins * gestureEffort.join + work * state.energyRate ||
        injuryForecast(state, work).total >= view.health) return
    // A very small improvement cannot justify spending the last reserves on assembly.
    const stay = Math.min(15, state.waterTime, state.foodTime) - work
    if (state.alarm && gain * stay < work * 0.5) return
  }
  const wet = (view.neuralContext?.wetness ?? 0) / 100, cold = Math.max(0, -(view.thermalLoad ?? 0) / 100)
  const score = memory.expectedRelief * (1 + wet + cold) * (1 - (view.neuralContext?.canopyCover ?? 0))
  return { action, score }
}
