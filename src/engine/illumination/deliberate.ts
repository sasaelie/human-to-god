import type { AgentDecision, AgentPerception } from '../brain/AgentBrain'
import { THERMAL_STRAIN_DAMAGE } from '../exposure'
import { CALL_RANGE } from '../brain/collectiveChoice'
import { describeThought } from '../brain/describeThought'
import { chooseProtection } from './protection'
import { chooseEndeavour } from './endeavours'
import { chooseCampCooking } from './campCooking'
import { chooseCanoe, chooseResourcePassage } from './canoes'
import { choosePredatorHunt } from './implements'
import { chooseSurvival } from './survival'
import { dangerousPredators, escapeRoute, explorationRoute, routeTo } from './routes'
import type { Intention, ReportIntention } from './mind'

/** Select one executable action. The engine alone settles that action against the world. */
export function deliberate(view: AgentPerception, report?: ReportIntention,
  weatherProtection?: (perception: AgentPerception) => AgentDecision | undefined): AgentDecision | undefined {
  if (!view.illuminated || !view.navigation) return
  function select(action: AgentDecision, intention: Intention): AgentDecision {
    report?.(intention)
    return action
  }
  if (view.canoe?.aboard) {
    const navigation = chooseCanoe(view)
    if (navigation) return select(navigation.decision, { thought: navigation.thought, pursuit: 'canoe' })
    return select({ type: 'idle' }, { thought: 'Je reste à bord et j’observe les passages sur l’eau.', pursuit: 'canoe' })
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
  // Helping a threatened neighbour can interrupt a hunt; otherwise the equipped hunter assesses the wolf.
  const hunt = protection?.peerId ? undefined : choosePredatorHunt(view)
  if (hunt) return select(hunt.decision, { interrupted: true, thought: hunt.thought })
  if (protection) return select(protection.decision, { interrupted: true, thought: protection.reason })
  const project = chooseEndeavour(view)
  const memories = view.illuminationMind?.landmarks
  const provisions = memories?.length ? { ...view, spatialMemory: [...view.spatialMemory,
    ...memories.map(s => ({ x: s.x, y: s.y, kind: s.kind, timestamp: s.at, strength: 0.75 }))] } : view
  const survival = chooseSurvival(provisions, view.illuminationMind?.survival, project?.excursionSeconds)
  // A marginally warmer step must not reverse a time-critical route to water or food on every decision.
  const strain = Math.abs(view.thermalLoad ?? 0)
  if ((!survival || (!survival.urgent && survival.decision.type === 'move')) && strain >= THERMAL_STRAIN_DAMAGE && view.anticipatedRelief) {
    const thought = (view.thermalLoad ?? 0) < 0 ? 'Le froid me fait du mal. Je gagne un endroit moins exposé.' :
      'La chaleur me fait du mal. Je gagne un endroit moins exposé.'
    return select({ type: 'move', reason: 'anticipateExposure', direction: view.anticipatedRelief.direction },
      { thought, interrupted: true, survival: survival?.intent })
  }
  const cooking = chooseCampCooking(view, survival)
  if (cooking) return select(cooking.decision, { thought: cooking.thought, camp: cooking.camp })
  if (survival?.intent.searching) {
    const crossing = chooseResourcePassage(view, survival.intent.need)
    if (crossing) return select(crossing.decision, { thought: crossing.thought, survival: survival.intent, pursuit: 'canoe' })
  }
  if (survival) return select(survival.decision, { thought: survival.reason, survival: survival.intent })
  const cover = weatherProtection?.(view)
  if (cover) return select(cover, { interrupted: true, thought: describeThought(view, cover) })
  if (view.health < 55 && view.hunger < 35 && (view.thirst ?? 0) < 35 && strain < 20 && !air && !view.onBurningGround) {
    return select({ type: 'sleep' }, { thought: 'Je suis blessé, nourri et à l’abri du danger immédiat. Je me repose pour récupérer.' })
  }
  if ((view.energy < 25 || (view.isSleeping && view.energy < 55)) && Math.abs(view.thermalLoad ?? 0) < 45 && !view.onBurningGround) {
    return select({ type: 'sleep' }, { thought: 'Je peux me reposer ici pour reprendre des forces avant de repartir.' })
  }
  if (project) return select(project.decision, project)
}
