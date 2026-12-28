import type { LocationObservation, LocationSighting, ResourceSighting } from './resourceSightings'
import type { IlluminationMind, ReportIntention } from '../illumination/mind'
import type { IlluminationNavigation } from '../illumination/routes'
import type { ProjectPerception } from '../illumination/projects'
import type { MeetingOpportunity } from '../humanCourtship'
import type { MealAction, MealPerception } from '../cooking'
import type { ApparitionMemory } from '../../types/apparitionMemory'
import type { Cooperation } from '../../types/cooperation'
import type { AnimalSpecies, BerryKind, DNA, Knowledge, KnowledgeKind, Position, SpatialMemory, WaterKind } from '../../types/simulation'
import type { NeuralContext, NeuralMemory, ThermalExperienceKind } from '../../types/neural'
import type { CraftedImplementKind, MaterialAction, MaterialKind, MaterialOpportunity } from '../../types/materials'
import type { ImplementPerception } from '../huntingEquipment'
import type { MaterialPractice } from '../../types/materialPractice'
import type { ActionOutcome } from '../actionOutcome'
import type { DeliveryEstimate, DeliveryTarget } from './deliveries'

/** A percept identifies an entity so consequences can later be attributed to its kind. */
export interface PerceivedEntity extends Readonly<Position> {
  readonly id: string
  readonly kind: KnowledgeKind | WaterKind
  readonly species?: AnimalSpecies
  readonly kin?: 'child' | 'parent' | 'sibling'
  readonly label?: string
  readonly motionHeading?: number
  /** Recency of an impact that destroyed the observer's own protection. */
  readonly impact?: number
  readonly rallyFor?: string
  readonly rallySupport?: { readonly leaderId: string; readonly predatorId: string }
  readonly sleeping?: boolean
  readonly inReach: boolean
  /** A visible barrier prevents a direct approach. No route around it has been inferred. */
  readonly directPathBlocked?: true
  /** Visible access to a provision, within reach for a later interaction. */
  readonly contact?: Readonly<Position>
  /** Measured at this observation; hand-built perceptions may supply only coordinates. */
  readonly distance?: number
}

export interface VisibleHide extends Readonly<Position> {
  readonly id: string
  readonly kind: 'remains' | 'ground' | 'held'
  readonly inReach: boolean
  /** Weight or occupied hands prevent lifting this source, even at arm’s length. */
  readonly carryBlocked?: true
  readonly directPathBlocked?: true
}
export type HideMotive = 'warmth' | 'warmthTrial' | 'imitation'

/** Local, detached observations. No world reference, physical effects or hidden targets. */
export interface AgentPerception extends Readonly<Position> {
  readonly woodcutting?: import('../woodcutting').WoodcuttingView
  readonly workshop?: import('../illumination/implements').WorkshopView
  readonly huts?: import('../illumination/huts').HutPerception
  readonly canoe?: import('../illumination/canoes').CanoePerception
  readonly campCooking?: import('../illumination/campCooking').CampCookingView
  readonly socialLife?: import('../illumination/socialLife').SocialPerception
  readonly courtship?: Readonly<MeetingOpportunity>
  readonly senses?: import('./sensoryLearning').LocalSenses
  readonly meals?: MealPerception
  readonly shelter?: import('./shelterLearning').ShelterPerception
  readonly id: string
  readonly time: number
  readonly lastAction?: Readonly<ActionOutcome>
  readonly retreat?: NonNullable<ReturnType<typeof import('./retreat').assessRetreat>>
  readonly carrying?: boolean
  readonly routeEstimates?: readonly number[]
  readonly deliveryEstimates?: readonly DeliveryEstimate[]
  /** A tentative goal, never a command. Recompute the available actions on this turn. */
  readonly strategy?: { readonly preference?: import('../illumination/strategy').ProjectPreference }
  /** Retain the actual alternative at a change of occupation. */
  readonly compareProjects?: true
  /** Completed attempts in this sector. Availability is independent of permission to take a detour. */
  readonly passageCounts?: readonly number[]
  readonly exploration?: import('../ordinaryExploration').OrdinaryExploration
  readonly illuminated?: boolean
  readonly navigation?: IlluminationNavigation
  readonly illuminationMind?: Readonly<IlluminationMind>
  readonly illuminationProject?: ProjectPerception
  readonly travelSpeed?: number
  readonly availableStrength?: number
  readonly anticipatedRelief?: { direction: Readonly<Position>; waypoint?: Readonly<Position>; score: number; improvesStrain?: boolean }
  readonly recoveringInPlace?: boolean
  readonly restSites?: readonly import('../exposure').RestSite[]
  readonly restHere?: Readonly<import('../exposure').RestObservation>
  readonly neuralContext?: Readonly<NeuralContext>
  readonly neuralMemory?: NeuralMemory
  readonly materialOptions?: readonly Readonly<MaterialOpportunity>[]
  readonly heldMaterials?: readonly Readonly<{ id: string; kind: MaterialKind }>[]
  readonly materialKnowledge?: readonly Readonly<MaterialPractice>[]
  readonly materialEstimates?: ReadonlyMap<string, number>
  /** The person is standing in flames during this decision. */
  readonly onBurningGround?: boolean
  readonly thermalLoad?: number
  readonly smokeLoad?: number
  readonly sleepDebt?: number
  readonly thermalPrediction?: number
  readonly thirst?: number
  readonly waterKnowledge?: Readonly<Record<WaterKind, Readonly<Knowledge>>>
  readonly hunger: number
  readonly energy: number
  readonly health: number
  readonly dna: Readonly<DNA>
  readonly fibresHere?: boolean
  readonly implement?: Readonly<ImplementPerception>
  readonly barkHere?: boolean
  readonly hideSourceHere?: string
  readonly visibleHide?: VisibleHide
  /** Includes visibleHide when other local sources are available for route comparison. */
  readonly visibleHides?: readonly VisibleHide[]
  readonly wornHideId?: string
  readonly hideKnowledge?: Readonly<Knowledge>
  readonly hideWarmth?: Readonly<Knowledge>
  readonly barkGuard?: boolean
  readonly guardKnowledge?: Readonly<Knowledge>
  readonly basket?: Readonly<{ berry?: BerryKind }>
  readonly craftKnowledge?: Readonly<Knowledge>
  readonly restKnowledge: Readonly<Knowledge>
  readonly cooperation?: Readonly<Cooperation>
  /** Detached local experience. Fright strength is already attenuated by elapsed time. */
  readonly apparitions?: Readonly<ApparitionMemory>
  readonly isSleeping?: boolean
  readonly uninterruptedSleep?: number
  readonly heading?: Readonly<Position>
  readonly knowledge: Readonly<Record<KnowledgeKind, Readonly<Knowledge>>>
  readonly resourceSightings?: readonly Readonly<ResourceSighting>[]
  readonly locationSightings?: readonly Readonly<LocationSighting>[]
  readonly visibleResources?: readonly Readonly<LocationObservation>[]
  readonly spatialMemory: readonly Readonly<SpatialMemory>[]
  readonly refuges?: readonly Readonly<import('./refugeMemory').RefugeMemory>[]
  readonly nearby: readonly PerceivedEntity[]
  readonly walkableDirections: readonly Readonly<Position>[]
}

export type ToolDecision =
  | { type: 'weave' }
  | { type: 'makeGuard' }
  | { type: 'takeHide'; targetId: string; purpose?: HideMotive }
  | { type: 'storeBerry'; targetId: string }
  | { type: 'eatStored' }
  | { type: 'discardStored' }

export type CollectiveDecision =
  | { type: 'warnPeer'; targetId: string; predatorId?: string }
  | { type: 'rally'; targetId: string; leaderId?: string }

export type AgentDecision =
  | import('../woodcutting').WoodcutAction
  | import('../illumination/implements').ImplementAction
  | import('../illumination/canoes').CanoeAction
  | import('../illumination/campCooking').CampAction
  | { type: 'buildHut'; site: Position; objectId: string }
  | { type: 'speak'; targetId: string; concept: import('../../types/simulation').WordConcept }
  | { type: 'court'; targetId: string }
  | MealAction
  | { type: 'placeVentilatedWood'; targetId: string }
  | CollectiveDecision
  | ToolDecision
  | { type: 'manipulate'; action: MaterialAction; purpose?: 'shelter' | HideMotive }
  | { type: 'followHint'; sourceId: string; direction?: Position }
  | { type: 'idle'; reason?: 'thermalRelief' | 'mealCooking' | 'guardHearth' }
  | { type: 'sleep' }
  | { type: 'move'; direction: Position; waypoint?: Position; recalledPassage?: true; escapeTrial?: 'try' | 'continue'; delivery?: DeliveryTarget; recalledResource?: ResourceSighting['kind'] | 'prey' | 'meat'; reason: 'explore' | 'approach' | 'avoid' | 'recall' | 'regroup' | 'startled' | 'thermalRecall' | 'thermalAvoid' | 'anticipateExposure' | 'seekHide' | 'seekMeal' | 'seekCookingFire' | 'followPrint' | 'seekClearAir' | 'seekRefuge' | 'seekWoodSite' | 'examineMaterial'; print?: import('./sensoryLearning').VisiblePrint; fireCell?: number; targetId?: string; purpose?: HideMotive; materialSite?: { id: string; kind: MaterialKind; recalled?: true } }
  | { type: 'interact'; targetId: string }
  | { type: 'defend'; targetId: string; objectId: string }

export interface EntityExperience {
  readonly kind: KnowledgeKind
  readonly position: Readonly<Position>
  readonly deltaHealth: number
  readonly deltaHunger: number
  readonly deltaEnergy?: number
  readonly action: 'taste' | 'tasteStored' | 'hunt' | 'bite' | 'encounter'
}

export interface WaterExperience {
  readonly kind: WaterKind
  readonly action: 'drink'
  readonly position: Readonly<Position>
  readonly deltaThirst: number
  readonly deltaHealth: number
  readonly deltaHunger: 0
}

export interface CraftExperience {
  readonly action: 'weave' | 'makeGuard' | 'takeHide'
  readonly kind: 'basket' | 'barkGuard' | 'hide'
  readonly position: Readonly<Position>
  readonly capacityGained: 0 | 1
  readonly deltaEnergy: number
  readonly deltaHealth: 0
  readonly deltaHunger: 0
}

/** A tool now exists in the actor's equipment. Its downstream uses have not happened yet. */
export interface ImplementCraftExperience {
  readonly action: 'craftImplement'
  readonly kind: CraftedImplementKind
  readonly position: Readonly<Position>
  readonly material: MaterialKind
  readonly objectId: string
  readonly deltaEnergy: number
  readonly deltaHealth: 0
  readonly deltaHunger: 0
}

export interface BasketUse {
  readonly action: 'useBasket'
  readonly kind: 'basket'
  readonly position: Readonly<Position>
  readonly deltaHunger: number
  readonly deltaEnergy?: number
  readonly deltaHealth: number
}

export interface GuardInterception {
  readonly action: 'intercept'
  readonly kind: 'barkGuard' | 'hide'
  readonly position: Readonly<Position>
  readonly intercepted: 1
  readonly deltaHealth: 0
  readonly deltaHunger: 0
}

/** Bodily and material feedback from a manipulation actually attempted. */
export interface MaterialExperience {
  readonly action: 'manipulate'
  readonly kind: MaterialAction['gesture']
  readonly material?: MaterialKind
  readonly otherMaterial?: MaterialKind
  readonly position: Readonly<Position>
  readonly deltaEnergy: number
  readonly deltaHealth: 0
  readonly deltaHunger: 0
  readonly changed: boolean
}

export type SocialExperience = Readonly<{
  position: Readonly<Position>; deltaHealth: 0; deltaHunger: 0
}> & (
  | { action: 'witnessBite'; kind: 'predator'; observedDamage: number }
  | { action: 'jointDisplay'; kind: 'human'; distanceGained: number; deltaEnergy: number }
)

export interface ThermalExperience {
  readonly action: 'exposure'
  readonly kind: ThermalExperienceKind
  readonly deltaDiscomfort: number
  readonly deltaHealth: 0
  readonly deltaHunger: 0
  readonly position: Readonly<Position>
}

/** Delayed feedback from a real worn material, independent of the effort to acquire it. */
export interface WornExperience {
  readonly action: 'wornExposure'
  readonly kind: 'wear'
  readonly coldRelief: number
  readonly deltaHealth: 0
  readonly deltaHunger: 0
  readonly position: Readonly<Position>
}

export interface MealExperience {
  readonly kind: 'rawMeat' | 'cookedMeat'
  readonly action: 'tasteMeat'
  readonly position: Readonly<Position>
  readonly deltaHealth: 0
  readonly deltaHunger: number
  readonly deltaEnergy: number
}

export type Experience = MealExperience | WornExperience | ThermalExperience | SocialExperience | EntityExperience | WaterExperience | CraftExperience | ImplementCraftExperience | BasketUse | GuardInterception | MaterialExperience | {
  readonly action: 'rest'
  readonly kind: 'rest'
  readonly deltaEnergy: number
  readonly deltaHealth: number
  readonly deltaHunger: 0
  readonly position: Readonly<Position>
}

/**
 * The engine asks for an available intent and owns its physical resolution.
 * A future hybrid adapter can prepare a plan asynchronously and return its latest
 * intent (or a local fallback) here without blocking the simulation clock.
 */
export interface AgentBrain {
  decide(view: AgentPerception, random: () => number, report?: ReportIntention): AgentDecision
  learn(previous: Readonly<Knowledge>, experience: Experience, illuminated?: boolean): Knowledge
  /** Optional training on one already retained experience. Only validated weights can be returned. */
  reactivate?(copy: NeuralMemory, index: number): void
  /** Called for an observed consequence. Divine revelations and testimony do not call this hook. */
  observeOutcome?(previous: NeuralMemory | undefined, context: Readonly<NeuralContext>, experience: Experience, illuminated?: boolean): NeuralMemory
}
