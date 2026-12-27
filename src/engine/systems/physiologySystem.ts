import type { Human, Position, World } from '../../types/simulation'
import { emptyWaterKnowledge } from '../brain/waterKnowledge'
import { climateOf, type WeatherConditions } from '../climate'
import { applyIntervalInjury, injuryBetween, injuryDuring, restoreHealth, type LifeInjuries } from '../bodyHealth'
import { clockForWalk, type BodyPath } from '../bodyMotion'
import { breatheCaveAir } from '../caveSmoke'
import { HYDRATION, PHYSIOLOGY } from '../constants'
import { updateBodyExposure, type BodyExposure } from '../exposure'
import type { FireHeat } from '../fireHeat'
import { speciesLabel } from '../family'
import { biologicalAge, ILLUMINATION_YEARS } from '../humanLife'
import { awakeEnergyRate, humanMetabolicRates, sleepEnergyRate } from '../humanMetabolism'
import { logHuman, recordIslandEvent } from '../islandJournal'
import { leaveRemains } from '../remains'
import { ageAfter, hasReachedAge, remainingSeconds } from '../time'
import { SECONDS_PER_DAY } from '../worldUnits'
import { approachPartner, cancelCourtship, canHaveChildHere } from '../humanCourtship'
import { settleCaveOccupant } from '../caves'
import { moveHuman } from './humanMovement'
import { trackWornExposure } from '../brain/wornExposure'
import type { WildlifeBite } from './wildlifeSystem'

export function emptyKnowledge(): Human['knowledge'] {
  return {
    berry_safe: { value: 0, confidence: 0 },
    berry_toxic: { value: 0, confidence: 0 },
    prey: { value: 0, confidence: 0 },
    predator: { value: 0, confidence: 0 },
    human: { value: 0, confidence: 0 },
  }
}

function needs(human: Human, activity: Human['activity'], exposure: BodyExposure) {
  const { thirstRate, hungerRate } = humanMetabolicRates(activity, exposure.heat, exposure.cold)
  const thirst = human.thirst ?? HYDRATION.initialThirst
  const timeToDehydration = Math.max(0, (100 - thirst) / thirstRate)
  const timeToStarvation = Math.max(0, (100 - human.hunger) / hungerRate)
  return { thirst, thirstRate, hungerRate, timeToDehydration, timeToStarvation }
}

type VitalEffects = Pick<LifeInjuries, 'doses' | 'recovery'>

function advanceVitals(human: Human, seconds: number, activity: Human['activity'], exposure: BodyExposure, smokeLoss: number,
  safeToRecover: boolean, after: number, defer: boolean, effects?: VitalEffects): VitalEffects | undefined {
  const { thirst, thirstRate, hungerRate, timeToDehydration, timeToStarvation } = needs(human, activity, exposure)
  // Use the reserves present at the start of this interval, before damage or healing.
  const energyRate = activity === 'sleeping' ? sleepEnergyRate(human, exposure.restEfficiency) :
    -awakeEnergyRate(activity, exposure.heat + exposure.cold)
  // This part of a rest can heal. A meal's benefit can run out partway through the same interval.
  if (safeToRecover && human.health > 0 && human.health < 100 && exposure.healthLoss === 0 && smokeLoss === 0 &&
      exposure.heat + exposure.cold < 0.25 && (human.smokeLoad ?? 0) < 0.1) {
    const nourishedUntil = Math.min(seconds, (40 - human.hunger) / hungerRate, (40 - thirst) / thirstRate)
    const recoverySeconds = Math.max(0, nourishedUntil - human.slowRemaining)
    const recovered = Math.min(100 - human.health, recoverySeconds * PHYSIOLOGY.restingHealthPerSecond * exposure.restEfficiency)
    if (recovered > 0) {
      if (defer) (effects ??= { doses: [] }).recovery = recovered
      else restoreAfterRest(human, recovered)
    }
  }
  const dehydrationTime = Math.max(0, seconds - timeToDehydration)
  human.thirst = Math.min(100, thirst + seconds * thirstRate)
  const starvationTime = Math.max(0, seconds - timeToStarvation)
  human.hunger = Math.min(100, human.hunger + seconds * hungerRate)
  const injury = starvationTime * PHYSIOLOGY.starvationDamagePerSecond +
    dehydrationTime * HYDRATION.dehydrationDamagePerSecond + exposure.healthLoss + smokeLoss
  if (injury > 0) {
    const until = after + seconds
    const doses = defer ? (effects ??= { doses: [] }).doses : []
    if (starvationTime > 0) doses.push(injuryDuring('de faim', PHYSIOLOGY.starvationDamagePerSecond, until - starvationTime, until, 'hunger'))
    if (dehydrationTime > 0) doses.push(injuryDuring('de soif', HYDRATION.dehydrationDamagePerSecond, until - dehydrationTime, until, 'thirst'))
    if (exposure.healthLoss > 0) doses.push(injuryDuring(exposure.cold > 0 ? 'de froid' : 'de chaleur', exposure.healthLoss / seconds, after, until, exposure.cold > 0 ? 'cold' : 'heat'))
    if (smokeLoss > 0) doses.push(injuryDuring('des suites de l’inhalation de fumée', smokeLoss / seconds, after, until, 'smoke'))
    if (!defer) applyIntervalInjury(human, doses, injuryBetween(doses, human.health, after, until), after)
  }
  if (!defer && human.health === 0) {
    const causes: string[] = []
    if (smokeLoss > 0) causes.push('des suites de l’inhalation de fumée')
    if (starvationTime > 0) causes.push('de faim')
    if (dehydrationTime > 0) causes.push('de soif')
    if (exposure.healthLoss > 0) causes.push(exposure.cold > 0 ? 'de froid' : 'de chaleur')
    if (causes.length) human.fatalInjury = causes.join(' et ')
  }

  human.energy = Math.max(0, Math.min(100, human.energy + seconds * energyRate))
  human.reproductionCooldown = remainingSeconds(human.reproductionCooldown, seconds)
  human.slowRemaining = remainingSeconds(human.slowRemaining, seconds)
  human.age = ageAfter(human.age, seconds)
  // Only actual sleep offsets wakefulness. Split walks contribute their moving and stationary durations once.
  const debt = (human.sleepDebt ?? 0) + seconds * (activity === 'sleeping' ? -200 : 100) / SECONDS_PER_DAY
  human.sleepDebt = debt < 1e-9 ? 0 : debt > 100 - 1e-9 ? 100 : debt
  if (!defer && hasReachedAge(biologicalAge(human), PHYSIOLOGY.maxAge)) {
    human.age = PHYSIOLOGY.maxAge + (human.illuminatedAtAge === undefined ? 0 : ILLUMINATION_YEARS)
    human.health = 0
  }
  return effects
}

function restoreAfterRest(human: Human, amount: number): void {
  const gained = restoreHealth(human, amount)
  if (gained > 0 && human.restStartEnergy !== undefined) human.restingHealthGained = (human.restingHealthGained ?? 0) + gained
}

export function settleRecovery(life: ReadonlyMap<Human, LifeInjuries>, bites: readonly WildlifeBite[]): void {
  for (const [human, state] of life) {
    if (human.health > 0 && state.recovery && !bites.some(bite => bite.humanId === human.id && bite.damage > 0)) {
      restoreAfterRest(human, state.recovery)
    }
  }
}

const CHILD_NAMES = ['Sira', 'Eno', 'Uma', 'Tao', 'Lio', 'Mira', 'Anouk', 'Élia']

function newborn(serial: number, first: Human, second: Human, random: () => number): Human {
  const inherit = (a: number, b: number) => {
    const mutation = (random() * 2 - 1) * PHYSIOLOGY.mutationRange
    return Math.min(PHYSIOLOGY.maxTrait, Math.max(PHYSIOLOGY.minTrait, (a + b) / 2 + mutation))
  }
  return {
    id: `human-${serial}`, name: CHILD_NAMES[(serial - 1) % CHILD_NAMES.length], kind: 'human',
    x: first.x, y: first.y,
    age: 0, health: 100, energy: 100, hunger: 0, thirst: 0, sleepDebt: 0, activity: 'idle',
    dna: {
      speed: inherit(first.dna.speed, second.dna.speed),
      curiosity: inherit(first.dna.curiosity, second.dna.curiosity),
      caution: inherit(first.dna.caution, second.dna.caution),
      strength: inherit(first.dna.strength, second.dna.strength),
      sociability: inherit(first.dna.sociability, second.dna.sociability),
    },
    sex: random() < 0.5 ? 'female' : 'male',
    parentIds: [first.id, second.id], generation: Math.max(first.generation, second.generation) + 1,
    knowledge: emptyKnowledge(), waterKnowledge: emptyWaterKnowledge(), spatialMemory: [], logs: [],
    reproductionCooldown: 0, slowRemaining: 0,
  }
}

function moveForStep(world: World, human: Human, seconds: number, tick: { peers?: Map<string, Human> }): number | undefined {
  if (human.courtship) {
    tick.peers ??= new Map(world.humans.map(peer => [peer.id, peer]))
    approachPartner(world, human, tick.peers.get(human.courtship.targetId), world.elapsedSeconds)
  }
  if (human.activity === 'acting' && human.moveDirection) return moveHuman(world, human, human.moveDirection, seconds)
}

/** A moving flame needs the endpoints of every body before resolving their relative contact. */
export function moveActingHumans(world: World, seconds: number): ReadonlyMap<Human, number> {
  const durations = new Map<Human, number>(), tick = {}
  for (const human of world.humans) if (human.health > 0) {
    const walked = moveForStep(world, human, seconds, tick)
    if (walked !== undefined) durations.set(human, walked)
  }
  return durations
}

export interface CompletedMovement {
  walkingSeconds: ReadonlyMap<Human, number>
  exposed?: ReadonlySet<Human>
}

export interface HumanLifeInjuries extends LifeInjuries {
  path?: BodyPath
}

function advanceBody(world: World, human: Human, seconds: number, weather: WeatherConditions,
  activity: Human['activity'], walking: boolean, safeToRecover: boolean, fire: FireHeat | null | undefined, from: number,
  defer: boolean, effects?: VitalEffects): VitalEffects | undefined {
  const exposure = updateBodyExposure(world, human, weather, seconds, walking, fire, from)
  if (human.wornTrial) trackWornExposure(world, human, exposure, seconds)
  const previousIrritation = human.smokeLoad ?? 0
  const smokeLoss = breatheCaveAir(world, human, seconds)
  if (previousIrritation < 0.16 && (human.smokeLoad ?? 0) >= 0.16) {
    logHuman(human, 'Tousse et ressent une irritation dans la fumée.', world)
    human.nextDecisionAt = world.elapsedSeconds
  }
  return advanceVitals(human, seconds, activity, exposure, smokeLoss, safeToRecover, from, defer, effects)
}

/** Apply physical consequences of elapsed simulation time and activities supplied by the caller. */
export function updatePhysiology(
  world: World, seconds: number, _random: () => number, climate?: WeatherConditions, bites: readonly WildlifeBite[] = [],
  movement?: CompletedMovement, fire?: FireHeat | null, deferred?: Map<Human, HumanLifeInjuries>, canoeStarts?: ReadonlyMap<string, Position>,
): void {
  if (!Number.isFinite(seconds) || seconds <= 0 || !world.humans.length) return
  const weather = climate ?? climateOf(world)
  const endTime = world.elapsedSeconds + seconds
  const defer = deferred !== undefined
  let survivors = 0
  const tick = {}
  for (const human of world.humans) {
    const wasAlive = human.health > 0
    if (wasAlive) {
      const age = human.age
      const ageLimit = PHYSIOLOGY.maxAge + (human.illuminatedAtAge === undefined ? 0 : ILLUMINATION_YEARS)
      const oldAt = Math.max(0, (ageLimit - age) / PHYSIOLOGY.yearsPerSecond)
      const startX = human.x, startY = human.y, slow = human.slowRemaining
      const walk = movement ? movement.walkingSeconds.get(human) : moveForStep(world, human, seconds, tick)
      const safeToRecover = human.activity === 'sleeping' && human.health < 100 &&
        !bites.some(bite => bite.humanId === human.id && bite.damage > 0) &&
        !(movement ? movement.exposed?.has(human) : world.fires?.some(fire =>
          fire.cell === Math.floor(human.y) * world.width + Math.floor(human.x) && fire.intensity > 0 && fire.fuel > 0))
      let effects: VitalEffects | undefined
      if (walk === undefined) effects = advanceBody(world, human, seconds, weather, human.activity, false, safeToRecover, fire, 0, defer)
      else {
        if (walk > 0) effects = advanceBody(world, human, walk, weather, 'acting', true, false, fire, 0, defer)
        if (walk < seconds && human.health > 0) effects = advanceBody(world, human, seconds - walk, weather, 'idle', false, false, fire, walk, defer, effects)
      }
      if (deferred && (movement || effects || oldAt <= seconds)) {
        const life: HumanLifeInjuries = { age, oldAt, doses: effects?.doses ?? [], recovery: effects?.recovery }
        if (!movement && (life.doses.length || oldAt <= seconds)) {
          life.path = { from: canoeStarts?.get(human.id) ?? { x: startX, y: startY }, to: { x: human.x, y: human.y },
            clock: clockForWalk(seconds, walk, slow) }
        }
        deferred.set(human, life)
      }
    }
    if (human.health <= 0) {
      const fatalBite = bites.find(bite => bite.fatal && bite.humanId === human.id)
      if (fatalBite) archiveFatalBite(world, human, fatalBite)
      else {
        const cause = human.fatalInjury ?? (wasAlive && hasReachedAge(biologicalAge(human), PHYSIOLOGY.maxAge) ? 'de vieillesse' : undefined)
        leaveRemains(world, human, cause, wasAlive ? endTime : world.elapsedSeconds)
      }
      continue
    }
    world.humans[survivors++] = human
  }
  world.humans.length = survivors
}

function archiveFatalBite(world: World, human: Human, bite: WildlifeBite): void {
  const predator = speciesLabel('wolf', bite.predatorId).toLocaleLowerCase('fr-FR')
  leaveRemains(world, human, `des suites de la morsure du ${predator}`, bite.at)
}

export function archivePredationDeaths(world: World, bites: readonly WildlifeBite[], life: ReadonlyMap<Human, LifeInjuries>): void {
  if (!bites.some(bite => bite.fatal)) return
  const fatalities = new Map(bites.filter(bite => bite.fatal).map(bite => [bite.humanId, bite]))
  world.humans = world.humans.filter(human => {
    const bite = fatalities.get(human.id)
    if (!bite) return true
    const start = life.get(human)
    if (start) human.age = ageAfter(start.age, (bite.at ?? world.elapsedSeconds) - world.elapsedSeconds)
    archiveFatalBite(world, human, bite)
    return false
  })
}

/** Resolve mutual contact once damage and deaths for this interval are known. */
export function resolveHumanBirths(world: World, random: () => number, at = world.elapsedSeconds): void {
  if (!world.humans.some(human => human.courtship)) return
  const living = new Map(world.humans.map(human => [human.id, human]))
  for (const first of living.values()) {
    if (!first.courtship) continue
    const second = living.get(first.courtship.targetId)
    if (!second || !canHaveChildHere(world, first, second, at)) continue
    const child = newborn(world.nextHumanId++, first, second, random)
    cancelCourtship(first)
    cancelCourtship(second)
    first.reproductionCooldown = PHYSIOLOGY.reproductionCooldown
    second.reproductionCooldown = PHYSIOLOGY.reproductionCooldown
    world.humans.push(child)
    settleCaveOccupant(world, child)
    recordIslandEvent(world, 'human', `${first.name} et ${second.name} ont eu un enfant, ${child.name} (génération ${child.generation}).`, { newbornId: child.id }, at)
    world.maxGeneration = Math.max(world.maxGeneration, child.generation)
  }
}
