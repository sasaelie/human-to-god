import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentPerception } from '../src/engine/brain/AgentBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { worldCaves } from '../src/engine/caves'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from '../src/engine/worldUnits'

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
    // Place cold founders at an actual cave entrance so both open and sheltered ground are within reach.
    const cave = worldCaves(world).find(site => site.id === 'main')
    assert.ok(cave)
    for (const [i, human] of world.humans.entries()) {
      human.x = cave.x + i
      human.y = cave.y
      human.thermalLoad = -60
    }
    world.elapsedSeconds = SECONDS_PER_YEAR * 0.875
    const start = world.elapsedSeconds
    const observer = new ThermalObserver()
    const simulation = new SimulationEngine(world, observer)
    // Start near midwinter and observe the next three days of real decisions.
    while (world.elapsedSeconds < start + 3 * SECONDS_PER_DAY && world.humans.length && !observer.recalledPersonalExperience) {
      simulation.advance(1)
    }
    if (observer.recalledPersonalExperience) worldsWithRecall++
  }
  assert.ok(worldsWithRecall >= 2, `retour vers un lieu éprouvé dans ${worldsWithRecall} monde(s) sur six`)
})
