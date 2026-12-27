import { assessThermalPause, experienceRefuge, revisitRefuges } from './refugeObservation'
import { assessRetreat } from '../brain/retreat'
import { impactRecency } from '../brain/perceivedDanger'
import { revisionRate } from '../brain/cognition'
import { observeLocationSites, projectLandmarks, projectResourceSightings, visibleResourceLocations } from '../brain/resourceSightings'
import { readLocationSightings } from '../brain/legacyLocationMemory'
import { perceiveVisibleResources } from '../brain/visibleResources'
import { visibleMaterialSite } from '../brain/visibleResources'
import { assessSensoryExperience, beginTrail, noteBranchDeposit, perceiveSenses, resolveVentilatedWood, reviseHearthAfterBite } from '../brain/sensoryLearning'
import { measuredKnowledgeFields } from '../../types/simulation'
import { apparitionPerception, assessGuidance, declineGuide, followGuide } from '../apparitionExperience'
import { activeDisplaySupport, applyCollectiveDecision, collectivePerception } from '../collective'
import { RALLY_SECONDS, recent } from '../brain/collectiveChoice'
import type { Animal, Human, Knowledge, Position, Resource, World, WorldEventSink } from '../../types/simulation'
import type { ApparitionMemory } from '../../types/apparitionMemory'
import type { NeuralContext } from '../../types/neural'
import type { AgentBrain, AgentDecision, AgentPerception, EntityExperience, Experience, GuardInterception, PerceivedEntity, WaterExperience } from '../brain/AgentBrain'
import { canAdjustRoute, localPassages } from '../brain/routeLearning'
import { cloneNeuralMemory, isNeuralMemory } from '../brain/neuralMemory'
import { logHuman, remember, socialRadius } from '../brain/cognitiveMemory'
import { getWaterKnowledge, readKnowledge, writeKnowledge, type LearningKind } from '../brain/waterKnowledge'
import { perceivedNourishment } from '../brain/survivalReward'
import { defendWithImplement, senseImplements } from '../huntingEquipment'
import { drinkSiteAt, nearbyDrinkSites, type DrinkSite } from '../hydrology'
import { observeWorkshop, resolveImplement } from '../illumination/implements'
import { observeWoodcutting, resolveTreeWork } from '../woodcutting'
import { observeHuts, resolveHutWork, canEnterHut } from '../illumination/huts'
import { perceiveCanoe, resolveCanoe, aboardCanoe } from '../illumination/canoes'
import { perceiveCampCooking, resolveHearthWork } from '../illumination/campCooking'
import { observeSocialLife } from '../illumination/socialLife'
import { speakToPeer } from '../language'
import { observeProject } from '../illumination/projects'
import { kinship } from '../illumination/protection'
import { ordinaryNavigationRadius, perceiveNavigation, routeTo } from '../illumination/routes'
import { observeOrdinaryExploration } from '../ordinaryExploration'
import { effectiveSpeed, effectiveStrength } from '../humanLife'
import { canEnterCave } from '../caves'
import { CONTACT_LIMIT, HYDRATION, PHYSIOLOGY, RESOURCES, WILDLIFE } from '../constants'
import { climateOf, localAirTemperature } from '../climate'
import { groundWord } from '../language'
import { assessShelterTrial, perceiveShelter, recordShelterGesture } from '../brain/shelterLearning'
import { anticipateExposure, coverAt, observeRestSites } from '../exposure'
import { beginWornExposure, measuredWornRelief } from '../brain/wornExposure'
import { beginCourtship, meetingOpportunity } from '../humanCourtship'
import { applyInjury } from '../bodyHealth'
import { canSeeAcrossRelief } from '../sight'
import { approachContact, traversableFraction } from '../terrainMovement'
import { useTool } from '../toolSystem'
import { applyMaterialAction, craftMaterialSources, mainMaterial, materialOpportunities, materialsInReach, wearableSpecies } from '../materials'
import { materialKinds } from '../../types/materials'
import { observeMaterialTrial, samePractice, storePractice } from '../brain/materialLearning'
import { visibleHide, visibleHides } from '../remains'
import { hideMotiveNote } from '../brain/describeThought'
import { foodStage, perceiveMeals, resolveMeal, resolveMealWork, visibleCookingFire, visibleGroundMeal } from '../cooking'
import { isWorkDecision, recordWork, refused } from '../workResult'
import { beginManipulation, copyOutcome, type ActionOutcome, type Ingested } from '../actionOutcome'
import { canHarvestBerry, consumeBerry } from './resourceSystem'
import { animalNames, individualLabel } from '../family'
import { healthPointsLost, logInjury } from '../islandJournal'
import { observedHeading, tryHuntPrey, type WildlifeBite } from './wildlifeSystem'

import { PerceptionIndex, SIGHT_RADIUS } from './perceptionIndex'
const unknownRest = { value: 0, confidence: 0 } as const
const diagonal = Math.SQRT1_2
const directions: readonly Position[] = [
  { x: 1, y: 0 }, { x: diagonal, y: diagonal }, { x: 0, y: 1 }, { x: -diagonal, y: diagonal },
  { x: -1, y: 0 }, { x: -diagonal, y: -diagonal }, { x: 0, y: -1 }, { x: diagonal, y: -diagonal },
]
const moveReasons = new Set(['explore', 'approach', 'avoid', 'recall', 'regroup', 'startled', 'thermalRecall', 'thermalAvoid', 'anticipateExposure', 'seekHide', 'seekMeal', 'seekCookingFire', 'followPrint', 'seekClearAir', 'seekRefuge', 'seekWoodSite', 'examineMaterial'])
const techniqueField = { basket: 'craftKnowledge', barkGuard: 'guardKnowledge', hide: 'hideKnowledge' } as const

type LocalEntity = Human | Animal | Resource

function drinkSiteId(site: DrinkSite): string {
  return `water:${site.kind}:${Math.floor(site.x)}:${Math.floor(site.y)}`
}

interface Observation { distance: number; order: number; percept: PerceivedEntity }

function observe(world: World, human: Human, target: LocalEntity, order = 0, index?: PerceptionIndex): Observation | undefined {
  if (target.id === human.id || ('health' in target && (target.health ?? 100) <= 0)) return
  const dx = target.x - human.x
  const dy = target.y - human.y
  if (Math.abs(dx) > SIGHT_RADIUS || Math.abs(dy) > SIGHT_RADIUS) return
  const distance = Math.hypot(dx, dy)
  if (distance > SIGHT_RADIUS || ('regrowthRemaining' in target && !canHarvestBerry(world, target))) return
  if (!(index ? index.canSee(human, target) : canSeeAcrossRelief(world, human, target))) return
  const direct = index?.walkableRectangle(human, target) || traversableFraction(world, human, target) === 1
  let inReach: boolean
  if (target.kind === 'prey' || target.kind === 'predator') {
    // Land animals can only make physical contact across dry land on their island.
    const island = world.tiles[Math.floor(target.y) * world.width + Math.floor(target.x)].island
    inReach = direct && distance <= CONTACT_LIMIT.wildlife && island !== null &&
      traversableFraction(world, human, target, tile => tile.island === island &&
        tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') === 1
  } else {
    inReach = direct && distance <= (target.kind === 'human' ? socialRadius : CONTACT_LIMIT.berry)
  }
  const contact = direct && !inReach && 'regrowthRemaining' in target ? approachContact(human, target, RESOURCES.eatRadius) : undefined
  const blocked = !direct || contact && (!canEnterCave(world, human, contact) || !canEnterHut(world, human, contact))
  const percept: { -readonly [Key in keyof PerceivedEntity]: PerceivedEntity[Key] } = {
    id: target.id, kind: target.kind, x: target.x, y: target.y, inReach, distance,
  }
  if (blocked) percept.directPathBlocked = true
  else if (contact) percept.contact = contact
  if ('species' in target) percept.species = target.species
  if (human.sensoryMemory?.impact && target.kind === 'predator') {
    const impact = impactRecency(human, world.elapsedSeconds, target.id)
    if (impact) percept.impact = impact
  }
  if (human.illuminatedAtAge !== undefined) {
    if (target.kind === 'human') {
      percept.label = target.name
      percept.kin = kinship(human, target)
    } else if (target.kind === 'predator') percept.motionHeading = observedHeading(target, world.elapsedSeconds)
  }
  if (target.kind === 'human') {
    if (target.activity === 'sleeping') percept.sleeping = true
    else {
      const offer = target.cooperation?.rally
      if (offer && !offer.leaderId && recent(offer.at, world.elapsedSeconds, RALLY_SECONDS)) percept.rallyFor = offer.predatorId
      else if (human.illuminatedAtAge !== undefined && offer?.leaderId === human.id) {
        const rallySupport = activeDisplaySupport(world, target)
        if (rallySupport) percept.rallySupport = rallySupport
      }
    }
  }
  return { distance, order, percept }
}

function walkable(world: World, human: Human, direction: Position): boolean {
  const next = { x: human.x + direction.x, y: human.y + direction.y }
  return traversableFraction(world, human, next) === 1 && canEnterCave(world, human, next) && canEnterHut(world, human, next)
}

/** Local, pre-action conditions. The learner receives neither hidden effects nor future weather. */
export function senseContext(world: World, human: Human, temperature = climateOf(world).temperature): NeuralContext {
  return {
    time: world.elapsedSeconds, hunger: human.hunger, energy: human.energy, thirst: human.thirst ?? HYDRATION.initialThirst,
    wetness: human.wetness ?? 0,
    temperature: localAirTemperature(world, Math.floor(human.y) * world.width + Math.floor(human.x), temperature),
    canopyCover: coverAt(world, human.x, human.y, human),
  }
}

/** Only sensory data and the observer's own memories cross the brain boundary. */
export function perceive(world: World, human: Human, context = senseContext(world, human), index?: PerceptionIndex,
  apparitions: ApparitionMemory | null | undefined = apparitionPerception(world, human)): AgentPerception {
  const observations: Observation[] = []
  const visiblePeers: Human[] = []
  const localShrubs: Resource[] = []
  const shrubCandidates: Resource[] = []
  const visit = (entity: LocalEntity, order: number) => {
    if ('regrowthRemaining' in entity) {
      const dx = human.x - entity.x, dy = human.y - entity.y
      if (Math.abs(dx) <= CONTACT_LIMIT.berry && Math.abs(dy) <= CONTACT_LIMIT.berry) localShrubs.push(entity)
      if (dx * dx + dy * dy <= SIGHT_RADIUS * SIGHT_RADIUS) shrubCandidates.push(entity)
    }
    const match = observe(world, human, entity, order, index)
    if (!match) return
    observations.push(match)
    if (entity.kind === 'human') visiblePeers.push(entity)
  }
  if (index) {
    index.nearby(human, visit)
    for (let i = 0; i < world.animals.length; i++) visit(world.animals[i], world.resources.length + i)
  } else {
    let order = 0
    for (const group of [world.resources, world.animals, world.humans]) {
      for (const entity of group) visit(entity, order++)
    }
  }
  for (const site of nearbyDrinkSites(world, human, SIGHT_RADIUS, undefined, human.illuminatedAtAge !== undefined)) {
    const distance = Math.hypot(site.x - human.x, site.y - human.y)
    if (distance > SIGHT_RADIUS) continue
    const closedApproach = site.contact && (!canEnterCave(world, human, site.contact) || !canEnterHut(world, human, site.contact))
    observations.push({
      distance, order: Number.MAX_SAFE_INTEGER,
      percept: { ...site, id: drinkSiteId(site), inReach: !site.directPathBlocked && distance <= CONTACT_LIMIT.water, distance,
        ...(closedApproach && { contact: undefined, directPathBlocked: true }) },
    })
  }
  const waterKnowledge = getWaterKnowledge(human)
  const surroundings = materialsInReach(world, human, SIGHT_RADIUS)
  const hides = visibleHides(world, human, SIGHT_RADIUS, surroundings)
  const hide = hides[0]
  const materials = craftMaterialSources(world, human, surroundings)
  const walkableDirections = directions.filter(direction => walkable(world, human, direction)).map(direction => ({ ...direction }))
  const materialOptions = materialOpportunities(world, human, surroundings, localShrubs)
  observations.sort((a, b) => a.distance - b.distance || a.order - b.order)
  const nearby = observations.map(match => match.percept)
  const view: AgentPerception = {
    id: human.id, x: human.x, y: human.y, time: world.elapsedSeconds,
    carrying: surroundings.held.length > 0 || !!human.basket?.berry,
    ...(human.lastAction && { lastAction: copyOutcome(human.lastAction) }),
    huts: observeHuts(world, human),
    courtship: human.illuminatedAtAge === undefined ? meetingOpportunity(world, human, visiblePeers) : undefined,
    ...(human.illuminatedAtAge !== undefined && { illuminated: true, ...anticipateExposure(world, human, walkableDirections) }),
    senses: perceiveSenses(world, human, nearby, walkableDirections, surroundings.held),
    meals: perceiveMeals(world, human, surroundings, SIGHT_RADIUS),
    materialOptions,
    visibleResources: perceiveVisibleResources(world, human, surroundings, shrubCandidates, materialOptions, index),
    shelter: perceiveShelter(world, human, context.canopyCover ?? 0, materialOptions, surroundings.held, surroundings.ground),
    materialKnowledge: human.materialKnowledge?.map(practice => ({ ...practice })),
    ...(human.illuminatedAtAge === undefined && surroundings.held.length &&
      { heldMaterials: surroundings.held.map(piece => ({ id: piece.id, kind: mainMaterial(piece) })) }),
    neuralContext: { ...context },
    onBurningGround: world.fires?.some(fire => fire.fuel > 0 && fire.intensity > 0 &&
      fire.cell === Math.floor(human.y) * world.width + Math.floor(human.x)),
    thermalLoad: human.thermalLoad ?? 0,
    smokeLoad: human.smokeLoad ?? 0,
    sleepDebt: human.sleepDebt ?? 0,
    neuralMemory: human.neuralMemory && cloneNeuralMemory(human.neuralMemory),
    thirst: human.thirst ?? HYDRATION.initialThirst,
    waterKnowledge: { fresh_water: perceivedNourishment(human, 'fresh_water', waterKnowledge.fresh_water), salt_water: { ...waterKnowledge.salt_water } },
    hunger: human.hunger, energy: human.energy, health: human.health, travelSpeed: PHYSIOLOGY.walkSpeed * effectiveSpeed(human),
    cooperation: collectivePerception(human),
    retreat: assessRetreat(human, nearby, world.elapsedSeconds),
    ...(apparitions && { apparitions }),
    dna: { ...human.dna },
    heading: human.moveDirection ? { ...human.moveDirection } : undefined,
    isSleeping: human.activity === 'sleeping',
    ...(human.activity === 'sleeping' && human.consolidation?.session &&
      { uninterruptedSleep: Math.max(0, world.elapsedSeconds - human.consolidation.session.since) }),
    implement: senseImplements(human, materialOptions, surroundings),
    fibresHere: !!materials.fiber, barkHere: !!materials.branch,
    visibleHide: hide,
    ...(hides.length > 1 && { visibleHides: hides }),
    wornHideId: surroundings.equipped.find(object => object.location.kind === 'carried' && object.location.worn)?.id,
    hideSourceHere: human.hide ? undefined : hides.find(candidate => candidate.kind === 'remains' && candidate.inReach && !candidate.carryBlocked)?.id,
    hideKnowledge: { ...(human.hideKnowledge ?? unknownRest) },
    hideWarmth: human.hideWarmth && { ...human.hideWarmth },
    barkGuard: !!human.barkGuard,
    guardKnowledge: { ...(human.guardKnowledge ?? unknownRest) },
    basket: human.basket ? { ...human.basket } : undefined,
    craftKnowledge: { ...(human.craftKnowledge ?? unknownRest) },
    restKnowledge: { ...(human.restKnowledge ?? unknownRest) },
    knowledge: {
      berry_safe: perceivedNourishment(human, 'berry_safe', human.knowledge.berry_safe), berry_toxic: { ...human.knowledge.berry_toxic },
      prey: perceivedNourishment(human, 'prey', human.knowledge.prey), predator: { ...human.knowledge.predator }, human: { ...human.knowledge.human },
    },
    spatialMemory: human.spatialMemory.map(memory => ({ ...memory })),
    ...(human.refuges?.length && { refuges: human.refuges.map(place => ({ ...place })) }),
    nearby,
    walkableDirections,
  }
  const priorLocations = readLocationSightings(human)
  const visibleResources = visibleResourceLocations(view, priorLocations)
  const navigation = view.illuminated ? perceiveNavigation(world, human, nearby) :
    perceiveNavigation(world, human, nearby, ordinaryNavigationRadius, false)
  const observation = { ...view, navigation, visibleResources,
    passageCounts: human.passages && canAdjustRoute(view) ? localPassages(human) : undefined }
  const locationSightings = observeLocationSites(observation, priorLocations)
  const observed = { ...observation, locationSightings, resourceSightings: projectResourceSightings(locationSightings) }
  if (!view.illuminated) {
    return { ...observed, exploration: observeOrdinaryExploration(observed, human.exploration) }
  }
  const landmarks = projectLandmarks(locationSightings)
  const illuminationMind = human.illuminationMind ?? (landmarks ? {} : undefined)
  const local: AgentPerception = { ...observed, woodcutting: observeWoodcutting(world, human), availableStrength: effectiveStrength(human),
    travelSpeed: navigation.speed,
    illuminationMind: illuminationMind && { ...structuredClone(illuminationMind), landmarks } }
  const campCooking = perceiveCampCooking(world, human, local, surroundings)
  return { ...local, ...observeRestSites(world, human, walkableDirections, campCooking),
    courtship: meetingOpportunity(world, human, visiblePeers, peer => routeTo(local, peer, PHYSIOLOGY.reproductionRadius * 0.9)),
    illuminationProject: observeProject(world, human, local, surroundings),
    workshop: observeWorkshop(world, human, local, surroundings), canoe: perceiveCanoe(world, human, local),
    campCooking, socialLife: observeSocialLife(world, human, visiblePeers) }
}

function recordNeuralOutcome(world: World, human: Human, brain: AgentBrain, experience: Experience, context?: NeuralContext): void {
  if (context && brain.observeOutcome) {
    const memory = human.neuralMemory && cloneNeuralMemory(human.neuralMemory)
    const illuminated = human.illuminatedAtAge !== undefined
    const next = brain.observeOutcome(memory, { ...context }, { ...experience, position: { ...experience.position } }, illuminated)
    if (isNeuralMemory(next, world.elapsedSeconds, point => point.x < world.width && point.y < world.height, illuminated)) {
      human.neuralMemory = cloneNeuralMemory(next)
    }
  }
}

function reinforced(
  world: World, human: Human, brain: AgentBrain, previous: Readonly<Knowledge>, experience: Experience, context?: NeuralContext,
): Knowledge {
  if (experience.action !== 'useBasket') groundWord(world, human, experience)
  recordNeuralOutcome(world, human, brain, experience, context)
  const result = brain.learn({ ...previous }, experience, human.illuminatedAtAge !== undefined)
  if (!result || !Number.isFinite(result.value) || !Number.isFinite(result.confidence)) return { ...previous }
  const learned: Knowledge = {
    value: Math.max(-1, Math.min(1, result.value)),
    confidence: Math.max(0, Math.min(1, result.confidence)),
  }
  for (const field of measuredKnowledgeFields) {
    const number = result[field]
    if (number !== undefined && Number.isFinite(number)) learned[field] = Math.max(0, Math.min(1, number))
  }
  return learned
}

/** Attribute a perceptible bodily change to a visited place, with revisable, individual evidence. */
export function learnFromExposure(world: World, human: Human, brain: AgentBrain, context: NeuralContext, emit?: WorldEventSink): void {
  const current = human.thermalLoad ?? 0
  revisitRefuges(world, human)
  assessSensoryExperience(world, human)
  assessShelterTrial(world, human)
  const previous = human.previousThermalLoad
  human.previousThermalLoad = current
  const reliefFromWear = measuredWornRelief(human)
  if (reliefFromWear > 0 && human.wornTrial) {
    if (!human.wornTrial.learned) {
      human.wornTrial.learned = true
      const trialAt = human.wornTrial.at
      const trace = human.decisionTrail?.find(item => item.at === trialAt)
      if (trace) trace.relief = reliefFromWear
      const previousWarmth = human.hideWarmth ?? unknownRest
      human.hideWarmth = reinforced(world, human, brain, previousWarmth, {
        action: 'wornExposure', kind: 'wear', coldRelief: reliefFromWear, position: { x: human.x, y: human.y },
        deltaHealth: 0, deltaHunger: 0,
      }, context)
      logHuman(human, 'Ressent moins le froid depuis que cette peau lui couvre le corps.', world)
      if (!previousWarmth.confidence && human.hideWarmth.confidence > 0) {
        emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
      }
    }
    // A relief already explained by a gesture at this spot is not evidence about the spot itself.
    if (previous !== undefined && previous < 0 && current >= previous) return
  }
  if (previous === undefined || Math.max(Math.abs(previous), Math.abs(current)) < 18) return
  const deltaDiscomfort = Math.abs(current) - Math.abs(previous)
  if (previous * current < 0) return
  if (Math.abs(deltaDiscomfort) < 1.4) {
    if (assessThermalPause(world, human, previous, current)) {
      logHuman(human, current < 0 ? 'Même en restant ici, le froid continue de me blesser.' :
        'Même en restant ici, la chaleur continue de me blesser.', world)
    }
    return
  }
  if (context.temperature !== undefined) experienceRefuge(world, human, previous, current, context.temperature)
  const cold = (current || previous) < 0
  const relief = cold ? 'coldRelief' : 'heatRelief', strain = cold ? 'coldStress' : 'heatStress'
  const memories = human.spatialMemory
  const index = memories.findIndex(place => (place.kind === relief || place.kind === strain) &&
    Math.hypot(place.x - human.x, place.y - human.y) <= 0.75)
  const prior = memories[index]
  const favorable = deltaDiscomfort < 0
  if (prior && (prior.kind === relief) === favorable && world.elapsedSeconds - prior.timestamp < 4) return
  const confidence = prior?.thermalConfidence ?? 0.5
  const knowledge = prior ? { value: Math.min(1, prior.strength / Math.max(0.01, confidence)) * (prior.kind === relief ? 1 : -1),
    confidence } : unknownRest
  const next = reinforced(world, human, brain, knowledge, {
    action: 'exposure', kind: cold ? 'coldExposure' : 'heatExposure', deltaDiscomfort,
    position: { x: human.x, y: human.y }, deltaHunger: 0, deltaHealth: 0,
  }, context)
  if (!next.confidence) return
  const kind = next.value > 0 ? relief : strain
  const firstOfKind = !memories.some(place => place.kind === kind)
  if (prior) memories.splice(index, 1)
  // A sample along the route can revise nearby evidence. Move the landmark only when
  // the change it represents is actually felt here.
  const place = (kind === relief) === favorable ? human : prior ?? human
  if (remember(human, { kind, x: place.x, y: place.y, timestamp: world.elapsedSeconds, observedAir: context.temperature,
    thermalConfidence: next.confidence, strength: Math.abs(next.value) * next.confidence }) && firstOfKind) {
    const feeling = cold ? 'le froid' : 'la chaleur'
    logHuman(human, favorable ? `Ici, ${feeling} que je ressentais s’est atténué.` : `Ici, ${feeling} que je ressentais s’est accentué.`)
  }
}

function learn(world: World, human: Human, experience: EntityExperience | WaterExperience, brain: AgentBrain,
  emit?: WorldEventSink, context?: NeuralContext): boolean {
  const { kind, deltaHealth, deltaHunger } = experience
  const previous = readKnowledge(human, kind)
  const next = reinforced(world, human, brain, previous, experience, context)
  writeKnowledge(human, kind, next)
  if (human.apparitionMemory?.guide?.response === 'followed') assessGuidance(world, human, experience, brain)
  const discovery = previous.confidence === 0 && next.confidence > 0
  if (discovery) {
    emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
  }
  if (deltaHealth < 0) {
    human.nextDecisionAt = 0
    emit?.({ kind: 'danger', from: { x: human.x, y: human.y }, humanId: human.id })
  }
  if (experience.action === 'drink') {
    // A drink can be refused in place. Only remember the walkable bank where it helped.
    if (experience.deltaThirst > 0 || deltaHealth < 0) {
      remember(human, { ...experience.position, timestamp: world.elapsedSeconds, kind: 'ingestionRisk', consumedKind: experience.kind,
        strength: Math.min(1, Math.max(experience.deltaThirst / HYDRATION.freshRelief, -deltaHealth / 35)) })
    } else if (experience.deltaThirst < 0) {
      remember(human, { x: human.x, y: human.y, timestamp: world.elapsedSeconds, kind: 'water',
        strength: -experience.deltaThirst / HYDRATION.freshRelief })
    }
  } else if (experience.action === 'taste' && deltaHealth < 0 && (kind === 'berry_safe' || kind === 'berry_toxic')) {
    remember(human, { ...experience.position, timestamp: world.elapsedSeconds, kind: 'ingestionRisk', consumedKind: kind,
      strength: Math.min(1, -deltaHealth / 35) })
  } else if (experience.action !== 'tasteStored' && (deltaHealth < 0 || deltaHunger < 0)) {
    const hurt = deltaHealth < 0
    remember(human, {
      ...experience.position, timestamp: world.elapsedSeconds, kind: hurt ? 'danger' : 'food',
      strength: Math.min(1, (hurt ? -deltaHealth : -deltaHunger) / 35),
    })
  }
  return discovery || deltaHealth < 0
}

const nouns: Record<LearningKind, string> = {
  berry_safe: 'une baie ambrée', berry_toxic: 'une baie pourpre',
  prey: 'une proie', predator: 'un prédateur', human: 'un autre humain',
  fresh_water: 'l’eau douce', salt_water: 'l’eau salée',
}

function amount(value: number): string {
  return Number(value.toFixed(1)).toLocaleString('fr-FR')
}

function drink(world: World, human: Human, site: DrinkSite, brain: AgentBrain, emit?: WorldEventSink, context?: NeuralContext): void {
  const priorThirst = human.thirst ?? HYDRATION.initialThirst
  const priorHealth = human.health
  if (site.kind === 'fresh_water') {
    human.thirst = Math.max(0, priorThirst - HYDRATION.freshRelief)
  } else {
    const load = priorThirst + HYDRATION.saltLoad
    human.thirst = Math.min(100, load)
    const excess = Math.max(0, load - 100)
    applyInjury(human, excess * HYDRATION.saltOverflowDamagePerPoint, 'salt')
    if (human.health === 0) human.fatalInjury = 'à la déshydratation après avoir bu de l’eau salée'
  }

  const deltaThirst = human.thirst - priorThirst
  const deltaHealth = human.health - priorHealth
  const notable = learn(world, human, {
    action: 'drink', kind: site.kind, position: { x: site.x, y: site.y }, deltaThirst, deltaHealth, deltaHunger: 0,
  }, brain, emit, context)
  const effect: string[] = []
  if (deltaThirst < 0) effect.push(`son hydratation a augmenté de ${amount(-deltaThirst)}`)
  if (deltaThirst > 0) effect.push(`son hydratation a diminué de ${amount(deltaThirst)}`)
  if (deltaHealth < 0) effect.push(`sa santé a baissé de ${amount(-deltaHealth)}`)
  const source = site.kind === 'fresh_water' ? 'douce' : 'salée'
  logHuman(human, `A bu de l’eau ${source}${effect.length ? `, ${effect.join(' et ')}` : ''}.`, notable ? world : undefined)
  human.activity = 'acting'
}

function findVisibleTarget(world: World, human: Human, targetId: string, purpose?: 'approach' | 'contact'): LocalEntity | DrinkSite | undefined {
  if (typeof targetId !== 'string') return
  if (targetId.startsWith('water:')) {
    const cells = /^water:(fresh_water|salt_water):(\d+):(\d+)$/u.exec(targetId)
    if (!cells) return
    const [, kind, x, y] = cells
    if (kind !== 'fresh_water' && kind !== 'salt_water') return
    const radius = purpose === 'contact' ? CONTACT_LIMIT.water : SIGHT_RADIUS
    const site = drinkSiteAt(world, human, kind, Number(x), Number(y), radius)
    return site && !(purpose && site.directPathBlocked) ? site : undefined
  }
  const target = world.resources.find(entity => entity.id === targetId) ??
    world.animals.find(entity => entity.id === targetId) ?? world.humans.find(entity => entity.id === targetId)
  if (!target) return
  const percept = observe(world, human, target)?.percept
  if (!percept || (purpose && percept.directPathBlocked) || (purpose === 'contact' && !percept.inReach)) return
  return target
}

type ContactOutcome = Extract<ActionOutcome, { kind: 'contact' }>

function beginContact(human: Human, at: number, action: ContactOutcome['action'], targetId?: string): ContactOutcome {
  const result: ContactOutcome = { kind: 'contact', at, action, state: 'refused', ...(targetId && { targetId }) }
  if (action === 'eatStored' || typeof targetId === 'string' && targetId.length > 0) human.lastAction = result
  return result
}

function noteConsumption(outcome: ContactOutcome, source: Ingested, deltaHunger: number, deltaEnergy = 0, deltaHealth = 0, deltaThirst = 0): void {
  outcome.state = 'performed'
  outcome.consumption = { source, deltaHunger, deltaEnergy, deltaHealth, deltaThirst }
}

/** Resolve immediate consequences against the current world, even if an intent has become stale. */
export function applyDecision(
  world: World, human: Human, decision: AgentDecision, brain: AgentBrain, random: () => number,
  bites: readonly WildlifeBite[] = [], emit?: WorldEventSink, sensed?: NeuralContext,
): void {
  if (human.health <= 0 || !world.humans.includes(human)) return
  delete human.lastAction
  if (human.sensoryMemory?.trial && !(decision?.type === 'move' && decision.reason === 'followPrint')) {
    human.sensoryMemory.trial.finished = true
  }
  delete human.restStartEnergy
  delete human.restStartHealth
  delete human.restingHealthGained
  delete human.restStartContext
  const context = brain.observeOutcome ? sensed ?? senseContext(world, human) : undefined
  const wasSleeping = human.activity === 'sleeping'
  human.activity = 'idle'
  delete human.moveDirection
  delete human.moveWaypoint
  if (decision?.type !== 'court') delete human.courtship
  if (decision?.type !== 'rally' && human.cooperation?.rally) delete human.cooperation.rally
  const at = world.elapsedSeconds
  if (decision?.type === 'canoe') return recordWork(human, at, decision, resolveCanoe(world, human, decision))
  if (aboardCanoe(world, human.id)) {
    if (decision && isWorkDecision(decision)) recordWork(human, at, decision, refused('unsafe'))
    return
  }
  if (decision?.type === 'workTree') return recordWork(human, at, decision, resolveTreeWork(world, human, decision))
  if (decision?.type === 'speak') { speakToPeer(world, human, decision.targetId, decision.concept); return }
  if (decision?.type === 'craftImplement' || decision?.type === 'huntPredator') {
    const finishedTool = resolveImplement(world, human, decision, random)
    if (decision.type === 'craftImplement') {
      recordWork(human, at, decision, finishedTool
        ? { state: 'performed', effect: 'equipped', energySpent: -finishedTool.deltaEnergy }
        : refused('unavailable'))
    }
    if (finishedTool) recordNeuralOutcome(world, human, brain, finishedTool, context)
    return
  }
  if (decision?.type === 'buildHut') return recordWork(human, at, decision, resolveHutWork(world, human, decision))
  if (decision?.type === 'setHearthPiece') return recordWork(human, at, decision, resolveHearthWork(world, human, decision))
  if (decision?.type === 'followHint') {
    if (!wasSleeping) followGuide(world, human, decision.sourceId, decision.direction)
    return
  }
  if (!wasSleeping && human.apparitionMemory?.guide?.response === 'noticed') declineGuide(world, human)
  if (decision?.type === 'court') {
    if (!wasSleeping && !bites.some(bite => bite.humanId === human.id && (bite.damage > 0 || bite.intercepted))) {
      beginCourtship(world, human, decision.targetId)
    } else delete human.courtship
    return
  }
  if (decision?.type === 'rally' || decision?.type === 'warnPeer') {
    applyCollectiveDecision(world, human, decision, emit)
    return
  }
  if (decision?.type === 'sleep') {
    human.activity = 'sleeping'
    human.restStartEnergy = human.energy
    human.restStartHealth = human.health
    if (context) human.restStartContext = { ...context }
    if (!wasSleeping) {
      logHuman(human, (human.restKnowledge?.value ?? 0) > 0 ? 'S’endort pour reprendre des forces.' : 'S’endort.')
    }
    return
  }

  if (decision?.type === 'move') {
    const direction = decision.direction
    if (!direction || !Number.isFinite(direction.x) || !Number.isFinite(direction.y) || !moveReasons.has(decision.reason)) return
    const magnitude = Math.hypot(direction.x, direction.y)
    if (!Number.isFinite(magnitude) || magnitude === 0) return
    const step = { x: direction.x / magnitude, y: direction.y / magnitude }
    const outcome: Extract<ActionOutcome, { kind: 'move' }> = { kind: 'move', at: world.elapsedSeconds,
      state: 'refused', direction: step, position: { x: human.x, y: human.y }, distance: 0 }
    human.lastAction = outcome
    if (decision.reason === 'seekMeal') {
      const piece = world.objects?.find(object => object.id === decision.targetId)
      const meal = piece && visibleGroundMeal(world, human, piece, SIGHT_RADIUS)
      if (!meal) return
      const dx = meal.x - human.x, dy = meal.y - human.y
      const range = Math.hypot(dx, dy)
      if ((step.x * dx + step.y * dy) / range < 0.999) return
      human.activity = 'acting'
      human.moveDirection = { x: dx / range, y: dy / range }
      human.moveWaypoint = meal.contact
      outcome.direction = human.moveDirection
      outcome.state = 'walking'
      return
    }
    if (decision.reason === 'approach' && !decision.waypoint && decision.targetId) {
      const source = findVisibleTarget(world, human, decision.targetId, 'approach')
      if (!source) return
      if (!('id' in source) || 'regrowthRemaining' in source) {
        const contact = 'regrowthRemaining' in source && Math.hypot(source.x - human.x, source.y - human.y) > CONTACT_LIMIT.berry
          ? approachContact(human, source, RESOURCES.eatRadius) : !('id' in source) ? source.contact : undefined
        if (!contact) return
        const dx = contact.x - human.x, dy = contact.y - human.y
        const range = Math.hypot(dx, dy)
        if (!(range > 0) || step.x * dx + step.y * dy <= 0) return
        if (!canEnterCave(world, human, contact) || !canEnterHut(world, human, contact)) {
          outcome.state = 'blocked'
          return
        }
        human.activity = 'acting'
        human.moveDirection = { x: dx / range, y: dy / range }
        human.moveWaypoint = { ...contact }
        outcome.direction = human.moveDirection
        outcome.state = 'walking'
        return
      }
    }
    const waypoint = decision.waypoint
    if (waypoint) {
      const illuminated = human.illuminatedAtAge !== undefined
      // Validate the leg, not the motivation. The brain supplies a local step,
      // never authority to bypass sight, range, terrain or occupancy checks.
      if (!Number.isFinite(waypoint.x) || !Number.isFinite(waypoint.y)) return
      const dx = waypoint.x - human.x, dy = waypoint.y - human.y
      const range = Math.hypot(dx, dy)
      if (!(range > 0 && range <= (illuminated ? SIGHT_RADIUS : ordinaryNavigationRadius) + 1) ||
          (step.x * dx + step.y * dy) / range < 0.999) return
      if ((!illuminated && !canSeeAcrossRelief(world, human, waypoint)) ||
          traversableFraction(world, human, waypoint) !== 1 || !canEnterCave(world, human, waypoint) || !canEnterHut(world, human, waypoint)) {
        outcome.state = 'blocked'
        return
      }
    } else if (!walkable(world, human, step)) {
      outcome.state = 'blocked'
      return
    }
    if (decision.reason === 'examineMaterial') {
      const motive = decision.materialSite
      if (!waypoint || !motive || typeof motive.id !== 'string' || !motive.id || !materialKinds.includes(motive.kind)) return
      if (motive.recalled) {
        if (!human.locationSightings?.some(place => place.family === 'material' && place.id === motive.id && place.kind === motive.kind)) return
      } else {
        const material = visibleMaterialSite(world, human, motive.id, motive.kind)
        if (!material || material.inReach) return
      }
      human.moveWaypoint = { ...waypoint }
      human.activity = 'acting'
      human.moveDirection = step
      outcome.materialSite = { id: motive.id, kind: motive.kind }
      outcome.state = 'walking'
      return
    }
    if (decision.reason === 'followPrint') {
      if (!decision.print || !beginTrail(world, human, decision.print)) return
      const mark = human.sensoryMemory?.trial?.mark
      if (!mark || step.x * Math.cos(mark.heading) + step.y * Math.sin(mark.heading) <= 0.35) return
    }
    if (decision.reason === 'seekRefuge') logHuman(human, human.sensoryMemory?.refuge ? 'Retourne vers le foyer allumé où le loup avait hésité.' : 'Essaie un repli vers le foyer grâce au savoir reçu par illumination.')
    if (decision.reason === 'seekClearAir') logHuman(human, 'Quitte son emplacement pour mieux respirer.')
    if (decision.reason === 'seekCookingFire') {
      if (decision.fireCell === undefined || !world.objects?.some(piece => piece.location.kind === 'carried' &&
        piece.location.humanId === human.id && foodStage(piece) === 'raw')) return
      const fire = visibleCookingFire(world, human, SIGHT_RADIUS, decision.fireCell)
      if (!fire || fire.inReach || step.x * (fire.x - human.x) + step.y * (fire.y - human.y) <= 0) return
      human.activity = 'acting'
      human.moveDirection = step
      outcome.state = 'walking'
      return
    }
    if (decision.reason === 'seekHide') {
      if (!decision.targetId) return
      const source = visibleHide(world, human, SIGHT_RADIUS, materialsInReach(world, human, SIGHT_RADIUS), decision.targetId)
      if (human.hide || !source || source.inReach || source.carryBlocked) return
      if (waypoint) {
        human.moveWaypoint = { ...waypoint }
        human.moveDirection = step
      } else {
        const dx = source.x - human.x, dy = source.y - human.y
        if (source.directPathBlocked || step.x * dx + step.y * dy <= 0) return
        const range = Math.hypot(dx, dy)
        human.moveWaypoint = { x: source.x, y: source.y }
        human.moveDirection = { x: dx / range, y: dy / range }
      }
      human.activity = 'acting'
      outcome.direction = human.moveDirection
      outcome.state = 'walking'
      logHuman(human, `Se rapproche pour examiner une peau.${hideMotiveNote(human, decision.purpose)}`)
      return
    }
    const approaching = decision.reason === 'approach' || decision.reason === 'regroup'
    const target = decision.targetId === undefined ? undefined : findVisibleTarget(world, human, decision.targetId, approaching && !waypoint ? 'approach' : undefined)
    if (decision.targetId !== undefined && !target) return
    if (waypoint) human.moveWaypoint = { ...waypoint }
    human.activity = 'acting'
    human.moveDirection = step
    outcome.state = 'walking'
    if (decision.reason === 'avoid' && !waypoint) logHuman(human, target ? `Évite ${nouns[target.kind]}.` : 'S’éloigne d’un danger mémorisé.')
    if (decision.reason === 'startled') logHuman(human, 'S’éloigne de l’endroit qui lui a fait peur.')
    if (decision.reason === 'regroup' && target?.kind === 'human') logHuman(human, `Se replie vers ${target.name}.`)
    if (decision.reason === 'recall' && !waypoint) logHuman(human, 'Retourne vers un lieu mémorisé.')
    if (human.logs.length === 0) logHuman(human, 'Explore les environs.')
    return
  }

  if (decision?.type === 'placeVentilatedWood') {
    return recordWork(human, at, decision, resolveVentilatedWood(world, human, decision.targetId))
  }
  if (decision?.type === 'cutMeat' || decision?.type === 'placeByFire') {
    return recordWork(human, at, decision, resolveMealWork(world, human, decision))
  }
  if (decision?.type === 'eatMeat') {
    const outcome = beginContact(human, at, decision.type, decision.targetId)
    const meal = resolveMeal(world, human, decision)
    if (!meal) return
    noteConsumption(outcome, meal.stage === 'cooked' ? 'cookedMeat' : 'rawMeat', meal.deltaHunger, meal.deltaEnergy)
    const memories = human.mealKnowledge ??= {}
    const previous = memories[meal.stage] ?? unknownRest
    memories[meal.stage] = reinforced(world, human, brain, previous, { action: 'tasteMeat',
      kind: meal.stage === 'cooked' ? 'cookedMeat' : 'rawMeat', position: { x: human.x, y: human.y },
      deltaHunger: meal.deltaHunger, deltaEnergy: meal.deltaEnergy, deltaHealth: 0 }, context)
    if (!previous.confidence) emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
    return
  }
  if (decision?.type === 'manipulate') {
    const outcome = beginManipulation(human, decision.action, world.elapsedSeconds)
    if (decision.purpose === 'warmth' || decision.purpose === 'warmthTrial' || decision.purpose === 'imitation') {
      if (decision.action.gesture !== 'take' && decision.action.gesture !== 'wear') return
      const source = world.objects?.find(object => object.id === decision.action.targetId)
      if (human.hide || !source || !wearableSpecies(source)) return
    }
    const coverBefore = human.shelterTrial && decision.action.gesture === 'drop'
      ? context?.canopyCover ?? coverAt(world, human.x, human.y, human) : 0
    const observed = applyMaterialAction(world, human, decision.action)
    if (!observed) return
    const { message, ...effect } = observed
    outcome.effect = effect
    if (observed.success) recordShelterGesture(world, human, decision.action, coverBefore)
    if (observed.success && observed.gesture === 'drop' && observed.material === 'branch') noteBranchDeposit(world, human, decision.action.targetId)
    if (observed.success && observed.gesture === 'wear') beginWornExposure(world, human)
    const { gesture, material, otherMaterial } = observed
    const previous = human.materialKnowledge?.find(practice => samePractice(practice, observed))
    const changed = observed.massMoved > 0 || observed.abrasionGain > 0 || observed.joined
    const firstTrial = previous?.source !== 'experience'
    const discovery = changed && (firstTrial || previous?.change === 0)
    const knowledge = reinforced(world, human, brain, previous ?? unknownRest, {
      action: 'manipulate', kind: gesture, material, ...(otherMaterial && { otherMaterial }), position: { x: human.x, y: human.y },
      deltaEnergy: -observed.energySpent, deltaHunger: 0, deltaHealth: 0, changed,
    }, context)
    const rate = revisionRate(previous?.confidence ?? 0, human.illuminatedAtAge !== undefined)
    const priorChange = previous?.change ?? 0
    storePractice(human, { gesture, material, ...(otherMaterial && { otherMaterial }), ...knowledge,
      change: priorChange + rate * (Number(changed) - priorChange), source: 'experience' })
    human.activity = 'acting'
    const motive = observed.success && material === 'hide' && (gesture === 'wear' || gesture === 'take')
      ? hideMotiveNote(human, decision.purpose) : ''
    logHuman(human, message + motive, firstTrial || discovery ? world : undefined)
    observeMaterialTrial(world, human, observed, changed)
    if (discovery) emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
    return
  }
  if (decision?.type === 'weave' || decision?.type === 'makeGuard' || decision?.type === 'takeHide' || decision?.type === 'storeBerry' ||
      decision?.type === 'eatStored' || decision?.type === 'discardStored') {
    const outcome = decision.type === 'eatStored' ? beginContact(human, world.elapsedSeconds, decision.type) : undefined
    const previousBerry = human.basket?.berry
    const experience = useTool(world, human, decision, random)
    if (decision.type === 'storeBerry' || decision.type === 'discardStored') {
      if (previousBerry === human.basket?.berry) return recordWork(human, at, decision, refused('unavailable'))
      return recordWork(human, at, decision, { state: 'performed', effect: previousBerry ? 'discarded' : 'stored' })
    }
    if (decision.type !== 'eatStored') {
      if (!experience || !('capacityGained' in experience)) return recordWork(human, at, decision, refused('unavailable'))
      const effect = { weave: 'basketMade', makeGuard: 'guardMade', takeHide: 'hideWorn' } as const
      recordWork(human, at, decision, { state: 'performed', energySpent: -experience.deltaEnergy,
        effect: experience.capacityGained ? effect[decision.type] : 'unsuccessful' })
    }
    if (experience && 'capacityGained' in experience) {
      if (experience.action === 'takeHide' && experience.capacityGained) beginWornExposure(world, human)
      const knowledge = techniqueField[experience.kind]
      human[knowledge] = reinforced(world, human, brain, human[knowledge] ?? unknownRest, experience, context)
      if (experience.capacityGained && human[knowledge].confidence > 0) {
        emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
      }
    } else if (experience) {
      learn(world, human, experience, brain, emit, context)
      // Credit the means of carrying a meal only when this person has actually eaten the stored portion.
      if (experience.action === 'tasteStored') {
        if (outcome && (experience.kind === 'berry_safe' || experience.kind === 'berry_toxic')) {
          noteConsumption(outcome, experience.kind, experience.deltaHunger, experience.deltaEnergy, experience.deltaHealth)
        }
        human.craftKnowledge = reinforced(world, human, brain, human.craftKnowledge ?? unknownRest,
          { ...experience, action: 'useBasket', kind: 'basket' }, context)
      }
    }
    return
  }

  if (decision?.type === 'defend') {
    const predator = findVisibleTarget(world, human, decision.targetId, 'contact')
    if (predator?.kind === 'predator') defendWithImplement(world, human, predator, decision.objectId, random)
    return
  }
  if (decision?.type !== 'interact') return
  const outcome = beginContact(human, world.elapsedSeconds, decision.type, decision.targetId)
  const target = findVisibleTarget(world, human, decision.targetId, 'contact')
  if (!target) return
  if (!('id' in target)) {
    const thirst = human.thirst ?? HYDRATION.initialThirst, health = human.health
    drink(world, human, target, brain, emit, context)
    noteConsumption(outcome, target.kind, 0, 0, human.health - health, (human.thirst ?? thirst) - thirst)
    return
  }
  const beforeHealth = human.health
  const beforeHunger = human.hunger
  const beforeEnergy = human.energy
  const position = { x: target.x, y: target.y }
  if (target.kind === 'berry_safe' || target.kind === 'berry_toxic') {
    if (!consumeBerry(world, human.id, target.id)) return
    const deltaHealth = human.health - beforeHealth
    const deltaHunger = human.hunger - beforeHunger
    const deltaEnergy = human.energy - beforeEnergy
    noteConsumption(outcome, target.kind, deltaHunger, deltaEnergy, deltaHealth)
    const notable = learn(world, human, { kind: target.kind, position, deltaHealth, deltaHunger, deltaEnergy, action: 'taste' }, brain, emit, context)
    const effect = deltaHealth < 0 ? ` et perdu ${amount(-deltaHealth)} points de santé`
      : deltaHunger < 0 ? ` et repris ${amount(-deltaHunger)} points de nutrition` : ''
    const energy = deltaEnergy > 0 ? ` et ${deltaHunger < 0 ? '' : 'repris '}${amount(deltaEnergy)} points d’énergie` : ''
    logHuman(human, `A goûté ${nouns[target.kind]}${effect}${energy}.`, notable ? world : undefined)
  } else if (target.kind === 'prey') {
    if (human.energy < WILDLIFE.huntAttemptEnergy) return
    const caught = tryHuntPrey(world, human, target, random)
    const deltaHunger = human.hunger - beforeHunger
    if (caught) noteConsumption(outcome, 'prey', deltaHunger, human.energy - beforeEnergy, human.health - beforeHealth)
    else outcome.state = 'performed'
    const notable = learn(world, human, { kind: target.kind, position, deltaHealth: human.health - beforeHealth, deltaHunger, deltaEnergy: human.energy - beforeEnergy, action: 'hunt' }, brain, emit, context)
    const effect = deltaHunger < 0 ? ` et repris ${amount(-deltaHunger)} points de nutrition` : ''
    logHuman(human, caught ? `A capturé une proie${effect}.` : 'A tenté de chasser une proie qui lui a échappé.', notable ? world : undefined)
  } else {
    // An actual bite already supplied the outcome for this pair during this tick.
    if (target.kind === 'predator' && bites.some(bite => bite.humanId === human.id && bite.predatorId === target.id && (bite.intercepted || bite.damage > 0))) return
    if (target.kind !== 'human' && target.kind !== 'predator') return
    outcome.state = 'performed'
    const firstObservation = human.knowledge[target.kind].confidence === 0
    const notable = learn(world, human, {
      kind: target.kind, position, deltaHealth: human.health - beforeHealth,
      deltaHunger: human.hunger - beforeHunger, action: 'encounter',
    }, brain, emit, context)
    if (firstObservation) {
      const description = target.kind === 'human' ? `A rencontré ${target.name} sans incident.` : `A approché un ${animalNames[target.species].toLocaleLowerCase('fr-FR')} sans subir de morsure.`
      logHuman(human, description, notable ? world : undefined)
    }
  }
  human.activity = 'acting'
}

/** Wildlife already applied the damage. Attribute each landed bite exactly once at tick resolution. */
export function learnFromBites(world: World, bites: readonly WildlifeBite[], brain: AgentBrain, emit?: WorldEventSink, temperature?: number): void {
  for (const bite of bites) {
    if (!Number.isFinite(bite.damage) || (!bite.intercepted && bite.damage <= 0)) continue
    const human = world.humans.find(candidate => candidate.id === bite.humanId)
    const wolf = world.animals.find(candidate => candidate.id === bite.predatorId && candidate.kind === 'predator')
    if (!human || !wolf) continue
    if (wolf.species === 'wolf') reviseHearthAfterBite(world, human)
    // Neither damage nor interception changes these sensory inputs (health is an outcome, not an input).
    const context = brain.observeOutcome ? senseContext(world, human, temperature) : undefined
    if (bite.intercepted) {
      const field = bite.hideIntercepted ? 'hideKnowledge' : 'guardKnowledge'
      const senses = human.sensoryMemory ??= {}
      senses.impact = { actorId: wolf.id, at: bite.at ?? world.elapsedSeconds }
      human.nextDecisionAt = 0
      const impact: GuardInterception = {
        action: 'intercept', kind: bite.hideIntercepted ? 'hide' : 'barkGuard', intercepted: 1,
        position: bite.victimPosition ?? { x: human.x, y: human.y },
        deltaHealth: 0, deltaHunger: 0,
      }
      human[field] = reinforced(world, human, brain, human[field] ?? unknownRest, impact, context)
      if (bite.hideIntercepted) {
        const worn = human.materialKnowledge?.find(practice => practice.gesture === 'wear' && practice.material === 'hide')
        // The impact already supplied one neural episode. Associate it with wearing only after a personal trial.
        if (worn?.source === 'experience') {
          const learned = reinforced(world, human, brain, worn, impact)
          storePractice(human, { ...worn, ...learned })
        }
      }
      emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
      continue
    }
    learn(world, human, {
      kind: wolf.kind, position: bite.predatorPosition ?? { x: wolf.x, y: wolf.y },
      deltaHealth: -bite.damage, deltaHunger: 0, action: 'bite',
    }, brain, emit, context)
    const source = individualLabel(wolf).toLocaleLowerCase('fr-FR')
    logInjury(world, human, `A subi une morsure du ${source} et perdu ${healthPointsLost(bite.damage)}.`, bite.at)
  }
}

/** Settle a completed sleep interval once, before the brain selects its next action. */
export function learnFromRest(world: World, human: Human, brain: AgentBrain, emit?: WorldEventSink): void {
  const baseline = human.restStartEnergy
  const context = human.restStartContext
  const deltaHealth = human.restingHealthGained ?? 0
  delete human.restingHealthGained
  delete human.restStartEnergy
  delete human.restStartHealth
  delete human.restStartContext
  if (baseline === undefined || human.activity !== 'sleeping' || human.health <= 0 || !world.humans.includes(human)) return
  const deltaEnergy = human.energy - baseline
  if (!Number.isFinite(deltaEnergy)) return
  const previous: Readonly<Knowledge> = human.restKnowledge ?? unknownRest
  human.restKnowledge = reinforced(world, human, brain, previous, {
    kind: 'rest', action: 'rest', deltaHealth, deltaHunger: 0, deltaEnergy,
    position: { x: human.x, y: human.y },
  }, context)
  if (previous.confidence === 0 && human.restKnowledge.confidence > 0) {
    emit?.({ kind: 'discovery', from: { x: human.x, y: human.y }, humanId: human.id })
  }
  if (deltaHealth > 0 && !previous.healthRelief && human.restKnowledge.healthRelief) {
    logHuman(human, 'A senti sa blessure s’améliorer pendant son repos.', world)
  }
  if (previous.confidence === 0 && deltaEnergy > 0 && human.restKnowledge.value > 0 && human.restKnowledge.confidence > 0) {
    logHuman(human, `A découvert que le sommeil lui rend de l’énergie (+${amount(deltaEnergy)} lors de ce repos).`, world)
  }
}
