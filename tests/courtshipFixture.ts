import type { Human, World } from '../src/types/simulation'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { applyDecision } from '../src/engine/systems/interactionSystem'

/** In tests about inheritance, both adults independently choose the ordinary meeting action. */
export function requestMeeting(world: World, first: Human, second: Human): void {
  const brain = new LocalLearningBrain()
  applyDecision(world, first, { type: 'court', targetId: second.id }, brain, () => 0.5)
  applyDecision(world, second, { type: 'court', targetId: first.id }, brain, () => 0.5)
}
