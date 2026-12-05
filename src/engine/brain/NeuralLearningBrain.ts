import type { ReportIntention } from '../illumination/mind'
import type { NeuralKind } from '../../types/neural'
import type { CraftedImplementKind, MaterialAction } from '../../types/materials'
import type { Knowledge } from '../../types/simulation'
import type { AgentDecision, AgentPerception } from './AgentBrain'
import { LocalLearningBrain } from './LocalLearningBrain'
import { prepareNeuralPrediction, trainNeuralMemory } from './neuralMemory'
import { isWaterKind, unknownWaterKnowledge } from './waterKnowledge'

const unknown: Readonly<Knowledge> = { value: 0, confidence: 0 }

/** Evaluates familiar opportunities in the current surroundings before the local policy chooses an intent. */
export class NeuralLearningBrain extends LocalLearningBrain {
  observeOutcome = trainNeuralMemory

  override decide(view: AgentPerception, random: () => number, report?: ReportIntention): AgentDecision {
    const memory = view.neuralMemory
    if (!memory) return super.decide(view, random, report)
    const context = view.neuralContext ?? {
      time: view.time, hunger: view.hunger, energy: view.energy, thirst: view.thirst ?? 0,
    }
    const predict = prepareNeuralPrediction(memory, context)

    // Keep contextual estimates local to this decision. Explicit lessons and reported confidence stay intact.
    const interpret = (kind: NeuralKind, known: Readonly<Knowledge> = unknown): Readonly<Knowledge> => {
      const prediction = predict(kind)
      const weight = Math.min(0.65, Math.abs(prediction))
      if (!weight) return known
      const confidence = known.confidence + (1 - known.confidence) * weight
      const evidence = known.value * known.confidence * (1 - weight) + prediction * weight
      return { ...known, value: evidence / confidence, confidence }
    }

    const knowledge = { ...view.knowledge }
    const waterKnowledge = { ...(view.waterKnowledge ?? unknownWaterKnowledge) }
    const visible = new Set(view.nearby.map(entity => entity.kind))
    if (view.basket?.berry) visible.add(view.basket.berry)
    for (const kind of visible) {
      // These forecasts already express a certain physical consequence of ingestion.
      if (view.illuminated && (kind === 'berry_safe' || kind === 'fresh_water')) continue
      if (isWaterKind(kind)) waterKnowledge[kind] = interpret(kind, waterKnowledge[kind])
      else knowledge[kind] = interpret(kind, knowledge[kind])
    }
    const gestureEstimates: Partial<Record<MaterialAction['gesture'], number>> = {}
    for (const action of view.materialOptions ?? []) {
      if (gestureEstimates[action.gesture] === undefined) gestureEstimates[action.gesture] = predict(action.gesture)
    }
    const workshop = view.workshop && { ...view.workshop }
    if (workshop) {
      const estimates: Partial<Record<CraftedImplementKind, number>> = {}
      for (const site of workshop.options) {
        if (site.action === 'shape' && estimates[site.kind] === undefined) estimates[site.kind] = predict(site.kind)
      }
      workshop.shapingEstimates = estimates
    }
    return super.decide({
      ...view, knowledge, waterKnowledge, gestureEstimates, workshop,
      meals: view.meals && !view.illuminated ? { ...view.meals,
        raw: interpret('rawMeat', view.meals.raw), cooked: interpret('cookedMeat', view.meals.cooked) } : view.meals,
      thermalPrediction: Math.abs(view.thermalLoad ?? 0) >= 18 ? predict((view.thermalLoad ?? 0) < 0 ? 'coldExposure' : 'heatExposure') : 0,
      restKnowledge: interpret('rest', view.restKnowledge),
      craftKnowledge: view.fibresHere && !view.basket ? interpret('basket', view.craftKnowledge) : view.craftKnowledge,
      guardKnowledge: view.barkHere && !view.barkGuard ? interpret('barkGuard', view.guardKnowledge) : view.guardKnowledge,
      hideKnowledge: view.hideSourceHere ? interpret('hide', view.hideKnowledge) : view.hideKnowledge,
    }, random, report)
  }
}
