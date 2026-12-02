import type { MaterialAction, MaterialKind, MaterialObject, MaterialOpportunity } from '../../types/materials'
import type { ShelterLesson } from '../../types/shelterMemory'
import type { Human, World } from '../../types/simulation'
import type { AgentPerception } from './AgentBrain'
import { climateOf } from '../climate'
import { coverAt, isWadingAt } from '../exposure'
import { cellAt } from '../disasterTerrain'
import { logHuman } from '../islandJournal'
import { canBind, materialNames, previewMaterialPickup, type BindingPiece, materialShelterAt, supportedArea } from '../materials'

type Pair = ShelterLesson['materials']
const samePair = (pair: Pair, a: MaterialKind, b: MaterialKind) =>
  (pair[0] === a && pair[1] === b) || (pair[1] === a && pair[0] === b)

export function recordShelterGesture(world: World, human: Human, action: MaterialAction, coverBefore: number): void {
  if (action.gesture === 'join') {
    const object = world.objects?.find(item => item.id === action.targetId)
    if (object?.parts.length === 2) {
      human.shelterTrial = { objectId: object.id, materials: [object.parts[0].kind, object.parts[1].kind], joinedAt: world.elapsedSeconds }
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
  if (world.elapsedSeconds - trial.joinedAt > 20 + 40 * human.dna.curiosity) {
    delete human.shelterTrial
    return
  }
  const placed = trial.placed
  if (!placed || world.elapsedSeconds <= placed.at) return
  delete human.shelterTrial
  if (world.elapsedSeconds - placed.at > 3 || Math.hypot(human.x - placed.x, human.y - placed.y) > 0.1 ||
      climateOf(world).weather !== placed.weather || isWadingAt(world, cellAt(world, human))) return
  const object = world.objects?.find(piece => piece.id === trial.objectId)
  if (object?.location.kind !== 'ground' || Math.hypot(object.location.x - placed.x, object.location.y - placed.y) > 0.1) return
  // Other roofs or an interrupted trial can make the change imperceptible.
  const difference = coverAt(world, human.x, human.y) - placed.coverBefore
  const otherCover = materialShelterAt(world, human.x, human.y, object)
  if (difference > 0.025 && materialShelterAt(world, human.x, human.y) <= otherCover) return
  const previous = human.shelterLesson
  const matched = previous && samePair(previous.materials, ...trial.materials)
  if (difference < 0.025 && !matched) return
  const evidence = Math.max(0, Math.min(1, difference))
  if (previous && !matched && evidence < previous.relief * previous.confidence) return
  const confidence = matched ? previous.confidence : 0
  const relief = matched ? previous.relief + (evidence - previous.relief) / (1 + 3 * confidence) : evidence
  human.shelterLesson = { materials: trial.materials, relief,
    confidence: confidence + (1 - confidence) * (0.32 + 0.25 * human.dna.curiosity), at: world.elapsedSeconds }
  const precipitation = placed.weather === 'rain' ? 'la pluie' : 'la neige'
  logHuman(human, evidence > 0.025
    ? `J’ai posé mon assemblage (${materialNames[trial.materials[0]]} et ${materialNames[trial.materials[1]]}). À cet endroit, ${precipitation} m’atteint moins.`
    : 'Cette fois, en posant le même assemblage, je suis resté exposé.', world)
}

export interface ShelterPerception {
  pair: Pair
  certainty: number
  source: 'experience' | 'revelation'
  held: { id: string; kinds: MaterialKind[] }[]
}

/** Only divine knowledge permits estimating a new combination's function without ever trying it. */
export function perceiveShelter(world: World, human: Human, cover: number, options: MaterialOpportunity[],
  held: MaterialObject[], ground: { object: MaterialObject }[]): ShelterPerception | undefined {
  const learned = human.shelterLesson, illuminated = human.illuminatedAtAge !== undefined
  if ((!learned && !illuminated) || cover > 0.45 || climateOf(world).weather === 'clear' || isWadingAt(world, cellAt(world, human))) return
  const hand = held.map(piece => ({ id: piece.id, kinds: piece.parts.map(part => part.kind) }))
  if (illuminated) {
    const local: BindingPiece[] = [...held]
    for (const option of options) {
      const piece = previewMaterialPickup(option, ground)
      if (piece) local.push(piece)
    }
    let best: Pair | undefined
    let bestArea = 0.025
    for (const [i, a] of local.entries()) {
      if (a.parts.length >= 2 && held.some(piece => piece === a)) {
        const area = supportedArea(a.parts)
        if (area > bestArea) { bestArea = area; best = [a.parts[0].kind, a.parts[1].kind] }
      }
      for (let j = i + 1; j < local.length; j++) {
        const b = local[j]
        if (a.parts.length !== 1 || b.parts.length !== 1 || !canBind(a, b)) continue
        const area = supportedArea([...a.parts, ...b.parts])
        if (area > bestArea) { bestArea = area; best = [a.parts[0].kind, b.parts[0].kind] }
      }
    }
    if (best) return { pair: best, certainty: 1, source: 'revelation', held: hand }
  }
  if (!learned || learned.relief <= 0.025) return
  const retention = 1 / (1 + (world.elapsedSeconds - learned.at) / (600 + 2400 * learned.confidence))
  return { pair: [...learned.materials], certainty: learned.confidence * retention, source: 'experience', held: hand }
}

/** Re-use a material sequence only when its effect is wanted and the necessary gesture is possible. */
export function shelterChoice(view: AgentPerception): { action: MaterialAction; score: number } | undefined {
  const memory = view.shelter, options = view.materialOptions
  if (!memory || !options?.length) return
  const held = memory.held, pair = memory.pair
  const assembled = held.find(item => item.kinds.length >= 2 && samePair(pair, item.kinds[0], item.kinds[1]))
  const joined = options.find(action => action.gesture === 'join' && action.otherMaterial && samePair(pair, action.material, action.otherMaterial))
  const missing = [...pair]
  for (const item of held) {
    const i = missing.indexOf(item.kinds[0])
    if (i !== -1) missing.splice(i, 1)
  }
  const action = assembled ? options.find(action => action.gesture === 'drop' && action.targetId === assembled.id) :
    joined ?? options.find(action => (action.gesture === 'take' || action.gesture === 'detach') && missing.includes(action.material))
  if (!action) return
  const wet = (view.neuralContext?.wetness ?? 0) / 100, cold = Math.max(0, -(view.thermalLoad ?? 0) / 100)
  const score = memory.certainty * (0.85 + 0.65 * wet + cold) * (1 - (view.neuralContext?.canopyCover ?? 0))
  return { action, score }
}
