import type { Human, Tile, World } from '../../types/simulation'
import { emptyWaterKnowledge } from '../brain/waterKnowledge'
import { climateOf, type WeatherConditions } from '../climate'
import { applyInjury } from '../bodyHealth'
import { breatheCaveAir } from '../caveSmoke'
import { HYDRATION, PHYSIOLOGY } from '../constants'
import { updateBodyExposure, type BodyExposure } from '../exposure'
import { speciesLabel } from '../family'
import { biologicalAge, ILLUMINATION_YEARS } from '../humanLife'
import { logHuman, recordIslandEvent } from '../islandJournal'
import { leaveRemains } from '../remains'
import { hasReachedAge, remainingSeconds } from '../time'
import { traversableFraction } from '../terrainMovement'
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

function advanceVitals(human: Human, seconds: number, exposure: BodyExposure, smokeLoss: number, safeToRecover: boolean): void {
  const thirstRate = HYDRATION.thirstPerSecond * (1 + 2 * exposure.heat)
  const hungerRate = PHYSIOLOGY.hungerPerSecond * (1 + 1.4 * exposure.cold)
  const thirst = human.thirst ?? HYDRATION.initialThirst
  const timeToDehydration = Math.max(0, (100 - thirst) / thirstRate)
  const dehydrationTime = Math.max(0, seconds - timeToDehydration)
  human.thirst = Math.min(100, thirst + seconds * thirstRate)
  const timeToStarvation = Math.max(0, (100 - human.hunger) / hungerRate)
  const starvationTime = Math.max(0, seconds - timeToStarvation)
  human.hunger = Math.min(100, human.hunger + seconds * hungerRate)
  const injury = starvationTime * PHYSIOLOGY.starvationDamagePerSecond +
    dehydrationTime * HYDRATION.dehydrationDamagePerSecond + exposure.healthLoss + smokeLoss
  applyInjury(human, injury)
  if (human.health === 0) {
    const causes: string[] = []
    if (smokeLoss > 0) causes.push('des suites de l’inhalation de fumée')
    if (starvationTime > 0) causes.push('de faim')
    if (dehydrationTime > 0) causes.push('de soif')
    if (exposure.healthLoss > 0) causes.push(exposure.cold > 0 ? 'de froid' : 'de chaleur')
    if (causes.length) human.fatalInjury = causes.join(' et ')
  }

  if (human.activity === 'sleeping') {
    // Recovery requires food, water, rest and tolerable air. It never revives a dead individual.
    if (safeToRecover && human.health > 0 && human.health < 100 && injury === 0 && human.slowRemaining <= 0 &&
        human.hunger < 40 && human.thirst < 40 && exposure.heat + exposure.cold < 0.25 && (human.smokeLoad ?? 0) < 0.1) {
      const recovered = Math.min(100 - human.health, seconds * PHYSIOLOGY.restingHealthPerSecond * exposure.restEfficiency)
      human.health += recovered
      if (human.restStartEnergy !== undefined) human.restingHealthGained = (human.restingHealthGained ?? 0) + recovered
    }
    human.energy = Math.min(100, human.energy + seconds * PHYSIOLOGY.sleepEnergyPerSecond * exposure.restEfficiency * (1 - 0.6 * (human.smokeLoad ?? 0)))
  } else if (human.activity === 'acting') {
    human.energy = Math.max(0, human.energy - seconds * PHYSIOLOGY.actionEnergyPerSecond * (1 + 0.5 * (exposure.heat + exposure.cold)))
  }
  human.reproductionCooldown = remainingSeconds(human.reproductionCooldown, seconds)
  human.slowRemaining = remainingSeconds(human.slowRemaining, seconds)
  human.age += seconds * PHYSIOLOGY.yearsPerSecond
  if (hasReachedAge(biologicalAge(human), PHYSIOLOGY.maxAge)) {
    human.age = PHYSIOLOGY.maxAge + (human.illuminatedAtAge === undefined ? 0 : ILLUMINATION_YEARS)
    human.health = 0
  }
}

function canReproduce(human: Human): boolean {
  return hasReachedAge(biologicalAge(human), PHYSIOLOGY.adultAge) &&
    human.reproductionCooldown === 0 &&
    human.health > PHYSIOLOGY.reproductionMinHealth &&
    human.hunger < PHYSIOLOGY.reproductionMaxHunger &&
    human.energy > PHYSIOLOGY.reproductionMinEnergy
}

const CHILD_NAMES = ['Sira', 'Eno', 'Uma', 'Tao', 'Lio', 'Mira', 'Anouk', 'Élia']
const isLand = (tile: Tile): boolean => tile.island !== null

function newborn(serial: number, first: Human, second: Human, random: () => number): Human {
  const inherit = (a: number, b: number) => {
    const mutation = (random() * 2 - 1) * PHYSIOLOGY.mutationRange
    return Math.min(PHYSIOLOGY.maxTrait, Math.max(PHYSIOLOGY.minTrait, (a + b) / 2 + mutation))
  }
  return {
    id: `human-${serial}`, name: CHILD_NAMES[(serial - 1) % CHILD_NAMES.length], kind: 'human',
    x: first.x, y: first.y,
    age: 0, health: 100, energy: 100, hunger: 0, thirst: 0, activity: 'idle',
    dna: {
      speed: inherit(first.dna.speed, second.dna.speed),
      curiosity: inherit(first.dna.curiosity, second.dna.curiosity),
      caution: inherit(first.dna.caution, second.dna.caution),
      strength: inherit(first.dna.strength, second.dna.strength),
      sociability: inherit(first.dna.sociability, second.dna.sociability),
    },
    parentIds: [first.id, second.id], generation: Math.max(first.generation, second.generation) + 1,
    knowledge: emptyKnowledge(), waterKnowledge: emptyWaterKnowledge(), spatialMemory: [], logs: [],
    reproductionCooldown: 0, slowRemaining: 0,
  }
}

/** Apply physical consequences of elapsed simulation time and activities supplied by the caller. */
export function updatePhysiology(
  world: World, seconds: number, random: () => number, climate?: WeatherConditions, bites: readonly WildlifeBite[] = [],
): void {
  if (!Number.isFinite(seconds) || seconds <= 0 || !world.humans.length) return
  const weather = climate ?? climateOf(world)
  const endTime = world.elapsedSeconds + seconds
  let survivors = 0
  const potentialParents: Human[] = []
  for (const human of world.humans) {
    const wasAlive = human.health > 0
    if (wasAlive) {
      if (human.activity === 'acting' && human.moveDirection) moveHuman(world, human, human.moveDirection, seconds)
      const exposure = updateBodyExposure(world, human, weather, seconds)
      if (human.wornTrial) trackWornExposure(world, human, exposure, weather.weather, seconds)
      const previousIrritation = human.smokeLoad ?? 0
      const smokeLoss = breatheCaveAir(world, human, seconds)
      if (previousIrritation < 0.16 && (human.smokeLoad ?? 0) >= 0.16) {
        logHuman(human, 'Tousse et ressent une irritation dans la fumée.', world)
        human.nextDecisionAt = world.elapsedSeconds
      }
      const safeToRecover = human.activity === 'sleeping' && human.health < 100 &&
        !bites.some(bite => bite.humanId === human.id && bite.damage > 0) &&
        !world.fires?.some(fire => fire.cell === Math.floor(human.y) * world.width + Math.floor(human.x) && fire.intensity > 0 && fire.fuel > 0)
      advanceVitals(human, seconds, exposure, smokeLoss, safeToRecover)
    }
    if (human.health <= 0) {
      const fatalBite = bites.find(bite => bite.fatal && bite.humanId === human.id)
      const cause = fatalBite ? `des suites de la morsure du ${speciesLabel('wolf', fatalBite.predatorId).toLocaleLowerCase('fr-FR')}`
        : human.fatalInjury ?? (wasAlive && hasReachedAge(biologicalAge(human), PHYSIOLOGY.maxAge) ? 'de vieillesse' : undefined)
      leaveRemains(world, human, cause, wasAlive && !fatalBite ? endTime : world.elapsedSeconds)
      continue
    }
    world.humans[survivors++] = human
    if (canReproduce(human)) potentialParents.push(human)
  }
  world.humans.length = survivors

  const rangeSquared = PHYSIOLOGY.reproductionRadius ** 2
  for (let i = 0; i < potentialParents.length; i++) {
    const first = potentialParents[i]
    if (first.reproductionCooldown > 0) continue
    for (let j = i + 1; j < potentialParents.length; j++) {
      const second = potentialParents[j]
      if (second.reproductionCooldown > 0) continue
      const distanceSquared = (first.x - second.x) ** 2 + (first.y - second.y) ** 2
      if (distanceSquared > rangeSquared) continue
      if (traversableFraction(world, first, second, isLand) !== 1) continue
      const child = newborn(world.nextHumanId++, first, second, random)
      world.humans.push(child)
      recordIslandEvent(world, 'human', `${first.name} et ${second.name} ont eu un enfant, ${child.name} (génération ${child.generation}).`, { newbornId: child.id }, endTime)
      world.maxGeneration = Math.max(world.maxGeneration, child.generation)
      first.reproductionCooldown = PHYSIOLOGY.reproductionCooldown
      second.reproductionCooldown = PHYSIOLOGY.reproductionCooldown
      break
    }
  }
}
