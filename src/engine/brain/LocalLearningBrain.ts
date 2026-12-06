import { ordinaryHutOption } from '../illumination/huts'
import type { ReportIntention } from '../illumination/mind'
import { deliberate } from '../illumination/deliberate'
import { explorationRoute, routeTo } from '../illumination/routes'
import { threatPressure } from '../illumination/protection'
import { DECISION_SECONDS, PHYSIOLOGY, WILDLIFE } from '../constants'
import { headsIntoBlock, recentBlockedDirection } from '../actionOutcome'
import { THERMAL_STRAIN_DAMAGE } from '../exposure'
import { SIGHT_RADIUS } from '../systems/perceptionIndex'
import { sensoryOptions } from './sensoryLearning'
import { mealOptions } from '../cooking'
import { GUIDE_SITE_RADIUS } from '../../types/apparitionMemory'
import { shelterChoice } from './shelterLearning'
import { dangerPressure, minimumDangerPressure } from './perceivedDanger'
import { collectiveChoice } from './collectiveChoice'
import type { Knowledge, Position } from '../../types/simulation'
import type { AgentBrain, AgentDecision, AgentPerception, Experience, PerceivedEntity, VisibleHide } from './AgentBrain'
import { isWaterKind } from './waterKnowledge'
import { relevance, survivalReward, updateRelief } from './survivalReward'
import { distinctTrials, samePractice } from './materialLearning'

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const unknown: Readonly<Knowledge> = { value: 0, confidence: 0 }
const distance = (a: Readonly<Position>, b: Readonly<Position>) => Math.hypot(a.x - b.x, a.y - b.y)
const injuredByCold = (view: AgentPerception) => (view.thermalLoad ?? 0) <= -THERMAL_STRAIN_DAMAGE
type MoveReason = Extract<AgentDecision, { type: 'move' }>['reason']

function hashId(id: string, seed: number): number {
  let bits = seed | 0
  for (let i = 0; i < id.length; i++) bits = Math.imul(bits ^ id.charCodeAt(i), 16777619)
  return bits
}

function preference(id: string, seed: number): number {
  let bits = hashId(id, seed)
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
  return ((bits ^ (bits >>> 13)) >>> 0) / 4294967296
}

function wanderHeading(view: AgentPerception): Position {
  const angle = 2 * Math.PI * preference(view.id, Math.floor(view.time / 10))
  return {
    x: Math.cos(angle) + 0.6 * (view.heading?.x ?? 0),
    y: Math.sin(angle) + 0.6 * (view.heading?.y ?? 0),
  }
}

function steer(view: AgentPerception, desired: Position, reason: MoveReason, targetId?: string): AgentDecision {
  let best: Readonly<Position> | undefined
  let alignment = -Infinity
  // Coinciding positions still give a bitten individual a way out.
  const heading = desired.x === 0 && desired.y === 0 ? wanderHeading(view) : desired
  const blocked = recentBlockedDirection(view)
  for (const direction of view.walkableDirections) {
    const length = Math.hypot(direction.x, direction.y)
    if (!length || headsIntoBlock(blocked, direction.x, direction.y)) continue
    const dot = (direction.x * heading.x + direction.y * heading.y) / length
    if (dot > alignment) {
      alignment = dot
      best = direction
    }
  }
  if (!best || (reason === 'avoid' && alignment < 0) || (reason === 'seekHide' && alignment <= 0)) return { type: 'idle' }
  return { type: 'move', direction: { x: best.x, y: best.y }, reason, targetId }
}

function flee(view: AgentPerception, considerRememberedSites: boolean): AgentDecision | undefined {
  let threat: Readonly<Position> | undefined
  let threatId: string | undefined
  let highest = minimumDangerPressure
  const assess = (position: Readonly<Position>, evidence: number, id?: string, range?: number) => {
    const pressure = dangerPressure(evidence, view.dna.caution, view.health, range ?? distance(view, position))
    if (pressure > highest) {
      highest = pressure
      threat = position
      threatId = id
    }
  }
  for (const entity of view.nearby) {
    // A harmful ingestion changes willingness to eat or drink. Flight responds to an external threat.
    if (entity.kind !== 'predator' && entity.kind !== 'human') continue
    if (entity.directPathBlocked) continue
    const knowledge = view.knowledge[entity.kind]
    assess(entity, -knowledge.value * knowledge.confidence, entity.id, entity.distance)
  }
  // A directly perceived threat gives a more precise escape direction than a remembered place.
  if (!threat && considerRememberedSites) {
    for (const place of view.spatialMemory) {
      if (place.kind === 'danger') assess(place, place.strength * 0.75)
    }
  }
  if (threat) return steer(view, { x: view.x - threat.x, y: view.y - threat.y }, 'avoid', threatId)
}

function chooseDefense(view: AgentPerception, random: () => number): AgentDecision | undefined {
  const tool = view.implement
  if (!tool?.heldId || view.energy < 2) return
  const threat = view.nearby.find(candidate => candidate.kind === 'predator' && candidate.inReach)
  if (!threat) return
  const danger = Math.max(0, -view.knowledge.predator.value * view.knowledge.predator.confidence)
  if (!danger) return
  const willingness = danger * (0.12 * view.dna.curiosity + tool.familiarity) * (0.6 + 0.4 * view.health / 100)
  if (random() < willingness) return { type: 'defend', targetId: threat.id, objectId: tool.heldId }
}

/** Follow known relief for a critical need, or seek a new trial when there is no tested supply. */
function immediateRelief(view: AgentPerception): AgentDecision | undefined {
  const critical = PHYSIOLOGY.criticalNeed
  const hunger = view.hunger >= critical ? view.hunger / 100 : 0
  const thirst = (view.thirst ?? 0) >= critical ? (view.thirst ?? 0) / 100 : 0
  if (!(hunger || thirst) || view.onBurningGround || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  let best = 0, choice: AgentDecision | undefined
  let bestTrial = 0, trial: AgentDecision | undefined
  const consider = (known: Readonly<Knowledge> | undefined, decision: AgentDecision, proximity = 1, need = 0) => {
    const experience = known ?? unknown
    // Both berry colours are treated alike before tasting. Known harm can rule out a trial.
    const legacy = experience.value > 0 && experience.hungerRelief === undefined && experience.thirstRelief === undefined
    const relief = legacy ? 0.25 * need * experience.value : hunger * (experience.hungerRelief ?? 0) + thirst * (experience.thirstRelief ?? 0)
    const benefit = experience.confidence * relief * proximity
    if (experience.value > 0 && benefit > best) { best = benefit; choice = decision }
    const curiosity = need * (1 - experience.confidence) * proximity
    if (experience.value >= 0 && experience.confidence < 0.5 && curiosity > bestTrial) { bestTrial = curiosity; trial = decision }
  }
  const approach = (target: Readonly<Position>, targetId: string) => {
    const toward = { x: target.x - view.x, y: target.y - view.y }
    const step = steer(view, toward, 'approach', targetId)
    if (step.type === 'move' && step.direction.x * toward.x + step.direction.y * toward.y > 0) return step
  }
  for (const entity of view.nearby) {
    if (entity.directPathBlocked || entity.kind === 'predator' || entity.kind === 'human' ||
        (entity.kind === 'prey' && (!entity.inReach || view.energy < WILDLIFE.huntAttemptEnergy))) continue
    const water = isWaterKind(entity.kind)
    const known = water ? view.waterKnowledge?.[entity.kind] : view.knowledge[entity.kind]
    const badExperienceHere = view.spatialMemory.some(memory => memory.kind === 'ingestionRisk' && memory.consumedKind === entity.kind &&
      memory.strength >= 0.15 && distance(entity, memory) < 1)
    const trialNeed = badExperienceHere ? 0 : water ? thirst : entity.kind === 'prey' ? 0.5 * hunger : hunger
    if (entity.inReach) {
      consider(known, { type: 'interact', targetId: entity.id }, 1, trialNeed)
    } else {
      const step = approach(entity, entity.id)
      if (step) consider(known, step, 0.6 / (1 + 0.1 * (entity.distance ?? distance(view, entity))), trialNeed)
    }
  }
  if (view.basket?.berry) consider(view.knowledge[view.basket.berry], { type: 'eatStored' }, 1, hunger)
  for (const portion of view.meals?.portions ?? []) {
    consider(view.meals?.[portion.stage], { type: 'eatMeat', targetId: portion.id }, 1, hunger)
  }
  if (view.meals?.bodyId) {
    consider(view.meals.raw, { type: 'cutMeat', targetId: view.meals.bodyId }, 0.5, hunger)
  }
  for (const portion of view.meals?.visiblePortions ?? []) {
    const step: AgentDecision = { type: 'move', reason: 'seekMeal', targetId: portion.id,
      direction: { x: portion.x - view.x, y: portion.y - view.y } }
    consider(view.meals?.[portion.stage], step, 0.6 / (1 + 0.1 * distance(view, portion)), hunger)
  }
  return choice ?? trial
}

function provisionSearch(view: AgentPerception): AgentDecision | undefined {
  const hunger = view.hunger >= PHYSIOLOGY.criticalNeed ? view.hunger / 100 : 0
  const thirst = (view.thirst ?? 0) >= PHYSIOLOGY.criticalNeed ? (view.thirst ?? 0) / 100 : 0
  if ((!hunger && !thirst) || view.energy < PHYSIOLOGY.fatigueThreshold || view.onBurningGround ||
      Math.abs(view.thermalLoad ?? 0) >= THERMAL_STRAIN_DAMAGE || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  let score = 0, choice: AgentDecision | undefined
  for (const place of view.spatialMemory) {
    const need = place.kind === 'food' ? hunger : place.kind === 'water' ? thirst : 0
    if (!need) continue
    const range = distance(view, place)
    // Nothing usable is visible here. A distant successful encounter can still guide the search.
    if (range <= SIGHT_RADIUS) continue
    const evidence = need * place.strength / (1 + 0.045 * range)
    if (evidence <= score) continue
    const dx = place.x - view.x, dy = place.y - view.y
    const move = steer(view, { x: dx, y: dy }, 'recall')
    if (move.type === 'move' && move.direction.x * dx + move.direction.y * dy > 0) {
      score = evidence
      choice = move
    }
  }
  if (choice) return choice
  if (hunger && (view.senses?.trailValue ?? 0) >= 0) {
    const trail = sensoryOptions(view, hunger, (direction, reason) => steer(view, direction, reason))
      .find(option => option.decision.type === 'move' && option.decision.reason === 'followPrint')
    if (trail) return trail.decision
  }
  return explore(view)
}

function investigate(view: AgentPerception, target: PerceivedEntity): AgentDecision {
  if (target.inReach) return { type: 'interact', targetId: target.id }
  return steer(view, { x: target.x - view.x, y: target.y - view.y }, 'approach', target.id)
}

function explore(view: AgentPerception, report?: ReportIntention): AgentDecision {
  if (!view.illuminated || !view.navigation) return steer(view, wanderHeading(view), 'explore')
  const route = explorationRoute(view, view.illuminationMind?.survey)
  if (!route) {
    report?.({ thought: 'Je connais déjà les passages accessibles depuis ici. Je m’arrête et j’observe.' })
    return { type: 'idle' }
  }
  report?.({ thought: 'Je rejoins un passage où je pourrai observer du terrain nouveau.', pursuit: 'survey', survey: route.destination })
  return { type: 'move', reason: 'explore', direction: route.direction, waypoint: route.waypoint }
}

interface ToolOption {
  decision: AgentDecision
  score: number
  trialWeight: number
}

function warmthInterest(view: AgentPerception): number {
  const cold = Math.max(0, Math.min(1.5, -(view.thermalLoad ?? 0) / 55))
  const learned = view.hideWarmth
  const evidence = view.illuminated ? 1 : Math.sqrt(Math.max(0, learned?.value ?? 0) * (learned?.confidence ?? 0))
  return cold * evidence
}

function chooseHide(view: AgentPerception, energy: number, warmth: number): ToolOption[] {
  const first: VisibleHide | undefined = view.visibleHide ?? (view.hideSourceHere ?
    { x: view.x, y: view.y, id: view.hideSourceHere, kind: 'remains', inReach: true } : undefined)
  if (!first || first.carryBlocked || view.wornHideId) return []
  let hide = first
  let route: ReturnType<typeof routeTo>
  if (!first.inReach && view.illuminated && view.navigation) {
    let bestTime = Infinity
    for (const candidate of view.visibleHides ?? [first]) {
      if (candidate.carryBlocked) continue
      // A hide lies on the ground. Unlike drinking from the bank, taking it requires continuous access to its cell.
      const path = routeTo(view, candidate)
      if (!path?.complete || path.distance < 1e-8) continue
      const time = path.seconds + (path.dangerSeconds ?? 0)
      if (time < bestTime) { bestTime = time; hide = candidate; route = path }
    }
    if (!route) return []
  } else if (hide.directPathBlocked) return []
  const practice = view.hideKnowledge ?? unknown
  const witnessed = view.materialKnowledge?.find(item =>
    item.gesture === 'wear' && item.material === 'hide' && item.source === 'observation')
  let action: AgentDecision
  if (!hide.inReach) {
    action = route ? { type: 'move', direction: route.direction, waypoint: route.waypoint, reason: 'seekHide', targetId: hide.id } :
      steer(view, { x: hide.x - view.x, y: hide.y - view.y }, 'seekHide', hide.id)
    if (action.type !== 'move') return []
  } else if (hide.kind === 'remains') {
    if (view.energy < 4) return []
    action = { type: 'takeHide', targetId: hide.id }
  } else {
    if (view.energy < 0.35) return []
    action = { type: 'manipulate', action: { gesture: hide.kind === 'held' ? 'wear' : 'take', targetId: hide.id } }
  }
  const proximity = hide.inReach ? 1 : 1 / (1 + (route?.distance ?? distance(view, hide)) * 0.1)
  const toolValue = hide.inReach ? Math.max(0, practice.value) * practice.confidence * energy : 0
  // Seeing someone use the material can prompt imitation. Only personal relief or revelation predicts warmth.
  const curiosity = energy * (1 - 0.75 * practice.confidence) * proximity
  const options: ToolOption[] = [{ decision: action, score: toolValue, trialWeight: curiosity }]
  if (witnessed && witnessed.confidence > 0) {
    options.push({ decision: { ...action, purpose: 'imitation' }, score: 0, trialWeight: curiosity * witnessed.confidence })
  }
  if (warmth > 0) {
    options.push({ decision: { ...action, purpose: 'warmth' }, score: warmth * proximity, trialWeight: 0 })
  } else if (!view.illuminated && injuredByCold(view)) {
    // Severe discomfort makes a close tactile experiment worth trying. An unfamiliar skin
    // farther away remains less attractive until there is evidence of a benefit.
    const distanceToTry = hide.inReach ? 0 : distance(view, hide)
    const need = Math.min(1.5, -(view.thermalLoad ?? 0) / THERMAL_STRAIN_DAMAGE)
    const score = need * (0.62 + 0.36 * view.dna.curiosity) / (1 + 0.5 * distanceToTry ** 2)
    options.push({ decision: { ...action, purpose: 'warmthTrial' }, score, trialWeight: 0 })
  }
  return options
}

function makeshiftShelterOption(view: AgentPerception): ToolOption | undefined {
  const shelter = shelterChoice(view)
  if (shelter) return { decision: { type: 'manipulate', action: shelter.action, purpose: 'shelter' },
    score: shelter.score, trialWeight: 0 }
}

/** Before leaving to work, compare a real coat and a rain cover that can be assembled here. */
function weatherProtection(view: AgentPerception): AgentDecision | undefined {
  // A roof already spread on this spot remains useful in the rain. Lifting it to replace it gains no cover.
  const shelter = view.shelter && view.shelter.expectedRelief > (view.neuralContext?.canopyCover ?? 0)
    ? makeshiftShelterOption(view) : undefined
  if (!view.visibleHide || view.wornHideId || (view.thermalLoad ?? 0) > -18) return shelter?.decision
  const coat = chooseHide(view, clamp01(view.energy / 100), warmthInterest(view))
    .find(option => 'purpose' in option.decision && option.decision.purpose === 'warmth')
  return coat && coat.score >= (shelter?.score ?? 0) ? coat.decision : shelter?.decision
}

function urgentWarmth(view: AgentPerception): AgentDecision | undefined {
  if (!injuredByCold(view) || view.onBurningGround || (view.senses?.air?.pressure ?? 0) >= 0.16) return
  let best = chooseHide(view, clamp01(view.energy / 100), warmthInterest(view))
    .find(option => 'purpose' in option.decision && (option.decision.purpose === 'warmth' || option.decision.purpose === 'warmthTrial'))
  for (const option of thermalOptions(view, true)) {
    if (option.score > (best?.score ?? 0)) best = option
  }
  if (best && best.score >= 0.2) return best.decision
}

/** A remembered place competes with food, water and rest only when the corresponding bodily need returns. */
function thermalOptions(view: AgentPerception, destinationsOnly = false): ToolOption[] {
  const load = view.thermalLoad ?? 0
  if (Math.abs(load) < 18) return []
  const pressure = Math.min(1.5, Math.abs(load) / 55)
  const relief = load < 0 ? 'coldRelief' : 'heatRelief'
  const strain = load < 0 ? 'coldStress' : 'heatStress'
  const recentSetback = view.spatialMemory.some(place =>
    place.kind === strain && view.time - place.timestamp <= 4 && distance(view, place) < 0.8)
  const options: ToolOption[] = []
  for (const place of view.spatialMemory) {
    if (place.kind !== relief && place.kind !== strain) continue
    const range = distance(view, place)
    const currentAir = view.neuralContext?.temperature
    const similarity = place.observedAir === undefined || currentAir === undefined ? 1
      : 1 / (1 + ((currentAir - place.observedAir) / 10) ** 2)
    const evidence = pressure * place.strength * similarity
    const heading = { x: place.x - view.x, y: place.y - view.y }
    if (place.kind === relief) {
      const step = steer(view, heading, 'thermalRecall')
      if (range < 1.25 ? !recentSetback :
          step.type === 'move' && step.direction.x * heading.x + step.direction.y * heading.y > 0) {
        options.push({ decision: range < 1.25 ? { type: 'idle', reason: 'thermalRelief' } : step,
          score: 1.7 * evidence / (1 + range * 0.09), trialWeight: 0 })
      }
    } else if (!destinationsOnly && range < 4) {
      options.push({ decision: steer(view, { x: -heading.x, y: -heading.y }, 'thermalAvoid'),
        score: evidence * (1 - range / 4) * (0.7 + 0.4 * view.dna.caution), trialWeight: 0 })
    }
  }
  // Familiar sensory conditions can also suggest waiting somewhere new. Predictions are learned per person.
  if (!destinationsOnly && !recentSetback && (view.thermalPrediction ?? 0) > 0.2) {
    options.push({ decision: { type: 'idle', reason: 'thermalRelief' },
      score: 0.35 * pressure * (view.thermalPrediction ?? 0), trialWeight: 0 })
  }
  return options
}

function toolOptions(view: AgentPerception, appetite: number): ToolOption[] {
  const options = thermalOptions(view)
  const hut = ordinaryHutOption(view)
  if (hut) options.push(hut)
  options.push(...sensoryOptions(view, appetite, (direction, reason) => steer(view, direction, reason)))
  if (view.anticipatedRelief) options.push({ decision: { type: 'move', reason: 'anticipateExposure',
    direction: view.anticipatedRelief.direction, waypoint: view.anticipatedRelief.waypoint }, score: view.anticipatedRelief.score, trialWeight: 0 })
  const shelter = makeshiftShelterOption(view)
  if (shelter) options.push(shelter)
  const energy = clamp01(view.energy / 100)
  const canExperimentForLater = !injuredByCold(view) || view.health >= 55
  if (view.meals) options.push(...mealOptions(view.meals, appetite, energy, !!view.illuminated, (fire, cell) => {
    const movement = steer(view, { x: fire.x - view.x, y: fire.y - view.y }, 'seekCookingFire')
    return movement.type === 'move' ? { ...movement, fireCell: cell } : movement
  }))
  const warmth = warmthInterest(view)
  const signs = view.apparitions
  if (signs?.fright) {
    const fright = signs.fright
    const pressure = fright.strength * Math.max(0, 1 - distance(view, fright) / 8) * (0.25 + 0.9 * view.dna.caution)
    if (pressure > 0) options.push({
      decision: steer(view, { x: view.x - fright.x, y: view.y - fright.y }, 'startled'),
      score: pressure, trialWeight: 0.35 * pressure,
    })
  }
  const hint = signs?.guide
  if (hint && (hint.response === 'noticed' || hint.response === 'declined' || hint.response === 'followed')) {
    const range = distance(view, hint)
    if (hint.response !== 'followed' || range > GUIDE_SITE_RADIUS) {
      const evidence = (signs.guideTrust?.value ?? 0) * (signs.guideTrust?.confidence ?? 0)
      const desire = 0.44 * view.dna.curiosity + 0.13 * view.dna.sociability - 0.22 * view.dna.caution +
        0.85 * evidence + (hint.response === 'followed' ? 0.12 : 0)
      const heading = { x: hint.x - view.x, y: hint.y - view.y }
      const step = steer(view, heading, 'approach')
      const direction = step.type === 'move' && step.direction.x * heading.x + step.direction.y * heading.y > 0
        ? step.direction : undefined
      if (range <= GUIDE_SITE_RADIUS || direction) options.push({
        decision: { type: 'followHint', sourceId: hint.sourceId, ...(direction && { direction }) },
        score: desire, trialWeight: 0.05 + Math.max(0, desire),
      })
    }
  }
  const canPrepare = view.energy >= PHYSIOLOGY.fatigueThreshold && view.hunger < PHYSIOLOGY.criticalNeed && (view.thirst ?? 0) < 70
  const quarry = view.nearby.find(entity => entity.kind === 'prey' && !entity.directPathBlocked)
  if (canExperimentForLater && view.implement?.preparation && appetite > 0 && canPrepare && !quarry?.inReach &&
      (view.hunger < 70 || (quarry && view.knowledge.prey.value * view.knowledge.prey.confidence > 0))) {
    options.push({ decision: { type: 'manipulate', action: view.implement.preparation },
      score: 0.6 * energy * appetite, trialWeight: 0 })
  }
  options.push(...chooseHide(view, energy, warmth))
  if (canExperimentForLater && view.fibresHere && !view.basket) {
    const technique = view.craftKnowledge ?? unknown
    options.push({
      decision: { type: 'weave' },
      score: Math.max(0, technique.value) * technique.confidence * energy,
      trialWeight: (0.25 + 0.75 * (1 - technique.confidence)) * energy,
    })
  }
  if (canExperimentForLater && view.barkHere && !view.barkGuard) {
    const technique = view.guardKnowledge ?? unknown
    // Actual memories of injury raise interest in a learned means of protection.
    let danger = 0
    for (const place of view.spatialMemory) {
      if (place.kind === 'danger') danger = Math.max(danger, place.strength)
    }
    options.push({
      decision: { type: 'makeGuard' },
      score: Math.max(0, technique.value) * technique.confidence * energy * (0.4 + 0.6 * danger),
      trialWeight: (0.35 + 0.4 * danger) * (1 - 0.75 * technique.confidence) * energy,
    })
  }
  if (canExperimentForLater && view.materialOptions?.length) {
    const previous = view.lastAction
    const failed = previous?.kind === 'manipulate' && previous.effect?.success === false &&
      view.time - previous.at <= DECISION_SECONDS + 1e-8 ? previous.action : undefined
    const trials = distinctTrials(view.materialOptions.filter(option => {
      if (view.illuminated && option.revealedChange === false) return false
      return !failed || option.gesture !== failed.gesture || option.targetId !== failed.targetId ||
        ('otherId' in option ? option.otherId : undefined) !== ('otherId' in failed ? failed.otherId : undefined)
    }))
    for (const action of trials) {
      const known = view.materialKnowledge?.find(practice => samePractice(practice, action))
      const confidence = known?.confidence ?? 0
      // A general forecast can suggest an unfamiliar pairing; firsthand evidence progressively takes precedence.
      const prediction = view.gestureEstimates?.[action.gesture]
      const generalization = 0.35 * (1 - confidence) * (prediction ?? 0)
      const effect = (known?.change ?? 0) * confidence
      const curiosity = view.dna.curiosity
      const interest = curiosity * effect * (1 - 0.95 * confidence)
      const givingUpWarmth = action.gesture === 'drop' && action.targetId === view.wornHideId ? warmth : 0
      options.push({
        decision: { type: 'manipulate', action },
        score: energy * ((known?.value ?? 0) * confidence + generalization + interest) - givingUpWarmth,
        trialWeight: energy * (0.35 + curiosity) * (1 - 0.8 * confidence) / (trials.length * (1 + givingUpWarmth)),
      })
    }
  }
  if (!view.basket) return options
  const carried = view.basket.berry
  if (carried) {
    const known = view.knowledge[carried]
    const { value, confidence } = known
    const need = relevance(known, appetite, (view.thirst ?? 0) / 100, 1 - view.energy / 100, 1 - view.health / 100, appetite)
    const evidence = value * confidence
    if (evidence < -0.08) {
      options.push({ decision: { type: 'discardStored' }, score: -evidence, trialWeight: 0 })
    } else {
      options.push({
        decision: { type: 'eatStored' },
        score: (1.45 * Math.max(0, evidence) + 0.58 * (1 - confidence)) * need,
        trialWeight: need * (1 - confidence),
      })
    }
    return options
  }

  if (!canExperimentForLater) return options
  for (const entity of view.nearby) {
    if (entity.directPathBlocked || (entity.kind !== 'berry_safe' && entity.kind !== 'berry_toxic')) continue
    const { value, confidence } = view.knowledge[entity.kind]
    const evidence = value * confidence
    if (evidence < -0.08) continue
    const proximity = entity.inReach ? 1 : 1 / (1 + (entity.distance ?? distance(view, entity)) * 0.14)
    const opportunity = (1 - appetite) * proximity
    options.push({
      decision: entity.inReach ? { type: 'storeBerry', targetId: entity.id } :
        steer(view, { x: entity.x - view.x, y: entity.y - view.y }, 'approach', entity.id),
      score: (Math.max(0, evidence) + 0.30 * (1 - confidence)) * opportunity,
      trialWeight: (0.22 + 0.6 * (1 - confidence)) * opportunity,
    })
  }
  return options
}

export class LocalLearningBrain implements AgentBrain {
  // Preferences depend only on two IDs and a seven-second epoch. Forget the table each
  // epoch; large crowds above these cache bounds still use the identical calculation.
  private preferenceEpoch = -1
  private readonly interests = new Map<string, Map<string, boolean>>()

  learn(previous: Readonly<Knowledge>, experience: Experience): Knowledge {
    const reward = survivalReward(experience)
    const rate = 1 / (1 + 2 * previous.confidence)
    const learned: Knowledge = {
      ...previous,
      value: previous.value + rate * (reward - previous.value),
      confidence: previous.confidence + (1 - previous.confidence) * (0.35 + 0.3 * Math.abs(reward)),
    }
    if ('capacityGained' in experience) {
      const fluency = previous.fluency ?? Math.max(0, previous.value)
      learned.fluency = fluency + rate * (experience.capacityGained - fluency)
    }
    if (experience.action === 'taste' || experience.action === 'tasteMeat' || experience.action === 'tasteStored' || experience.action === 'hunt' ||
      experience.action === 'drink' || experience.action === 'rest' || experience.action === 'encounter' || experience.action === 'useBasket') {
      updateRelief(learned, experience, rate)
    }
    return learned
  }

  decide(view: AgentPerception, random: () => number, report?: ReportIntention): AgentDecision {
    const planned = deliberate(view, report, weatherProtection)
    if (planned) return planned
    if (view.illuminated && view.navigation) {
      // A retreating fox should not trigger the generic category-wide flight or hearth reflex.
      const roof = view.illuminationMind?.project?.roofId
      if (roof && view.materialOptions?.length) view = { ...view, materialOptions: view.materialOptions.filter(action => action.targetId !== roof && (!('otherId' in action) || action.otherId !== roof)) }
      const nearby = view.nearby.filter(actor => actor.kind !== 'predator' || threatPressure(view, actor) > 0.1)
      if (nearby.length !== view.nearby.length) view = { ...view, nearby, senses: { ...view.senses, refuge: undefined } }
    }
    const defense = chooseDefense(view, random)
    if (defense) return defense
    const urgent = immediateRelief(view)
    const refuge = view.senses?.refuge
    const escape: AgentDecision | undefined = refuge ? (refuge.step
      ? { type: 'move', direction: refuge.step, reason: 'seekRefuge' } : { type: 'idle', reason: 'guardHearth' }) : flee(view, !urgent)
    const socialOrEscape = collectiveChoice(view, escape, random)
    if (socialOrEscape) return socialOrEscape
    if (urgent) return urgent
    const warmUp = urgentWarmth(view)
    if (warmUp) return warmUp
    if (!view.illuminated) {
      const search = provisionSearch(view)
      if (search) return search
    }

    const { curiosity, caution } = view.dna
    const appetite = clamp01((view.hunger - 8) / 72)
    const thirst = clamp01(((view.thirst ?? 0) - 8) / 72)
    const epoch = Math.floor(view.time / 7)
    if (this.preferenceEpoch !== epoch) {
      this.preferenceEpoch = epoch
      this.interests.clear()
    }
    let interests = this.interests.get(view.id)
    if (!interests && epoch !== 0 && this.interests.size < 128) {
      interests = new Map()
      this.interests.set(view.id, interests)
    }
    const prefix = hashId('/', hashId(view.id, epoch))
    const trialWeights: number[] = []
    let curiosityWeight = 0
    let bestScore = 0.085 + 0.035 * caution
    let target: PerceivedEntity | undefined
    let ties = 0
    for (let index = 0; index < view.nearby.length; index++) {
      const entity = view.nearby[index]
      if (entity.directPathBlocked) continue
      const { kind } = entity
      if (kind === 'prey' && view.energy < WILDLIFE.huntAttemptEnergy) continue
      const water = isWaterKind(kind)
      const known = water ? view.waterKnowledge?.[kind] ?? unknown : view.knowledge[kind]
      const { value, confidence } = known
      // A lesson or a legacy entry can describe food or water before a personal trial supplies the gauge changes.
      const fallback = value > 0 && confidence > 0 ? (water ? thirst : appetite) : Math.max(thirst, appetite)
      const need = relevance(known, appetite, thirst, 1 - view.energy / 100, 1 - view.health / 100, fallback)
      const evidence = value * confidence
      if (evidence <= 0 && view.spatialMemory.some(memory => memory.kind === 'ingestionRisk' && memory.consumedKind === kind &&
          memory.strength >= 0.15 && distance(entity, memory) < 1)) continue
      if (evidence < (water ? 0 : -0.08 / (0.7 + caution))) continue
      const proximity = entity.inReach ? 1 : 1 / (1 + (entity.distance ?? distance(view, entity)) * 0.10)
      // Temporarily lose interest in uneventful encounters, leaving time to travel elsewhere.
      let interested = epoch === 0 || interests?.get(entity.id)
      if (interested === undefined) {
        interested = preference(entity.id, prefix) > 0.3
        if (interests && interests.size < 128) interests.set(entity.id, interested)
      }
      const novelty = interested ? (1 - confidence) ** 3 : 0
      // An initially neutral trial can be revisited when the relevant need increases.
      const retry = interested ? 0.05 * need * confidence * (1 - Math.abs(value)) : 0
      const weight = (novelty + retry) * proximity
      if (weight > 0.02) {
        trialWeights[index] = weight
        curiosityWeight += weight
      }
      const bonus = novelty * (0.22 + 0.30 * curiosity) * (1 - 0.4 * caution)
      const score = (1.25 * Math.max(0, evidence) * need + bonus) * proximity
      if (score > bestScore) {
        bestScore = score
        target = entity
        ties = 1
      } else if (target && score === bestScore) {
        // Equally promising candidates must not inherit the world's entity-list order.
        ties++
        if (random() < 1 / ties) target = entity
      }
    }

    const tools = toolOptions(view, appetite)
    if (view.courtship) {
      const { targetId, invited, distance } = view.courtship
      tools.push({ decision: { type: 'court', targetId },
        score: (0.4 + 0.3 * view.dna.sociability + (invited ? 0.15 : 0)) / (1 + distance * 0.055),
        trialWeight: 0.2 * view.dna.sociability })
    }
    const epsilon = view.illuminated ? 0.035 : 0.035 + 0.43 * curiosity * (1 - 0.55 * caution)
    if (random() < epsilon) {
      // Rest is an experiment too. Even an uneventful trial can be retried later.
      const restWeight = 0.04 + 0.5 * (1 - view.restKnowledge.confidence) ** 2
      const toolWeight = tools.reduce((total, option) => total + option.trialWeight, 0)
      let draw = random() * (curiosityWeight + restWeight + toolWeight + 0.3)
      for (let index = 0; index < trialWeights.length; index++) {
        const weight = trialWeights[index]
        if (weight === undefined) continue
        draw -= weight
        if (draw < 0) return investigate(view, view.nearby[index])
      }
      draw -= restWeight
      if (draw < 0) return { type: 'sleep' }
      for (const option of tools) {
        draw -= option.trialWeight
        if (draw < 0) return option.decision
      }
      return explore(view, report)
    }

    let recalled: Readonly<Position> | undefined
    // The illuminated survival policy has already assessed the route and the evidence for every remembered resource.
    for (const place of view.illuminated && view.navigation ? [] : view.spatialMemory) {
      if (place.kind !== 'food' && place.kind !== 'water') continue
      const range = distance(view, place)
      if (range < 2.5) continue
      const need = place.kind === 'water' ? thirst : appetite
      const score = 0.72 * place.strength * need / (1 + range * 0.045)
      if (score > bestScore) {
        bestScore = score
        recalled = place
      }
    }
    let tool: AgentDecision | undefined
    for (const option of tools) {
      if (option.score > bestScore) {
        bestScore = option.score
        tool = option.decision
      }
    }
    const fatigue = clamp01(1 - view.energy / 100)
    // Estimate a sustained rest from the sampled one-second intervals. Each decision can interrupt it.
    const restEvidence = Math.min(1, view.restKnowledge.value * 20) * view.restKnowledge.confidence
    // Slow recovery can matter across a longer rest, even when energy is full.
    const recoveryEvidence = Math.min(1, (view.restKnowledge.healthRelief ?? 0) * 120) * view.restKnowledge.confidence
    const restScore = Math.max(restEvidence * fatigue ** 1.4, recoveryEvidence * (1 - view.health / 100)) * (view.isSleeping ? 1.3 : 1)
    if (restScore > bestScore) return { type: 'sleep' }
    if (tool) return tool
    if (recalled) return steer(view, { x: recalled.x - view.x, y: recalled.y - view.y }, 'recall')
    if (target) return investigate(view, target)
    return explore(view, report)
  }
}
