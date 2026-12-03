import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { CALL_RANGE } from '../brain/collectiveChoice'
import { describeThought } from '../brain/describeThought'
import { chooseProtection } from './protection'
import { chooseProject } from './projects'
import { chooseSurvival } from './survival'
import { dangerousPredators, escapeRoute, explorationRoute, routeTo } from './routes'
import type { Intention, ReportIntention } from './mind'

/** Select one executable action. The engine alone settles that action against the world. */
export function deliberate(view: AgentPerception, report?: ReportIntention): AgentDecision | undefined {
  if (!view.illuminated || !view.navigation) return
  function select(action: AgentDecision, intention: Intention): AgentDecision {
    report?.(intention)
    return action
  }
  const air = view.senses?.air
  if (view.onBurningGround && view.anticipatedRelief) {
    const decision: AgentDecision = { type: 'move', reason: 'anticipateExposure', direction: view.anticipatedRelief.direction }
    return select(decision, { interrupted: true, thought: 'Le sol brûle sous mes pieds. Je quitte les flammes.' })
  }
  if (view.onBurningGround) {
    const exit = explorationRoute(view)
    if (exit && exit.distance > 0) return select({ type: 'move', reason: 'anticipateExposure',
      direction: exit.direction, waypoint: exit.waypoint }, { interrupted: true, thought: 'Le sol brûle. Je tente le passage que je distingue.' })
    return select({ type: 'idle' }, { interrupted: true, thought: 'Je suis dans les flammes et je cherche une issue praticable.' })
  }
  if (air && air.pressure >= 0.55) {
    const decision: AgentDecision = { type: 'move', reason: 'seekClearAir', direction: air.direction }
    return select(decision, { interrupted: true, thought: describeThought(view, decision) })
  }
  const threats = dangerousPredators(view)
  const protection = chooseProtection(view, threats.length ? escapeRoute(view, threats) : undefined, peer => routeTo(view, peer, CALL_RANGE - 1))
  if (protection) return select(protection.decision, { interrupted: true, thought: protection.reason })
  const project = chooseProject(view)
  const memories = view.illuminationMind?.landmarks
  const provisions = memories?.length ? { ...view, spatialMemory: [...view.spatialMemory,
    ...memories.map(s => ({ x: s.x, y: s.y, kind: s.kind, timestamp: s.at, strength: 0.75 }))] } : view
  const survival = chooseSurvival(provisions, view.illuminationMind?.survival, project?.excursionSeconds)
  if (survival) return select(survival.decision, { thought: survival.reason, survival: survival.intent })
  if ((view.energy < 25 || (view.isSleeping && view.energy < 55)) && Math.abs(view.thermalLoad ?? 0) < 45 && !view.onBurningGround) {
    return select({ type: 'sleep' }, { thought: 'Je peux me reposer ici pour reprendre des forces avant de repartir.' })
  }
  if (project) return select(project.decision, { thought: project.thought, project: project.project })
}
