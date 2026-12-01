import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentPerception } from '../src/engine/brain/AgentBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { SIMULATED_SECONDS_PER_YEAR } from '../src/engine/time'

// Observe the standard brain at its normal entry point. Supply no actions, lessons or experiences.
class ThermalObserver extends NeuralLearningBrain {
  recalledPersonalExperience = false

  override decide(view: AgentPerception, random: () => number) {
    const choice = super.decide(view, random)
    if (choice.type === 'move' && choice.reason === 'thermalRecall') {
      const cold = (view.thermalLoad ?? 0) < 0
      const episodes = [...view.neuralMemory?.recent ?? [], ...view.neuralMemory?.retained ?? []]
      this.recalledPersonalExperience ||= view.spatialMemory.some(place =>
        place.kind === (cold ? 'coldRelief' : 'heatRelief') &&
        (place.x - view.x) * choice.direction.x + (place.y - view.y) * choice.direction.y > 0 &&
        episodes.some(sample => sample.position && sample.reward > 0 && sample.context.time < view.time &&
          sample.kind === (cold ? 'coldExposure' : 'heatExposure') &&
          Math.hypot(sample.position.x - place.x, sample.position.y - place.y) < 1.5))
    }
    return choice
  }
}

test('des habitants sans leçon choisissent de revenir vers un lieu de soulagement vécu dans plusieurs mondes', () => {
  let worldsWithRecall = 0
  for (const seed of [17, 38, 124, 377, 42091, 91]) {
    const world = generateWorld(seed, 'portrait')
    assert.ok(world.humans.every(human => !human.neuralMemory && human.spatialMemory.length === 0))
    const observer = new ThermalObserver()
    const simulation = new SimulationEngine(world, observer)
    // Independent islands can take several winters to repeat an experience, or lose their inhabitants.
    while (world.elapsedSeconds < 6 * SIMULATED_SECONDS_PER_YEAR && world.humans.length && !observer.recalledPersonalExperience) {
      simulation.advance(1)
    }
    if (observer.recalledPersonalExperience) worldsWithRecall++
  }
  assert.ok(worldsWithRecall >= 2, `retour vers un lieu éprouvé dans ${worldsWithRecall} monde(s) sur six`)
})
