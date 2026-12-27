import type { LocationSighting, ResourceSighting } from '../engine/brain/resourceSightings'
import type { IlluminationMind } from '../engine/illumination/mind'
import type { ActionOutcome } from '../engine/actionOutcome'
import type { AnimalTrack } from './tracks'
import type { SensoryMemory } from './sensoryMemory'
import type { ApparitionMemory } from './apparitionMemory'
import type { Cooperation } from './cooperation'
import type { NeuralContext, NeuralMemory, SleepMemory } from './neural'
import type { BrinePool } from './chemistry'
import type { ImplementPractice, MaterialObject } from './materials'
import type { ShelterLesson, ShelterTrial } from './shelterMemory'
import type { MaterialPractice } from './materialPractice'

/** Positions use tile units. A tile at column x and row y has its centre at (x + .5, y + .5). */
export interface Position {
  x: number
  y: number
}

export type Biome = 'deep_water' | 'shallow_water' | 'sand' | 'grass' | 'forest' | 'rock'
export type IslandId = 'main' | 'northwest' | 'southeast'

export interface Island extends Position {
  id: IslandId
  name: string
}

export type FreshwaterFeature = 'spring' | 'lake' | 'river'
export type WaterKind = 'fresh_water' | 'salt_water'

export interface Tile {
  freshwater?: FreshwaterFeature
  biome: Biome
  /** Signed relief from -1 (ocean floor) through 0 (shoreline) to 1 (summit). */
  elevation: number
  island: IslandId | null
}

export interface DNA {
  speed: number
  curiosity: number
  caution: number
  strength: number
  sociability: number
}

export type BerryKind = 'berry_safe' | 'berry_toxic'
export type AnimalKind = 'prey' | 'predator'
export const preySpecies = ['rabbit', 'deer', 'ibex', 'beaver'] as const
export const predatorSpecies = ['wolf', 'fox'] as const
export const animalSpecies = [...preySpecies, ...predatorSpecies] as const
export type PreySpecies = typeof preySpecies[number]
export type PredatorSpecies = typeof predatorSpecies[number]
export type AnimalSpecies = typeof animalSpecies[number]
export function isPreySpecies(value: unknown): value is PreySpecies {
  return preySpecies.some(species => species === value)
}
export function isPredatorSpecies(value: unknown): value is PredatorSpecies {
  return predatorSpecies.some(species => species === value)
}
export function isAnimalSpecies(value: unknown): value is AnimalSpecies {
  return isPreySpecies(value) || isPredatorSpecies(value)
}
export type KnowledgeKind = BerryKind | AnimalKind | 'human'
export type PracticalKind = 'rest' | 'basket' | 'barkGuard' | 'hide'

export const measuredKnowledgeFields = ['hungerRelief', 'thirstRelief', 'energyRelief', 'healthRelief', 'fluency'] as const

export interface Knowledge {
  value: number
  confidence: number
  /** Relative relief measured in firsthand trials, or reported in testimony. Older saves only store value. */
  hungerRelief?: number
  thirstRelief?: number
  energyRelief?: number
  healthRelief?: number
  /** Success at producing a tool is independent of its later usefulness. */
  fluency?: number
}

export type WordConcept = 'water' | 'food' | 'pain' | 'rest' | 'person' | 'cold' | 'heat'
export interface WordAssociation {
  word: string
  concept: WordConcept
  confidence: number
  source: 'invented' | 'heard' | 'taught'
  playerWord: boolean
}

export interface HumanLanguage {
  words: WordAssociation[]
  taughtByPlayer?: true
  lastUse?: { at: number; concept: WordConcept; x: number; y: number }
  nextSpeechAt?: number
  prayer?: { at: number; word: string; concept: WordConcept; understood: boolean; reply?: string }
}

export interface SpatialMemory extends Position {
  kind: 'food' | 'danger' | 'water' | 'ingestionRisk' | 'coldRelief' | 'coldStress' | 'heatRelief' | 'heatStress'
  /** People's reports are distinguishable from the observer's own experience and older memories. */
  source?: 'reported'
  /** Identifies what was consumed here when the memory records an adverse ingestion. */
  consumedKind?: BerryKind | WaterKind
  timestamp: number
  /** Air temperature felt at this location when thermal evidence was formed. */
  observedAir?: number
  /** Learned reliability for a bodily change. Strength also incorporates forgetting over time. */
  thermalConfidence?: number
  strength: number
}

interface Entity extends Position {
  id: string
}

export interface Human extends Entity {
  /** Missing in worlds saved before 0.13; humanSex resolves a stable value for these residents. */
  sex?: 'male' | 'female'
  smokeLoad?: number
  sensoryMemory?: SensoryMemory
  apparitionMemory?: ApparitionMemory
  kind: 'human'
  name: string
  /** Set by the lethal action, until physiology removes the person at the end of the tick. */
  fatalInjury?: string
  healthHistory?: import('./damage').HealthHistory
  age: number
  /** Chronological age at the first Illumination, including zero for an illuminated newborn. */
  illuminatedAtAge?: number
  illuminationMind?: IlluminationMind
  health: number
  hunger: number
  thirst?: number
  /** Sleep pressure from 0 to 100. Absent in older worlds and initially zero. */
  sleepDebt?: number
  /** Moisture on the body from 0 (dry) to 100 (soaked); missing in older worlds. */
  wetness?: number
  courtshipAttempt?: { targetId: string; startedAt: number; retryAt?: number }
  courtship?: { targetId: string; at: number; healthAtChoice: number }
  /** A game index of body strain, from severe cold (-100) through comfort (0) to severe heat (+100). */
  thermalLoad?: number
  /** Last bodily sensation used to compare successive decision intervals. */
  previousThermalLoad?: number
  waterKnowledge?: Record<WaterKind, Knowledge>
  energy: number
  dna: DNA
  generation: number
  parentIds: [string, string] | null
  knowledge: Record<KnowledgeKind, Knowledge>
  /** Individual outcome predictions. Ignorant founders and newborns have no trained model. */
  neuralMemory?: NeuralMemory
  consolidation?: SleepMemory
  materialKnowledge?: MaterialPractice[]
  implementMemory?: ImplementPractice[]
  shelterTrial?: ShelterTrial
  shelterLesson?: ShelterLesson
  /** Latest intention and any direct feedback already available from its execution. */
  thought?: { at: number; text: string }
  lastAction?: ActionOutcome
  planning?: import('../engine/brain/dynaPlanning').PlanningMemory
  projectMemory?: import('../engine/brain/projectMemory').ProjectMemory
  passages?: import('../engine/brain/routeLearning').Passage[]
  decisionTrail?: import('../engine/brain/decisionTrace').DecisionTrace[]
  exploration?: import('../engine/ordinaryExploration').OrdinaryExploration
  cooperation?: Cooperation
  retreat?: import('../engine/brain/retreat').RetreatTrial
  language?: HumanLanguage
  belief?: { confidence: number; source: 'revelation' | 'testimony'; fromId?: string; fromName?: string }
  resourceSightings?: ResourceSighting[]
  locationSightings?: LocationSighting[]
  spatialMemory: SpatialMemory[]
  refuges?: import('../engine/brain/refugeMemory').RefugeMemory[]
  logs: string[]
  /** Simulated timestamps. Newborns start with no pending decision or social cooldown. */
  nextDecisionAt?: number
  nextSocialAt?: number
  basket?: { berry?: BerryKind }
  hide?: Animal['species']
  hideKnowledge?: Knowledge
  /** Felt relief from wearing a hide in the cold, independent of harvesting skill. */
  hideWarmth?: Knowledge
  wornTrial?: Position & {
    at: number
    hide: AnimalSpecies
    initialLoad: number
    uncoveredLoad: number
    weather: 'clear' | 'rain' | 'snow'
    ambientExchange?: number
    learned?: true
  }
  craftKnowledge?: Knowledge
  barkGuard?: boolean
  guardKnowledge?: Knowledge
  /** Learned from the energy change during an actual rest decision. */
  sawMeatCook?: true
  mealKnowledge?: Partial<Record<'raw' | 'cooked', Knowledge>>
  restKnowledge?: Knowledge
  restStartEnergy?: number
  restStartHealth?: number
  restingHealthGained?: number
  restStartContext?: NeuralContext
  /** The brain supplies the intent; physiology resolves effort, motion and sleep. */
  activity?: 'idle' | 'acting' | 'sleeping'
  moveDirection?: Position
  moveWaypoint?: Position
  reproductionCooldown: number
  slowRemaining: number
}

export interface AnimalMotion {
  heading: number
  wanderRemaining: number
  biteCooldown: number
}

export type Animal = Entity & {
  /** Last wolf scent that interrupted this deer's grazing. */
  scentWatch?: { at: number; strength: number }
  smokeLoad?: number
  fireInjury?: { at: number; strength: number; spot?: Position }
  fireEncounter?: Position & {
    at: number
    cueId: string
    source: 'hearth' | 'wildfire' | 'torch'
    reaction: 'hesitate' | 'circle' | 'retreat'
    towardHumanId?: string
  }
  hunger?: number
  thirst?: number
  energy?: number
  thermalLoad?: number
  bodyActivity?: 'drinking' | 'resting' | 'sheltering'
  /** An untouched animal has full health. */
  health?: number
  motion?: AnimalMotion
  /** Years. Founders without recorded ages start at their species' age of maturity. */
  age?: number
  parentIds?: [string, string] | null
  generation?: number
  reproductionCooldown?: number
  breedingReserve?: number
  /** Absolute simulated times for the next call and the expiry of a received signal. */
  nextSignalAt?: number
  signal?: { kind: 'alarm' | 'hunt'; fromId: string; x: number; y: number; until: number }
  logs?: string[]
} & (
  | { kind: 'prey'; species: PreySpecies }
  | { kind: 'predator'; species: PredatorSpecies }
)

export interface Remains extends Position {
  sourceId: string
  species: 'human' | Animal['species']
  name?: string
  meatTaken?: boolean
  hideTaken?: boolean
  bonesTaken?: number
  /** Progress from death (0) to finished decomposition (1). */
  decay: number
}

export interface Resource extends Entity {
  /** Kilograms of harvestable stem fibre remaining after the first cut. */
  fiberReserveKg?: number
  kind: BerryKind
  parentIds?: [string, string] | null
  generation?: number
  /** Simulated germination time, retained after sprouting to distinguish seedlings from harvested adults. */
  germinatesAt?: number
  pollination?: { partnerId: string; at: number }
  stressSignal?: { fromId: string; at: number }
  /** Simulation seconds left until the berries can be harvested again. */
  regrowthRemaining: number
}

export type GodPower =
  | 'inspect'
  | 'move_object'
  | 'spawn_human'
  | 'spawn_prey'
  | 'spawn_predator'
  | 'spawn_food'
  | 'spawn_tree'
  | 'spawn_spring'
  | 'smite'
  | 'asteroid'
  | 'tsunami'
  | 'spawn_dread'
  | 'spawn_angel'
  | 'teach'
  | 'illuminate'
  | 'weather'

/** Snapshot of a physical or cultural event; renderers decide how long to display it. */
export interface WorldEvent {
  kind: 'discovery' | 'transmission' | 'danger' | 'teaching' | 'lightning' | 'impact' | 'tsunami'
  charge?: number
  from: Position
  to?: Position
  humanId?: string
}

export type WorldEventSink = (event: WorldEvent) => void

export const simulationSpeeds = [0, 1, 3, 10, 50] as const
export type SimulationSpeed = typeof simulationSpeeds[number]
export type RunningSpeed = Exclude<SimulationSpeed, 0>

export interface SimulationClock {
  speed: SimulationSpeed
  /** Previous running speed in a paused save. Older paused saves resume at ×1. */
  resumeSpeed?: RunningSpeed
  /** Simulated seconds accumulated towards the next fixed tick. */
  remainder: number
}

export type WeatherControl = 'natural' | 'wet' | 'dry'

export interface FireCell {
  hearth?: true
  cell: number
  intensity: number
  fuel: number
}

export interface IslandJournalEntry {
  at: number
  category: 'nature' | 'human' | 'divine'
  message: string
  individualId?: string
  humanId?: string
  newbornId?: string
  prayer?: boolean
}

export interface FamilyRecord {
  readonly id: string
  readonly label: string
  readonly species: 'human' | Animal['species'] | BerryKind | TreeSpecies
  readonly parentIds: readonly [string, string] | null
  readonly generation: number
  /** Recorded deaths retain their cause and final journal. Some older animals have no recorded age. */
  readonly death?: {
    readonly cause: string
    readonly healthHistory?: import('./damage').HealthHistory
    readonly at: number
    readonly age?: number
    readonly logs: readonly string[]
    readonly decisions?: readonly string[]
  }
}

export const treeSpeciesKinds = ['oak', 'alder', 'pine'] as const
export const treeSizes = ['sapling', 'adult', 'giant'] as const
export type TreeSpecies = typeof treeSpeciesKinds[number]
export type TreeSize = typeof treeSizes[number]

export interface PlantedTree extends Position {
  id: string
  species: TreeSpecies
  size: TreeSize
  plantedAt: number
  stoppedAt?: number
}

export interface TreeHarvest {
  treeId: string
  at: number
  /** Accessible wood still missing immediately after this harvest, in kilograms. */
  removedKg: number
}

export interface TreeWoodcut {
  treeId: string
  progress: number
  /** Recoverable wood on the island's scale. Crown stock joins the trunk only when it falls. */
  totalKg: number
  remainingKg: number
  fallenAt?: number
}

export interface ForestRecruit extends Position {
  id: string
  species: TreeSpecies
  generation: number
  parentIds: [string, string]
  bornAt: number
  stoppedAt?: number
}

export interface ForagePatch {
  cell: number
  remaining: number
  at: number
}

export interface DivineApparition extends Position {
  id: string
  kind: 'dread' | 'angel'
  appearedAt: number
  expiresAt: number
  destination?: Position
}

export interface FallingAsteroid extends Position { charge: number; startedAt: number }
export interface ImpactCrater extends Position { radius: number; depth: number }
export interface TsunamiWave extends FallingAsteroid {
  step: number
  front: number[]
  visited: number[]
}

export interface WaveGroundCell {
  cell: number
  soilMoisture: number
  snowCm: number
}

export interface NewWorldChoice { seed: number; day: number }

export interface WorldCalendar {
  version: 2
  /** One-based day of the first spring-to-winter cycle. Absent in older worlds. */
  startDay?: number
  /** Last instant (engine seconds) on the older 50-second year. Zero for new worlds. */
  legacyUntil: number
}

export interface World {
  huts?: import('../engine/illumination/huts').Hut[]
  canoes?: import('../engine/illumination/canoes').Canoe[]
  calendar?: WorldCalendar
  caveResidents?: Partial<Record<IslandId, string[]>>
  caveSmoke?: Partial<Record<IslandId, number>>
  wolfScents?: (Position & { at: number; strength: number })[]
  tracks?: AnimalTrack[]
  fireStonesSeeded?: true
  /** Local departures from background climate after seawater crosses dry land. */
  waveGround?: { cells: WaveGroundCell[]; elapsed: number }
  apparitions?: DivineApparition[]
  nextApparitionId?: number
  fallingAsteroids?: FallingAsteroid[]
  craters?: ImpactCrater[]
  tsunamis?: TsunamiWave[]
  foragePatches?: ForagePatch[]
  brinePools?: BrinePool[]
  /** Mass of volatile matter released by heated wood, in kilograms. */
  emittedMatterKg?: number
  objects?: MaterialObject[]
  /** An early intervention created an object before a legacy world received its natural material stock. */
  materialStockPending?: true
  nextObjectId?: number
  wordbook?: { word: string; concept: WordConcept }[]
  /** Founding trees are reconstructed from the terrain and seed. */
  forestRecruits?: ForestRecruit[]
  /** Stable positions of wild founder pines on maps generated with this species. */
  nativePines?: (Position & { stoppedAt?: number })[]
  plantedTrees?: PlantedTree[]
  treeHarvests?: TreeHarvest[]
  woodcuts?: TreeWoodcut[]
  forestPollen?: { fromId: string; toId: string; at: number }[]
  forestStress?: { fromId: string; toId: string; at: number }[]
  familyArchive?: FamilyRecord[]
  weatherControl?: WeatherControl
  /** Compressed climatic zones: three altitude bands each in open terrain and forest. */
  groundClimate?: { snowCm: number[]; soilMoisture: number[] }
  /** Mean surface wetness, from dry (0) to saturated (1). */
  surfaceMoisture?: number
  fires?: FireCell[]
  burnScars?: number[]
  burnRevision?: number
  journal?: IslandJournalEntry[]
  seed: number
  width: number
  height: number
  /** Row-major terrain, addressed as tiles[y * width + x]. */
  tiles: Tile[]
  /** Incremented after an edit to inland water on this terrain. */
  hydrologyVersion?: number
  islands: Island[]
  humans: Human[]
  animals: Animal[]
  remains?: Remains[]
  resources: Resource[]
  maxGeneration: number
  nextHumanId: number
  nextAnimalId?: number
  nextResourceId?: number
  randomState: number
  elapsedSeconds: number
}

export interface IslandResourceStats {
  id: IslandId
  name: string
  springs: number
  safeBerries: number
  toxicBerries: number
  branches: number
  fibres: number
  fireStones: number
}

export interface WorldStats {
  islandResources: IslandResourceStats[]
  ageYears: number
  population: number
  prey: number
  predators: number
  ripePlants: number
  maxGeneration: number
  meanDNA: DNA | null
  /** Number of living humans with nonzero confidence about each kind. */
  knowledgeHolders: Record<KnowledgeKind, number>
  waterHolders?: Record<WaterKind, number>
  practicalHolders?: Record<PracticalKind, number>
}
