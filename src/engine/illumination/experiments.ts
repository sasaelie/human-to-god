import type { MaterialKind, MaterialOpportunity } from '../../types/materials'
import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { samePractice } from '../brain/materialLearning'
import { DECISION_SECONDS } from '../constants'
import { materialNames } from '../materials'
import { travelTimeToProvision } from './knownProvisions'
import { arrivalRisk } from './routes'

interface Experiment {
  decision: AgentDecision
  novelty: number
  thought: string
}

/** One optional, immediately feasible trial. A predicted change is not an observed result. */
export function chooseExperiment(view: AgentPerception): Experiment | undefined {
  const mind = view.illuminationMind
  if (!view.illuminated || !view.materialOptions?.length || view.isSleeping || view.onBurningGround ||
      view.health < 65 || view.energy < 55 || Math.max(view.hunger, view.thirst ?? 0) >= 40 ||
      Math.abs(view.thermalLoad ?? 0) >= 20 || (view.senses?.air?.pressure ?? 0) >= 0.16 ||
      mind?.hutTrip || mind?.woodTrip || mind?.camp || (mind?.project && mind.project.phase !== 'verify')) return
  const last = view.lastAction
  let best: Experiment | undefined
  function consider(option: Readonly<MaterialOpportunity>, gesture: 'rub' | 'join', otherId: string, otherMaterial: MaterialKind) {
    if (option.material === 'meat' || otherMaterial === 'meat' || option.material === 'hide' || otherMaterial === 'hide' ||
        option.targetId === mind?.project?.roofId || otherId === mind?.project?.roofId) return
    // Joining A to B and B to A tests the same binding. Friction has a distinct working surface.
    const pattern = { gesture, material: option.material, otherMaterial }
    const matches = view.materialKnowledge?.filter(practice => samePractice(practice, pattern) ||
      (gesture === 'join' && practice.gesture === 'join' &&
       practice.material === otherMaterial && practice.otherMaterial === option.material))
    if (matches?.some(practice => practice.source === 'experience')) return
    const pickup = option.gesture === 'take'
    const novelty = (1 - (matches?.reduce((max, practice) => Math.max(max, practice.confidence), 0) ?? 0)) / (pickup ? 2 : 1)
    if (novelty <= (best?.novelty ?? 0)) return
    const experiment = gesture === 'join' ? 'un assemblage' : 'un frottement'
    const materials = materialNames[option.material] + ' et ' + materialNames[otherMaterial]
    const plan = pickup ? 'Je ramasse cette pièce pour tester ' : 'Je vais tester '
    best = { decision: { type: 'manipulate', action: option }, novelty,
      thought: plan + experiment + ' entre ces matières (' + materials + ').' }
  }
  for (const option of view.materialOptions) {
    if (last?.kind === 'manipulate' && view.time - last.at <= 2 * DECISION_SECONDS &&
        last.action.targetId === option.targetId && (!last.effect?.success || last.action.gesture === 'drop')) continue
    if (option.gesture === 'take' && option.afterPickup) {
      for (const pair of option.afterPickup) consider(option, pair.gesture, pair.otherId, pair.otherMaterial)
    } else if ((option.gesture === 'rub' || option.gesture === 'join') && option.revealedChange &&
        option.loosePair && option.otherMaterial) {
      consider(option, option.gesture, option.otherId, option.otherMaterial)
    }
  }
  if (!best || arrivalRisk(view, view) > 0 || travelTimeToProvision(view, 'food') === undefined ||
      travelTimeToProvision(view, 'water') === undefined) return
  return best
}
