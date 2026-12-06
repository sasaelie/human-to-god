import type { Animal, Human, IslandId, Position, World, WorldEventSink } from '../types/simulation'
import { PHYSIOLOGY, WILDLIFE } from './constants'
import { nextSerial } from './entityIds'
import { individualLabel } from './family'
import { animalSpecies, isPredatorSpecies } from '../types/simulation'
import { takeForage } from './forage'
import { advanceAnimalBody, animalEnergy, animalThirst } from './animalPhysiology'
import type { FireHeat } from './fireHeat'
import { climateOf, type WeatherConditions } from './climate'
import { SECONDS_PER_DAY, SECONDS_PER_YEAR } from './worldUnits'
import { hasRoomForNewborn, settleCaveOccupant } from './caves'
import { canSeeAcrossRelief } from './sight'
import { cellAt } from './disasterTerrain'
import { isImmersedGround } from './groundSurface'
import { injuryDuring, type ContinuousInjury, type LifeInjuries } from './bodyHealth'
import { breatheCaveAir } from './caveSmoke'
import { fauna, habitatArea, inAnimalHabitat } from './fauna'
import { recordIslandEvent } from './islandJournal'
import { leaveRemains } from './remains'
import { traversableFraction } from './terrainMovement'
import { ageAfter, hasReachedAge, remainingSeconds } from './time'

const lifeHistory = {
  rabbit: { maturity: 0.5, lifespan: 6, cooldownYears: 1.1, habitatPerAnimal: 14, maxPopulation: 32, signalRange: 7 },
  deer: { maturity: 1.5, lifespan: 16, cooldownYears: 1.8, habitatPerAnimal: 35, maxPopulation: 18, signalRange: 9 },
  ibex: { maturity: 2, lifespan: 16, cooldownYears: 1.9, habitatPerAnimal: 12, maxPopulation: 14, signalRange: 9 },
  beaver: { maturity: 2, lifespan: 14, cooldownYears: 1.7, habitatPerAnimal: 5, maxPopulation: 12, signalRange: 6 },
  fox: { maturity: 1, lifespan: 9, cooldownYears: 1.7, habitatPerAnimal: 75, maxPopulation: 8, signalRange: 7 },
  wolf: { maturity: 2, lifespan: 12, cooldownYears: 2.2, habitatPerAnimal: 90, maxPopulation: 8, signalRange: 11 },
} as const
const breedingCost = 0.75
const pairRange = 2.8
type Species = Animal['species']
type Predator = Extract<Animal, { kind: 'predator' }>

export const PREDATOR_FEEDING = {
  initialHunger: 60, huntThreshold: 55, hungerPerSecond: 52.8 / SECONDS_PER_DAY, extraChaseHungerPerSecond: 14.4 / SECONDS_PER_DAY,
  mealRelief: { rabbit: 35, deer: 75, ibex: 65, beaver: 45, human: 75 },
} as const
// Hunger points and seconds are simulation units. Grazing and a kill both debit a finite source.
const grazingEnergy = 100
const predatorReserveEnergy = 20
const acuteHunger = 85

export function animalHunger(animal: Animal): number {
  return animal.hunger ?? (animal.kind === 'predator' ? PREDATOR_FEEDING.initialHunger : 0)
}
export function predatorHunger(animal: Predator): number { return animalHunger(animal) }

/** Satisfy current hunger before allocating the unused part of a meal to reproduction. */
export function feedAnimal(animal: Animal, energy: number): void {
  if (!Number.isFinite(energy) || energy <= 0) return
  const hunger = animalHunger(animal)
  // Moist vegetation and flesh contribute dietary water only when the animal actually eats.
  animal.thirst = Math.max(0, animalThirst(animal) - energy * (animal.kind === 'prey' ? 0.22 : 0.18))
  const used = Math.min(energy, hunger)
  animal.hunger = hunger - used
  const surplus = energy - used
  if (surplus > 0) {
    const fullReserve = animal.kind === 'predator' ? predatorReserveEnergy : grazingEnergy
    animal.breedingReserve = Math.min(1, (animal.breedingReserve ?? 1) + surplus / fullReserve)
  }
}
export function predatorSeeksFood(animal: Predator): boolean { return predatorHunger(animal) >= PREDATOR_FEEDING.huntThreshold }

/** A moderately hungry adult with little stored energy can make use of small game before hunger is acute. */
export function predatorSeeksGame(animal: Predator): boolean {
  const minimumAppetite = PREDATOR_FEEDING.mealRelief.rabbit - predatorReserveEnergy
  return predatorSeeksFood(animal) || ((animal.breedingReserve ?? 1) < breedingCost && animalHunger(animal) >= minimumAppetite)
}

export const wolfHunger = predatorHunger
export const wolfSeeksFood = predatorSeeksFood
export const WOLF_FEEDING = PREDATOR_FEEDING

export function maturityAge(species: Species): number {
  return lifeHistory[species].maturity
}

export function islandAt(world: World, point: Position): IslandId | null {
  const col = Math.floor(point.x), row = Math.floor(point.y)
  if (col < 0 || row < 0 || col >= world.width || row >= world.height) return null
  const tile = world.tiles[row * world.width + col]
  return tile && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water' && tile.freshwater !== 'lake' ? tile.island : null
}

export function crossesLand(world: World, from: Position, to: Position, island: IslandId): boolean {
  return traversableFraction(world, from, to,
    tile => tile.island === island && tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') === 1
}

export function closestVisible(
  world: World, origin: Position, island: IslandId, candidates: readonly (Animal | Human)[],
  radius: number, people?: readonly Human[],
): Animal | Human | undefined {
  let closest: Animal | Human | undefined
  let bestDistance = radius * radius
  const size = candidates.length, total = size + (people?.length ?? 0)
  for (let i = 0; i < total; i++) {
    // Humans follow fauna in the historical search order, including at exactly equal distances.
    const candidate = i < size ? candidates[i] : people![i - size]
    if ((candidate.health ?? 100) <= 0) continue
    const distance = (origin.x - candidate.x) ** 2 + (origin.y - candidate.y) ** 2
    if (distance > bestDistance || !crossesLand(world, origin, candidate, island) || !canSeeAcrossRelief(world, origin, candidate)) continue
    closest = candidate
    bestDistance = distance
  }
  return closest
}

export interface AnimalLifeInjuries extends LifeInjuries {
  from: Position
}

export function advanceAnimalLife(world: World, seconds: number, weather: WeatherConditions = climateOf(world),
  fire?: FireHeat | null, deferred?: Map<Animal, AnimalLifeInjuries>): void {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  let living = 0
  for (const animal of world.animals) {
    const age = animal.age ?? maturityAge(animal.species)
    const lifespan = lifeHistory[animal.species].lifespan
    const toOldAge = Math.max(0, (lifespan - age) / PHYSIOLOGY.yearsPerSecond)
    const doses: ContinuousInjury[] | undefined = deferred && toOldAge > 0 ? [] : undefined
    const { lived, cause } = advanceAnimalBody(world, animal, animalHunger(animal), Math.min(seconds, toOldAge), weather, fire, doses)
    animal.age = ageAfter(age, lived)
    if (deferred && doses) {
      const smoke = world.caveSmoke || animal.smokeLoad ? breatheCaveAir(world, animal, lived) : 0
      if (smoke > 0) doses.push(injuryDuring('aux fumées inhalées dans la grotte', smoke / lived, 0, lived))
      if (fire || doses.length || toOldAge <= seconds) deferred.set(animal, { from: { x: animal.x, y: animal.y }, age, oldAt: toOldAge, doses })
    } else if (cause || hasReachedAge(animal.age, lifespan)) {
      animal.health = 0
      leaveRemains(world, animal, cause ?? 'de vieillesse', world.elapsedSeconds + lived)
      continue
    }
    if (animal.reproductionCooldown) animal.reproductionCooldown = remainingSeconds(animal.reproductionCooldown, seconds)
    if (animal.signal && animal.signal.until <= world.elapsedSeconds) delete animal.signal
    world.animals[living++] = animal
  }
  world.animals.length = living
}

export function logAnimal(animal: Animal, observation: string): void {
  const logs = animal.logs ??= []
  logs.push(observation)
  if (logs.length > 6) logs.shift()
}

/** Only firsthand sightings produce a call. Hearing a call never relays it. */
export function callConspecifics(
  world: World, caller: Animal, island: IslandId, sighting: Position, peers: readonly Animal[],
  emit?: WorldEventSink,
): void {
  if (world.elapsedSeconds < (caller.nextSignalAt ?? 0) || caller.signal) return
  const range = lifeHistory[caller.species].signalRange
  const hunt = caller.kind === 'predator'
  const kind = hunt ? 'hunt' : 'alarm'
  let firstListener: Animal | undefined
  let listeners = 0
  for (const peer of peers) {
    if (peer === caller || peer.species !== caller.species || peer.signal) continue
    if (peer.kind === 'predator' && !predatorSeeksGame(peer)) continue
    if (Math.hypot(peer.x - caller.x, peer.y - caller.y) > range || !crossesLand(world, caller, peer, island)) continue
    peer.signal = { kind, fromId: caller.id, x: sighting.x, y: sighting.y, until: world.elapsedSeconds + 4 }
    const sender = individualLabel(caller)
    logAnimal(peer, hunt ? `A entendu l’appel de chasse de ${sender}.` : `A entendu l’alarme de ${sender}.`)
    firstListener ??= peer
    listeners++
  }
  caller.nextSignalAt = world.elapsedSeconds + (listeners ? 12 : 1)
  if (!firstListener) return
  const recipient = individualLabel(firstListener)
  const others = listeners > 1 ? ' et d’autres congénères' : ''
  const action = hunt ? `appelé ${recipient}${others} à la chasse` : `donné l’alarme à ${recipient}${others}`
  logAnimal(caller, `A ${action}.`)
  recordIslandEvent(world, 'nature', `${individualLabel(caller)} a ${action}.`)
  emit?.({ kind: 'transmission', from: { x: caller.x, y: caller.y }, to: { x: firstListener.x, y: firstListener.y } })
}

export function graze(world: World, animal: Animal, seconds: number): number {
  if (animal.kind !== 'prey') return 0
  const room = animalHunger(animal) / grazingEnergy + 1 - (animal.breedingReserve ?? 1)
  const taken = takeForage(world, animal, Math.min(room, 0.015 * seconds))
  feedAnimal(animal, taken * grazingEnergy)
  return taken
}

/** A dependent pup can only receive what a fed parent beside it can spare. */
export function provisionPup(parent: Predator, pup: Predator, seconds: number): void {
  const parentHunger = animalHunger(parent), pupHunger = animalHunger(pup)
  const transfer = Math.min(PREDATOR_FEEDING.huntThreshold - parentHunger, (pupHunger - parentHunger) / 2, seconds)
  if (transfer <= 0 || pupHunger < 40) return
  parent.hunger = parentHunger + transfer
  pup.hunger = pupHunger - transfer
}

function related(first: Animal, second: Animal): boolean {
  return !!(first.parentIds?.includes(second.id) || second.parentIds?.includes(first.id) ||
    first.parentIds?.some(id => second.parentIds?.includes(id)))
}

interface IslandPopulation {
  count: Record<Species, number>
  eligible: Record<Species, Animal[]>
}

type BreedingBarrier = 'young' | 'recovering' | 'reserve' | 'condition' | 'signal' | 'activity' | 'flood' | 'fire'

function personalBarrier(world: World, animal: Animal): BreedingBarrier | undefined {
  const maturity = maturityAge(animal.species)
  if (!hasReachedAge(animal.age ?? maturity, maturity)) return 'young'
  if (animal.reproductionCooldown) return 'recovering'
  if ((animal.breedingReserve ?? 1) < breedingCost) return 'reserve'
  if (animalHunger(animal) >= acuteHunger || (animal.health ?? 100) <= 35 || animalThirst(animal) >= 85 || animalEnergy(animal) <= 15 ||
      Math.abs(animal.thermalLoad ?? 0) >= 55 || (animal.smokeLoad ?? 0) > 0.14) return 'condition'
  if (animal.signal) return 'signal'
  if (animal.bodyActivity) return 'activity'
  const cell = cellAt(world, animal)
  if (isImmersedGround(world, cell)) return 'flood'
  if (world.fires?.some(fire => fire.cell === cell && fire.fuel > 0 && fire.intensity > 0)) return 'fire'
}

/** On a calm roaming interval an adult can detect a receptive conspecific within the same local range as its calls. */
export function courtshipHeading(world: World, animal: Animal, island: IslandId, peers: readonly Animal[]): number | undefined {
  if (personalBarrier(world, animal)) return
  let nearest: Animal | undefined
  let best = lifeHistory[animal.species].signalRange ** 2
  for (const peer of peers) {
    if (peer === animal || peer.species !== animal.species || related(animal, peer) || personalBarrier(world, peer)) continue
    const square = (peer.x - animal.x) ** 2 + (peer.y - animal.y) ** 2
    if (square > best || !crossesLand(world, animal, peer, island)) continue
    if (square <= pairRange ** 2) return
    nearest = peer
    best = square
  }
  if (nearest) return Math.atan2(nearest.y - animal.y, nearest.x - animal.x)
}

function capacityFor(world: World, island: IslandId, species: Species, count: Record<Species, number>) {
  const limits = lifeHistory[species]
  const habitat = 2 + Math.floor(habitatArea(world, species, island) / limits.habitatPerAnimal)
  const prey = species === 'fox' ? 2 + Math.floor(count.rabbit / 2) : species === 'wolf'
    ? 2 + Math.floor((count.rabbit + count.deer + count.ibex + count.beaver) / 2) : Infinity
  return { habitat, prey, total: Math.min(limits.maxPopulation, habitat, prey) }
}

function withinPairRange(first: Animal, second: Animal): boolean {
  return Math.hypot(first.x - second.x, first.y - second.y) <= pairRange
}

export interface AnimalBreedingDetails {
  island: IslandId | null
  population: number
  capacity: number
  minimumAge: number
  minimumReserve: number
  partnerRange: number
  reasons: string[]
  partner?: string
}

const barrierText: Record<BreedingBarrier, string> = {
  young: 'est encore trop jeune.',
  recovering: 'doit attendre la fin de son délai de reproduction.',
  reserve: 'doit reconstituer ses réserves.',
  condition: 'est trop affaibli pour se reproduire dans son état actuel.',
  signal: 'répond à un signal d’alarme ou de chasse.',
  activity: 'a déjà engagé une activité de repos, de boisson ou de protection.',
  flood: 'se trouve sur une case submergée par l’eau.',
  fire: 'se trouve dans une zone en flammes.',
}

/** Snapshot at the current positions. During the next census, movement or another pairing can change the outcome. */
export function inspectAnimalBreeding(world: World, animal: Animal): AnimalBreedingDetails {
  const island = islandAt(world, animal)
  const state: AnimalBreedingDetails = { island, population: 0, capacity: 0, partnerRange: pairRange,
    minimumAge: maturityAge(animal.species), minimumReserve: breedingCost, reasons: [] }
  if (!island) {
    state.reasons.push('Cet animal doit se trouver sur la terre ferme.')
    return state
  }
  const count = { rabbit: 0, deer: 0, wolf: 0, ibex: 0, beaver: 0, fox: 0 }
  const peers: Animal[] = []
  for (const other of world.animals) {
    if (islandAt(world, other) !== island) continue
    count[other.species]++
    if (other.species === animal.species && other.id !== animal.id) peers.push(other)
  }
  const capacity = capacityFor(world, island, animal.species, count)
  state.population = count[animal.species]
  state.capacity = capacity.total
  if (state.population >= state.capacity) {
    if (capacity.prey === capacity.total) state.reasons.push(animal.species === 'fox'
      ? 'Les lapins de cette île ne suffisent pas à nourrir un renardeau de plus.' : 'Les proies de cette île ne suffisent pas à nourrir un louveteau de plus.')
    else if (capacity.habitat === capacity.total) state.reasons.push(animal.species === 'ibex' || animal.species === 'beaver'
      ? `La surface de cet habitat limite les naissances (${fauna[animal.species].habitat.toLocaleLowerCase('fr-FR')}).` :
        'La surface de prairie et de forêt disponible limite les naissances.')
    else state.reasons.push('La population de cette espèce a atteint sa limite sur cette île.')
  }
  const targets = world.animals.filter(other => animal.species === 'fox' ? other.species === 'rabbit' :
    other.kind !== animal.kind && (other.species !== 'fox' || animal.species === 'rabbit'))
  const radius = animal.kind === 'predator' ? WILDLIFE.wolfSight : WILDLIFE.preySight
  const obstacle = (candidate: Animal): string | undefined => {
    const barrier = personalBarrier(world, candidate)
    if (barrier) return barrierText[barrier]
    if ((candidate.species === 'beaver' || candidate.species === 'ibex') && !inAnimalHabitat(world, candidate.species, candidate.x, candidate.y)) return 'se trouve hors de son habitat de reproduction.'
    if (candidate.species === 'fox' && closestVisible(world, candidate, island, world.humans, WILDLIFE.preySight)) return 'évite un humain à proximité.'
    if (candidate.kind === 'predator' && !predatorSeeksGame(candidate)) return
    if (closestVisible(world, candidate, island, targets, radius) || (candidate.species !== 'fox' && (candidate.kind !== 'predator' || predatorSeeksFood(candidate)) && closestVisible(world, candidate, island, world.humans, radius))) {
      return candidate.kind === 'predator' ? 'a une cible de chasse en vue.' : 'a une menace en vue.'
    }
  }
  const ownBarrier = obstacle(animal)
  if (ownBarrier) state.reasons.push(`Cet animal ${ownBarrier}`)

  if (!peers.length) state.reasons.push('Aucun congénère de la même espèce sur cette île.')
  else if (!ownBarrier) {
    const compatible = peers.filter(peer => !related(animal, peer))
    const close = compatible.filter(peer => withinPairRange(animal, peer) && crossesLand(world, animal, peer, island))
    if (!compatible.length) state.reasons.push('Les seuls congénères présents sont ses parents, ses petits ou sa fratrie.')
    else if (!close.length) state.reasons.push('Aucun partenaire compatible à portée par la terre ferme.')
    else {
      let firstObstacle: string | undefined
      for (const peer of close) {
        const barrier = obstacle(peer)
        if (!barrier) {
          if (birthSite(world, animal, peer)) { state.partner = individualLabel(peer); break }
          firstObstacle ??= 'La grotte des deux parents est pleine.'
          continue
        }
        firstObstacle ??= `${individualLabel(peer)} ${barrier}`
      }
      if (!state.partner && firstObstacle) state.reasons.push(`Aucun partenaire prêt à proximité. ${firstObstacle}`)
    }
  }
  return state
}

function birthSite(world: World, first: Animal, second: Animal): Position | undefined {
  if (hasRoomForNewborn(world, first)) return first
  if (hasRoomForNewborn(world, second)) return second
}

function giveBirth(world: World, first: Animal, second: Animal, site: Position, at: number): void {
  const serial = nextSerial(world.animals, 'animal-', world.nextAnimalId, world.remains)
  const parents: [string, string] = [first.id, second.id]
  const birth = {
    id: `animal-${serial}`, x: site.x, y: site.y, age: 0, hunger: 0, parentIds: parents,
    generation: 1 + Math.max(first.generation ?? 1, second.generation ?? 1), breedingReserve: 0,
  }
  const child: Animal = isPredatorSpecies(first.species) ? { ...birth, kind: 'predator', species: first.species }
    : { ...birth, kind: 'prey', species: first.species }
  world.animals.push(child)
  settleCaveOccupant(world, child)
  world.nextAnimalId = serial + 1
  for (const parent of [first, second]) {
    parent.breedingReserve = (parent.breedingReserve ?? 1) - breedingCost
    parent.reproductionCooldown = lifeHistory[parent.species].cooldownYears * SECONDS_PER_YEAR
    logAnimal(parent, `Son petit ${individualLabel(child)} est né.`)
  }
  const parentsText = `${individualLabel(first)} et ${individualLabel(second)}`
  logAnimal(child, `Ses parents sont ${parentsText}.`)
  recordIslandEvent(world, 'nature', `${parentsText} ont eu un petit, ${individualLabel(child)} (génération ${birth.generation}).`, { newbornId: child.id }, at)
}

export function breedingDue(world: World, seconds: number): boolean {
  const now = world.elapsedSeconds
  return world.animals.length > 1 && (now === 0 || Math.floor(now + 1e-8) !== Math.floor(now + seconds + 1e-8))
}

/** Census once per simulated second. Only groups below their carrying capacity need pair checks. */
export function breedAnimals(world: World, disturbed: ReadonlySet<Animal>, at = world.elapsedSeconds): void {
  const islands = new Map<IslandId, IslandPopulation>()
  for (const animal of world.animals) {
    const island = islandAt(world, animal)
    if (!island) continue
    let population = islands.get(island)
    if (!population) {
      population = { count: { rabbit: 0, deer: 0, wolf: 0, ibex: 0, beaver: 0, fox: 0 },
        eligible: { rabbit: [], deer: [], wolf: [], ibex: [], beaver: [], fox: [] } }
      islands.set(island, population)
    }
    const species = animal.species
    population.count[species]++
    if (population.count[species] < lifeHistory[species].maxPopulation && !disturbed.has(animal) &&
        !personalBarrier(world, animal) && (!(species === 'beaver' || species === 'ibex') || inAnimalHabitat(world, species, animal.x, animal.y))) {
      population.eligible[species].push(animal)
    }
  }
  for (const [island, { count, eligible }] of islands) {
    for (const species of animalSpecies) {
      const adults = eligible[species], limits = lifeHistory[species]
      if (adults.length < 2 || count[species] >= limits.maxPopulation) continue
      const capacity = capacityFor(world, island, species, count).total
      for (let i = 0; i < adults.length && count[species] < capacity; i++) {
        const first = adults[i]
        if (first.reproductionCooldown) continue
        for (let j = i + 1; j < adults.length; j++) {
          const second = adults[j]
          if (second.reproductionCooldown || related(first, second) ||
              !withinPairRange(first, second) || !crossesLand(world, first, second, island)) continue
          const site = birthSite(world, first, second)
          if (!site) continue
          giveBirth(world, first, second, site, at)
          count[species]++
          break
        }
      }
    }
  }
}
