import type { Animal, Human, IslandId, Position, World, WorldEventSink } from '../types/simulation'
import { PHYSIOLOGY } from './constants'
import { nextSerial } from './entityIds'
import { individualLabel } from './family'
import { isBurned } from './fireSystem'
import { recordIslandEvent } from './islandJournal'
import { leaveRemains } from './remains'
import { traversableFraction } from './terrainMovement'
import { remainingSeconds } from './time'

const lifeHistory = {
  rabbit: { maturity: 0.5, lifespan: 6, cooldown: 55, habitatPerAnimal: 14, maxPopulation: 32, signalRange: 7 },
  deer: { maturity: 1.5, lifespan: 16, cooldown: 90, habitatPerAnimal: 35, maxPopulation: 18, signalRange: 9 },
  wolf: { maturity: 2, lifespan: 12, cooldown: 110, habitatPerAnimal: 90, maxPopulation: 8, signalRange: 11 },
} as const
const breedingCost = 0.75
const pairRange = 2.8
type Species = Animal['species']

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

export function advanceAnimalLife(world: World, seconds: number): void {
  let living = 0
  for (const animal of world.animals) {
    animal.age = (animal.age ?? maturityAge(animal.species)) + seconds * PHYSIOLOGY.yearsPerSecond
    const lifespan = lifeHistory[animal.species].lifespan
    if (animal.age >= lifespan - 1e-10) {
      leaveRemains(world, animal)
      recordIslandEvent(world, 'nature', `${individualLabel(animal)} est mort de vieillesse à ${lifespan} ans.`)
      continue
    }
    if (animal.reproductionCooldown) animal.reproductionCooldown = remainingSeconds(animal.reproductionCooldown, seconds)
    if (animal.signal && animal.signal.until <= world.elapsedSeconds) delete animal.signal
    world.animals[living++] = animal
  }
  world.animals.length = living
}

function logAnimal(animal: Animal, observation: string): void {
  const logs = animal.logs ??= []
  logs.push(observation)
  if (logs.length > 6) logs.shift()
}

/** Only firsthand sightings produce a call. Hearing a call never relays it. */
export function callConspecifics(
  world: World, caller: Animal, island: IslandId, sighting: Position, peers: readonly Animal[],
  removed: ReadonlySet<Animal | Human>, emit?: WorldEventSink,
): void {
  if (world.elapsedSeconds < (caller.nextSignalAt ?? 0) || caller.signal) return
  const range = lifeHistory[caller.species].signalRange
  const hunt = caller.kind === 'predator'
  const kind = hunt ? 'hunt' : 'alarm'
  let firstListener: Animal | undefined
  let listeners = 0
  for (const peer of peers) {
    if (peer === caller || peer.species !== caller.species || peer.signal || removed.has(peer)) continue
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

interface HabitatCache {
  tiles: World['tiles']
  hydrologyVersion?: number
  burnRevision?: number
  byIsland: Record<IslandId, number>
}
const habitats = new WeakMap<World, HabitatCache>()

export function graze(world: World, animal: Animal, seconds: number): void {
  const reserve = animal.breedingReserve ?? 1
  if (reserve >= 1) return
  const cell = Math.floor(animal.y) * world.width + Math.floor(animal.x)
  const tile = world.tiles[cell]
  if ((tile.biome === 'grass' || tile.biome === 'forest') && !isBurned(world, cell)) {
    animal.breedingReserve = Math.min(1, reserve + 0.015 * seconds)
  }
}

function grazableLand(world: World): Record<IslandId, number> {
  const previous = habitats.get(world)
  if (previous?.tiles === world.tiles && previous.hydrologyVersion === world.hydrologyVersion &&
      previous.burnRevision === world.burnRevision) return previous.byIsland
  const byIsland = { main: 0, northwest: 0, southeast: 0 }
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i]
    if (tile.island && tile.freshwater !== 'lake' && (tile.biome === 'grass' || tile.biome === 'forest') && !isBurned(world, i)) {
      byIsland[tile.island]++
    }
  }
  habitats.set(world, { tiles: world.tiles, hydrologyVersion: world.hydrologyVersion, burnRevision: world.burnRevision, byIsland })
  return byIsland
}

function related(first: Animal, second: Animal): boolean {
  return !!(first.parentIds?.includes(second.id) || second.parentIds?.includes(first.id) ||
    first.parentIds?.some(id => second.parentIds?.includes(id)))
}

interface IslandPopulation {
  count: Record<Species, number>
  eligible: Record<Species, Animal[]>
}

function giveBirth(world: World, first: Animal, second: Animal): void {
  const serial = nextSerial(world.animals, 'animal-', world.nextAnimalId, world.remains)
  const parents: [string, string] = [first.id, second.id]
  const birth = {
    id: `animal-${serial}`, x: first.x, y: first.y, age: 0, parentIds: parents,
    generation: 1 + Math.max(first.generation ?? 1, second.generation ?? 1), breedingReserve: 0,
  }
  const child: Animal = first.species === 'wolf' ? { ...birth, kind: 'predator', species: 'wolf' }
    : { ...birth, kind: 'prey', species: first.species }
  world.animals.push(child)
  world.nextAnimalId = serial + 1
  for (const parent of [first, second]) {
    parent.breedingReserve = (parent.breedingReserve ?? 1) - breedingCost
    parent.reproductionCooldown = lifeHistory[parent.species].cooldown
    logAnimal(parent, `Son petit ${individualLabel(child)} est né.`)
  }
  const parentsText = `${individualLabel(first)} et ${individualLabel(second)}`
  logAnimal(child, `Ses parents sont ${parentsText}.`)
  recordIslandEvent(world, 'nature', `${parentsText} ont eu un petit, ${individualLabel(child)} (génération ${birth.generation}).`)
}

export function breedingDue(world: World, seconds: number): boolean {
  const now = world.elapsedSeconds
  return world.animals.length > 1 && (now === 0 || Math.floor(now + 1e-8) !== Math.floor(now + seconds + 1e-8))
}

/** Census once per simulated second. Only groups below their carrying capacity need pair checks. */
export function breedAnimals(world: World, disturbed: ReadonlySet<Animal>): void {
  const islands = new Map<IslandId, IslandPopulation>()
  for (const animal of world.animals) {
    const island = islandAt(world, animal)
    if (!island) continue
    let population = islands.get(island)
    if (!population) {
      population = { count: { rabbit: 0, deer: 0, wolf: 0 }, eligible: { rabbit: [], deer: [], wolf: [] } }
      islands.set(island, population)
    }
    const species = animal.species
    population.count[species]++
    if (population.count[species] < lifeHistory[species].maxPopulation && !disturbed.has(animal) && !animal.signal &&
        !animal.reproductionCooldown && (animal.age ?? maturityAge(species)) >= maturityAge(species) &&
        (animal.breedingReserve ?? 1) >= breedingCost) population.eligible[species].push(animal)
  }
  for (const [island, { count, eligible }] of islands) {
    for (const species of ['rabbit', 'deer', 'wolf'] as const) {
      const adults = eligible[species], limits = lifeHistory[species]
      if (adults.length < 2 || count[species] >= limits.maxPopulation) continue
      const habitat = 2 + Math.floor(grazableLand(world)[island] / limits.habitatPerAnimal)
      // Two prey support the first pup; larger packs need a wider prey base.
      const food = species === 'wolf' ? 2 + Math.floor((count.rabbit + count.deer) / 2) : limits.maxPopulation
      const capacity = Math.min(limits.maxPopulation, habitat, food)
      for (let i = 0; i < adults.length && count[species] < capacity; i++) {
        const first = adults[i]
        if (first.reproductionCooldown) continue
        for (let j = i + 1; j < adults.length; j++) {
          const second = adults[j]
          if (second.reproductionCooldown || related(first, second) ||
              Math.hypot(first.x - second.x, first.y - second.y) > pairRange || !crossesLand(world, first, second, island)) continue
          giveBirth(world, first, second)
          count[species]++
          break
        }
      }
    }
  }
}
