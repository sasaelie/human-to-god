import type { DNA, KnowledgeKind, SimulationSpeed, World, WorldStats } from '../types/simulation'
import { DECISION_SECONDS, TICK_SECONDS } from './constants'
import type { AgentBrain } from './brain/AgentBrain'
import { LocalLearningBrain } from './brain/LocalLearningBrain'
import { decayMemories, transmitCulture } from './brain/cognitiveMemory'
import { applyDecision, learnFromBites, learnFromRest, perceive } from './systems/interactionSystem'
import { SeededRandom } from './random'
import { updatePhysiology } from './systems/physiologySystem'
import { updateResources } from './systems/resourceSystem'
import { updateWildlife } from './systems/wildlifeSystem'

const traits = ['speed', 'curiosity', 'caution', 'strength', 'sociability'] as const satisfies readonly (keyof DNA)[]
const knowledgeKinds = ['berry_safe', 'berry_toxic', 'prey', 'predator', 'human'] as const satisfies readonly KnowledgeKind[]

export class SimulationEngine {
  private remainder = 0
  private multiplier: SimulationSpeed = 1
  private readonly random: SeededRandom

  constructor(readonly world: World, private readonly brain: AgentBrain = new LocalLearningBrain()) {
    this.random = new SeededRandom(world.randomState)
  }

  get speed(): SimulationSpeed {
    return this.multiplier
  }

  setSpeed(speed: SimulationSpeed): void {
    this.multiplier = speed
  }

  /** Advance by real seconds. The caller owns the clock and background-tab policy. */
  advance(realSeconds: number): number {
    if (!Number.isFinite(realSeconds) || realSeconds <= 0 || this.multiplier === 0) return 0
    const available = this.remainder + realSeconds * this.multiplier
    // A small tolerance keeps fractional frames (e.g. 1/60 s) on the same tick schedule.
    const ticks = Math.floor(available / TICK_SECONDS + 1e-9)
    if (!Number.isSafeInteger(ticks)) throw new RangeError('Durée de simulation trop grande.')
    this.remainder = Math.max(0, available - ticks * TICK_SECONDS)
    for (let i = 0; i < ticks; i++) {
      updateResources(this.world, TICK_SECONDS)
      const bites = updateWildlife(this.world, TICK_SECONDS, this.random.next)
      learnFromBites(this.world, bites, this.brain)
      for (const human of this.world.humans) {
        if (human.health <= 0) continue
        decayMemories(human, TICK_SECONDS)
        if (this.world.elapsedSeconds + 1e-9 < (human.nextDecisionAt ?? 0)) continue
        learnFromRest(this.world, human, this.brain)
        const view = perceive(this.world, human)
        const decision = this.brain.decide(view, this.random.next)
        human.nextDecisionAt = this.world.elapsedSeconds + DECISION_SECONDS
        applyDecision(this.world, human, decision, this.brain, this.random.next, bites)
      }
      transmitCulture(this.world, this.random.next)
      updatePhysiology(this.world, TICK_SECONDS, this.random.next)
      this.world.elapsedSeconds += TICK_SECONDS
    }
    this.world.randomState = this.random.state
    return ticks
  }

  /** Summarize the living population on request; this keeps aggregation out of the tick. */
  getStats(): WorldStats {
    const { humans, animals, resources, maxGeneration } = this.world
    const totals: DNA = { speed: 0, curiosity: 0, caution: 0, strength: 0, sociability: 0 }
    const knowledgeHolders = { berry_safe: 0, berry_toxic: 0, prey: 0, predator: 0, human: 0 }
    let population = 0
    for (const human of humans) {
      if (human.health <= 0) continue
      population++
      for (const trait of traits) totals[trait] += human.dna[trait]
      for (const kind of knowledgeKinds) {
        if (human.knowledge[kind].confidence > 0) knowledgeHolders[kind]++
      }
    }
    if (population > 0) {
      for (const trait of traits) totals[trait] /= population
    }
    const prey = animals.filter(animal => animal.kind === 'prey').length
    return {
      population,
      prey,
      predators: animals.length - prey,
      ripePlants: resources.filter(plant => plant.regrowthRemaining <= 0).length,
      maxGeneration,
      meanDNA: population ? totals : null,
      knowledgeHolders,
    }
  }
}
