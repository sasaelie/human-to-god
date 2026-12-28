import { apparitionPerception } from './apparitionExperience'
import { breedAnimals, breedingDue, type AnimalLifeInjuries } from './animalSociety'
import { observeWolfBites, resolveJointDisplays } from './collective'
import type { Animal, DNA, Human, KnowledgeKind, Position, RunningSpeed, SimulationClock, SimulationSpeed, World, WorldEventSink, WorldStats } from '../types/simulation'
import { DECISION_SECONDS, TICK_SECONDS } from './constants'
import { ProjectControl, type StrategyPort } from './illumination/strategy'
import { settleProject, recordProject, projectHints } from './brain/projectMemory'
import { settleSleep } from './brain/sleepLearning'
import { recordRetreat } from './brain/retreat'
import { deliveryEstimates, finishJourney, recordJourney } from './brain/dynaPlanning'
import { canAdjustRoute, recordPassage } from './brain/routeLearning'
import { finishTrace, recordTrace } from './brain/decisionTrace'
import type { AgentBrain } from './brain/AgentBrain'
import { projectCase, closeProjectCase, type ProjectCase, type MeasuredChoice } from './illumination/projectObservation'
import { refreshHuts } from './illumination/huts'
import { updateCanoes } from './illumination/canoes'
import { recordIntention, type Intention } from './illumination/mind'
import { recordOrdinaryExploration } from './ordinaryExploration'
import { describeActionOutcome, describeThought, withActionFeedback } from './brain/describeThought'
import { waterKinds } from './brain/waterKnowledge'
import { recordLocationSightings } from './brain/resourceSightings'
import { workedPiece } from './brain/visibleResources'
import { NeuralLearningBrain } from './brain/NeuralLearningBrain'
import { decayMemories, transmitCulture } from './brain/cognitiveMemory'
import { applyDecision, learnFromBites, learnFromRest, learnFromExposure, perceive, senseContext } from './systems/interactionSystem'
import { updateDisasters } from './disasters'
import { updateApparitions } from './divinePresence'
import { climateOf, COLD_ALERT_C, DRY_AIR_RH, HEAT_ALERT_C, updateSurfaceMoisture } from './climate'
import { updateChemistry } from './chemistry'
import { updateCaveSmoke } from './caveSmoke'
import { weatherTracks } from './tracks'
import { observeHearthEncounters } from './brain/sensoryLearning'
import { updateHearths } from './hearth'
import { updateCooking } from './cooking'
import { refreshCaveResidents } from './caves'
import { beginFireStep } from './fireSystem'
import { noFlameIntervals } from './fireHeat'
import { collectFlameContacts } from './flameContact'
import { travelClock, type BodyPath } from './bodyMotion'
import { LifeStep } from './lifeStep'
import { updateForest } from './forest'
import { recordIslandEvent } from './islandJournal'
import { considerPrayer } from './language'
import { SeededRandom } from './random'
import { updateRemains } from './remains'
import { initializeMaterials, updateMaterialGrowth } from './materials'
import { applyGodPower, type GodCommand, type GodResult } from './godPowers'
import { practicalKinds, readTeachingKnowledge } from './teaching'
import { archivePredationDeaths, moveActingHumans, resolveHumanBirths, settleRecovery, updatePhysiology, type HumanLifeInjuries } from './systems/physiologySystem'
import { PerceptionIndex } from './systems/perceptionIndex'
import { updateResources } from './systems/resourceSystem'
import { islandResources } from './islandResources'
import { resolveWildlifeContacts, updateWildlife, type PendingPredation } from './systems/wildlifeSystem'
import { advanceForage } from './forage'
import { calendarSeconds, nextWorldTick, worldAgeYears } from './time'

const traits = ['speed', 'curiosity', 'caution', 'strength', 'sociability'] as const satisfies readonly (keyof DNA)[]
const knowledgeKinds = ['berry_safe', 'berry_toxic', 'prey', 'predator', 'human'] as const satisfies readonly KnowledgeKind[]

const seasonChanges = {
  spring: 'Le printemps commence.', summer: 'L’été commence.',
  autumn: 'L’automne commence.', winter: 'L’hiver commence.',
} as const
const weatherChanges = { clear: 'Le ciel se dégage.', rain: 'La pluie commence à tomber.', snow: 'La neige commence à tomber.' } as const

// Sampling at absolute half-seconds gives live play and restored worlds the same history.
function recordClimateChange(world: World, previousTime: number): void {
  const halfSecond = Math.floor(calendarSeconds(world.elapsedSeconds) * 2)
  if (halfSecond === Math.floor(calendarSeconds(previousTime) * 2)) return
  const before = climateOf(world, (halfSecond - 1) / 2)
  const after = climateOf(world, halfSecond / 2)
  if (after.season !== before.season) recordIslandEvent(world, 'nature', seasonChanges[after.season])
  if (after.weather !== before.weather) recordIslandEvent(world, 'nature', weatherChanges[after.weather])
  if (before.temperature < HEAT_ALERT_C && after.temperature >= HEAT_ALERT_C) {
    recordIslandEvent(world, 'nature', `Forte chaleur sur l’archipel. L’air atteint ${HEAT_ALERT_C} °C.`)
  }
  if (before.temperature > COLD_ALERT_C && after.temperature <= COLD_ALERT_C) {
    recordIslandEvent(world, 'nature', `Grand froid sur l’archipel. L’air descend à ${COLD_ALERT_C} °C.`)
  }
  if (before.relativeHumidity >= DRY_AIR_RH && after.relativeHumidity < DRY_AIR_RH) {
    recordIslandEvent(world, 'nature', `L’air devient sec. Son humidité passe sous ${DRY_AIR_RH} %.`)
  }
}

export interface LearningOptions {
  trace?: boolean
  curiosity?: boolean
  /** Set to false to reproduce the previous emergency policy, still recording the same attempts. */
  survivalPassages?: boolean
  planning?: boolean
  consolidation?: boolean
}

export class SimulationEngine {
  private remainder = 0
  private multiplier: SimulationSpeed = 1
  private lastRunningSpeed: RunningSpeed = 1
  private readonly random: SeededRandom

  private control?: ProjectControl

  /** Only the actively connected pilot can request a strategic choice, never a saved game. */
  connectStrategy(id: string, port: StrategyPort): () => void {
    if (this.control || !this.world.humans.some(p => p.id === id && p.illuminatedAtAge !== undefined && p.health > 0)) {
      throw new Error('Cet humain ne peut pas être piloté.')
    }
    const session = this.control = new ProjectControl(id, port)
    return () => {
      session.stop()
      if (this.control === session) delete this.control
    }
  }

  /** A player may install the model while paused. Prepare one question from the
   * current perception only. No ticks, random draws, plans or actions are committed. */
  prepareStrategy(): void {
    const control = this.control
    if (!control || this.speed !== 0) return
    const person = this.world.humans.find(p => p.id === control.id && p.illuminatedAtAge !== undefined && p.health > 0)
    if (!person) return
    const view = { ...perceive(this.world, person), compareProjects: true as const, strategy: {} }
    const brain = new NeuralLearningBrain()
    let plan: Intention | undefined
    const decision = brain.decide(view, new SeededRandom(this.random.state).next, value => { plan = value })
    control.offer(person, view, decision, plan)
  }

  private observer?: { id: string; pending?: ProjectCase; receive: (result: MeasuredChoice) => void }

  /** A single observer, bound to this run. No answer is ever requested from it. */
  observeProjects(id: string, receive: (result: MeasuredChoice) => void): () => void {
    const eligible = this.world.humans.some(p => p.id === id && p.illuminatedAtAge !== undefined && p.health > 0)
    if (!eligible) return () => {}
    const listener = { id, receive }
    this.observer = listener
    return () => { if (this.observer === listener) delete this.observer }
  }

  private readonly listeners = new Set<WorldEventSink>()
  private readonly publish: WorldEventSink = event => {
    for (const listener of this.listeners) listener(event)
  }

  subscribeEvents(listener: WorldEventSink): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Divine actions are immediate, including while the simulation clock is paused. */
  usePower(command: GodCommand): GodResult {
    const result = applyGodPower(this.world, command, this.random.next)
    this.world.randomState = this.random.state
    if (result.ok && command.power !== 'inspect') {
      refreshCaveResidents(this.world)
      const individualId = result.animalId ?? result.plantId
      const subject = result.humanId ?? result.event?.humanId ?? (individualId ? { individualId } : undefined)
      recordIslandEvent(this.world, 'divine', result.message, subject)
    }
    if (result.event) this.publish(result.event)
    return result
  }

  constructor(
    readonly world: World,
    private readonly brain: AgentBrain = new NeuralLearningBrain(),
    clock?: SimulationClock,
    private readonly learning: Readonly<LearningOptions> = {},
  ) {
    this.random = new SeededRandom(world.randomState)
    if (clock) {
      this.multiplier = clock.speed
      this.lastRunningSpeed = clock.speed || clock.resumeSpeed || 1
      this.remainder = clock.remainder
    }
  }

  get clock(): SimulationClock {
    if (this.multiplier === 0 && this.lastRunningSpeed !== 1) {
      return { speed: 0, resumeSpeed: this.lastRunningSpeed, remainder: this.remainder }
    }
    return { speed: this.multiplier, remainder: this.remainder }
  }

  get speed(): SimulationSpeed {
    return this.multiplier
  }

  get resumeSpeed(): RunningSpeed {
    return this.lastRunningSpeed
  }

  setSpeed(speed: SimulationSpeed): void {
    this.multiplier = speed
    if (speed > 1) this.control?.invalidate()
    if (speed !== 0) this.lastRunningSpeed = speed
  }

  /** Advance by real seconds. The caller owns the clock and background-tab policy. */
  advance(realSeconds: number): number {
    if (!Number.isFinite(realSeconds) || realSeconds <= 0 || this.multiplier === 0) return 0
    const available = this.remainder + realSeconds * this.multiplier
    // A small tolerance keeps fractional frames (e.g. 1/60 s) on the same tick schedule.
    const ticks = Math.floor(available / TICK_SECONDS + 1e-9)
    if (!Number.isSafeInteger(ticks)) throw new RangeError('Durée de simulation trop grande.')
    this.remainder = Math.max(0, available - ticks * TICK_SECONDS)
    const emit = this.listeners.size > 0 ? this.publish : undefined
    for (let i = 0; i < ticks; i++) {
      // The census uses losses actually sustained during this interval, whatever their source.
      const healthAtStart = breedingDue(this.world, TICK_SECONDS)
        ? new Map(this.world.animals.map(animal => [animal, animal.health ?? 100])) : undefined
      if (!this.world.objects || this.world.materialStockPending) initializeMaterials(this.world)
      const climate = climateOf(this.world)
      updateRemains(this.world, TICK_SECONDS, climate.temperature)
      updateSurfaceMoisture(this.world, climate, TICK_SECONDS)
      weatherTracks(this.world, climate, TICK_SECONDS)
      updateResources(this.world, TICK_SECONDS)
      updateForest(this.world, TICK_SECONDS, emit)
      updateMaterialGrowth(this.world, TICK_SECONDS)
      const tips = updateHearths(this.world, TICK_SECONDS)
      const fire = beginFireStep(this.world, TICK_SECONDS, this.random.next, tips)
      const heat = fire?.cells ?? noFlameIntervals
      updateCaveSmoke(this.world, TICK_SECONDS, climate, fire ?? null, true)
      updateCooking(this.world, TICK_SECONDS, heat)
      updateChemistry(this.world, TICK_SECONDS, climate, heat)
      let disturbedAnimals: Set<Animal> | undefined
      const predation: PendingPredation[] = []
      const animalLife = new Map<Animal, AnimalLifeInjuries>()
      updateWildlife(this.world, TICK_SECONDS, this.random.next, emit, climate, disturbed => {
        disturbedAnimals = disturbed
      }, predation, fire ?? null, animalLife)
      const bites = predation.length ? resolveWildlifeContacts(this.world, TICK_SECONDS, predation, this.random.next, { phase: 'start' }) : []
      if (bites.length) {
        learnFromBites(this.world, bites, this.brain, emit, climate.temperature)
        observeWolfBites(this.world, bites, this.brain, emit)
      }
      const endOfTick = nextWorldTick(this.world.elapsedSeconds)
      advanceForage(this.world, endOfTick)
      refreshCaveResidents(this.world)
      observeHearthEncounters(this.world)
      let displayRequested = false
      let perceptionIndex: PerceptionIndex | undefined
      for (const human of this.world.humans) {
        if (human.health <= 0) continue
        decayMemories(human, TICK_SECONDS)
        if (this.world.elapsedSeconds + 1e-9 < (human.nextDecisionAt ?? 0)) continue
        const observer = this.observer?.id === human.id && human.illuminatedAtAge !== undefined ? this.observer : undefined
        if (observer?.pending) {
          const outcome = closeProjectCase(observer.pending, human.lastAction)
          delete observer.pending
          // Even a broken experiment must not halt or modify the simulation.
          try { observer.receive(outcome) } catch { if (this.observer === observer) delete this.observer }
        }
        finishTrace(human)
        learnFromRest(this.world, human, this.brain, emit)
        considerPrayer(this.world, human)
        const context = senseContext(this.world, human, climate.temperature)
        learnFromExposure(this.world, human, this.brain, context, emit)
        if (this.world.humans.length >= 24) perceptionIndex ??= new PerceptionIndex(this.world)
        const signs = apparitionPerception(this.world, human, true) ?? null
        const observed = perceive(this.world, human, context, perceptionIndex, signs)
        if (human.projectMemory) settleProject(human, observed.time, observed)
        const control = this.control?.id === human.id && this.speed === 1 && observed.illuminated ? this.control : undefined
        const estimates = this.learning.planning === false ? undefined : finishJourney(human, observed, this.world.width)
        const deliveries = this.learning.planning === false ? undefined : deliveryEstimates(human, observed, this.world.width)
        const compare = observed.illuminated
        const hidePassages = observed.passageCounts && (this.learning.curiosity === false ||
          (this.learning.survivalPassages === false && !canAdjustRoute(observed)))
        const view = compare || estimates || deliveries || hidePassages
          ? { ...observed, ...(compare && { compareProjects: true as const }),
              ...(control && { strategy: { preference: control.preference(observed) } }),
              routeEstimates: estimates, deliveryEstimates: deliveries,
              passageCounts: hidePassages ? undefined : observed.passageCounts }
          : observed
        let intention: Intention | undefined
        const decision = this.brain.decide(view, this.random.next, value => { intention = value })
        if (observer && intention?.comparison && !intention.interrupted && !intention.survival &&
            intention.pursuit === intention.comparison[0].pursuit && decision.type === intention.comparison[0].action) {
          observer.pending = projectCase(view, intention.comparison)
        }
        if (decision.type === 'rally') displayRequested = true
        const explanation = describeThought(view, decision, intention?.thought)
        human.thought = { at: this.world.elapsedSeconds, text: explanation }
        human.nextDecisionAt = this.world.elapsedSeconds + DECISION_SECONDS
        recordRetreat(human, view, decision)
        applyDecision(this.world, human, decision, this.brain, this.random.next, bites, emit, context)
        human.thought.text = withActionFeedback(explanation, describeActionOutcome(human.lastAction))
        if (this.learning.planning !== false) recordJourney(human, view, decision, this.world.width)
        if (this.learning.curiosity !== false) recordPassage(human, view, decision)
        if (this.learning.trace !== false) recordTrace(human, view, decision, explanation, intention)
        if (observer?.pending) {
          const lessons = projectHints(human, observer.pending.question.options)
          if (lessons.length) observer.pending.question.memories = lessons.map(item => ({ ...item }))
        }
        control?.offer(human, view, decision, intention)
        if (view.illuminated) recordProject(human, view, decision, intention)
        recordIntention(human, view, decision, intention, explanation)
        recordOrdinaryExploration(human, view, decision, intention?.ordinarySurvey)
        recordLocationSightings(human, view, workedPiece(this.world, human, view))
      }
      if (displayRequested) resolveJointDisplays(this.world, this.brain, this.random.next, emit)
      transmitCulture(this.world, this.random.next, emit)
      const humanStarts = fire || predation.length
        ? new Map(this.world.humans.map(human => [human, { x: human.x, y: human.y }])) : undefined
      let canoeStarts: Map<string, Position> | undefined
      if (!humanStarts) for (const canoe of this.world.canoes ?? []) {
        if (canoe.pilotId) (canoeStarts ??= new Map()).set(canoe.pilotId, { x: canoe.x, y: canoe.y })
      }
      updateCanoes(this.world, TICK_SECONDS)
      const lifeStep = new LifeStep(this.world, TICK_SECONDS)
      const walkingSeconds = humanStarts && moveActingHumans(this.world, TICK_SECONDS)
      const flames = fire && collectFlameContacts(this.world, fire, walkingSeconds)
      const paths = humanStarts && new Map<Human, BodyPath>()
      const exposed = flames && new Set<Human>()
      if (paths && humanStarts) for (const [human, from] of humanStarts) {
        paths.set(human, { from, to: { x: human.x, y: human.y }, clock: travelClock(TICK_SECONDS, human, walkingSeconds) })
        if (flames?.has(human)) exposed?.add(human)
      }
      const humanLife = new Map<Human, HumanLifeInjuries>()
      updatePhysiology(this.world, TICK_SECONDS, this.random.next, climate, bites, walkingSeconds && { walkingSeconds, exposed },
        fire ?? null, humanLife, canoeStarts)
      for (const [human, life] of humanLife) {
        const path = life.path ?? paths?.get(human)
        if (path) lifeStep.add(human, life, path, flames?.get(human))
      }
      for (const [animal, life] of animalLife) {
        const contact = flames?.get(animal)
        if (contact) lifeStep.add(animal, life, contact.path, contact)
        else lifeStep.add(animal, life, { from: life.from, to: { x: animal.x, y: animal.y }, clock: travelClock(TICK_SECONDS) })
      }
      const later = predation.length ? resolveWildlifeContacts(this.world, TICK_SECONDS, predation, this.random.next, {
        humanPaths: paths, phase: 'movement', settle: (body, after) => lifeStep.settle(body, after),
      }) : []
      if (later.length) {
        learnFromBites(this.world, later, this.brain, emit, climate.temperature)
        observeWolfBites(this.world, later, this.brain, emit, paths)
        archivePredationDeaths(this.world, later, humanLife)
      }
      settleRecovery(humanLife, later)
      lifeStep.finish()
      updateDisasters(this.world, TICK_SECONDS, emit)
      if (disturbedAnimals && healthAtStart) {
        for (const [animal, before] of healthAtStart) {
          if ((animal.health ?? 100) < before) disturbedAnimals.add(animal)
        }
      }
      const before = this.world.elapsedSeconds
      this.world.elapsedSeconds = endOfTick
      if (this.learning.consolidation !== false) for (const human of this.world.humans) {
        if (human.activity === 'sleeping' || human.consolidation?.session || human.consolidation?.nap?.active) {
          settleSleep(human, before, endOfTick, this.brain, this.learning.planning !== false)
        }
      }
      refreshHuts(this.world, TICK_SECONDS, heat)
      resolveHumanBirths(this.world, this.random.next)
      if (disturbedAnimals) breedAnimals(this.world, disturbedAnimals, this.world.elapsedSeconds)
      updateApparitions(this.world)
      recordClimateChange(this.world, before)
    }
    this.world.randomState = this.random.state
    return ticks
  }

  /** Summarize the living population on request; this keeps aggregation out of the tick. */
  getStats(): WorldStats {
    const { humans, animals, maxGeneration } = this.world
    const stocks = islandResources(this.world)
    const totals: DNA = { speed: 0, curiosity: 0, caution: 0, strength: 0, sociability: 0 }
    const knowledgeHolders = { berry_safe: 0, berry_toxic: 0, prey: 0, predator: 0, human: 0 }
    const waterHolders = { fresh_water: 0, salt_water: 0 }
    const practicalHolders = { rest: 0, basket: 0, barkGuard: 0, hide: 0 }
    let population = 0
    for (const human of humans) {
      if (human.health <= 0) continue
      population++
      for (const kind of waterKinds) {
        if ((human.waterKnowledge?.[kind].confidence ?? 0) > 0) waterHolders[kind]++
      }
      for (const kind of practicalKinds) {
        if (readTeachingKnowledge(human, kind).confidence > 0) practicalHolders[kind]++
      }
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
      ageYears: worldAgeYears(this.world.elapsedSeconds, this.world.calendar),
      islandResources: stocks,
      population,
      prey,
      predators: animals.length - prey,
      ripePlants: stocks.reduce((total, island) => total + island.safeBerries + island.toxicBerries, 0),
      maxGeneration,
      meanDNA: population ? totals : null,
      knowledgeHolders,
      waterHolders,
      practicalHolders,
    }
  }
}
