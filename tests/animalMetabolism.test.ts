import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { advanceAnimalLife, animalHunger, breedAnimals, feedAnimal, graze } from '../src/engine/animalSociety'
import { CAVE_CAPACITY, caveOccupancy, refreshCaveResidents, worldCaves } from '../src/engine/caves'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { availableForage, takeForage } from '../src/engine/forage'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { createFounder } from '../src/engine/mapGenerator'
import type { Animal, World } from '../src/types/simulation'

const spring = { season: 'spring', weather: 'clear', temperature: 18 } as const
function worldFor(...animals: Animal[]): World {
  const width = 25, height = 8
  return { width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 1, maxGeneration: 1,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [], resources: [], animals, islands: [{ id: 'main', name: 'Prairie', x: 10, y: 4 }] }
}

function deer(): Extract<Animal, { kind: 'prey' }> {
  return { id: 'animal-1', kind: 'prey', species: 'deer', x: 4.5, y: 4.5, age: 2 }
}
function wolf(): Extract<Animal, { kind: 'predator' }> {
  return { id: 'animal-2', kind: 'predator', species: 'wolf', x: 4.5, y: 4.5, age: 2 }
}

test('la dépense corporelle et la mort de faim progressent aussi pour un herbivore', () => {
  for (const body of [deer(), wolf()]) {
    const world = worldFor(body)
    body.hunger = 99
    body.health = 2
    body.breedingReserve = 0.6
    world.elapsedSeconds = 12
    advanceAnimalLife(world, 1)
    assert.equal(body.health, 2, 'le jeûne ne blesse pas avant épuisement')
    assert.ok(animalHunger(body) > 99 && animalHunger(body) < 100)
    world.elapsedSeconds++
    advanceAnimalLife(world, 12)
    assert.equal(body.health, 0)
    assert.equal(world.animals.length, 0)
    assert.equal(world.remains?.[0].sourceId, body.id)
    const death = world.familyArchive?.find(record => record.id === body.id)?.death
    assert.ok(death && death.cause === 'de faim' && death.at > 20 && death.at < 23)
    assert.ok(world.journal?.some(entry => entry.message.includes('de faim')))
    advanceAnimalLife(world, 10)
    assert.equal(world.remains?.length, 1)
  }
})

test('brouter débite le sol même avec des réserves reproductives pleines ; une bouchée ne compte jamais deux fois', () => {
  const body = deer(), carnivore = wolf(), world = worldFor(body, carnivore)
  body.hunger = 20
  body.breedingReserve = 1
  const stock = availableForage(world, body)
  const taken = graze(world, body, 10)
  assert.ok(taken > 0 && Math.abs(stock - availableForage(world, body) - taken) < 1e-8)
  assert.equal(body.hunger, 5)
  assert.equal(body.breedingReserve, 1)
  body.breedingReserve = 0
  graze(world, body, 10)
  assert.equal(body.hunger, 0)
  assert.ok(Math.abs((body.breedingReserve ?? 0) - 0.1) < 1e-8)
  takeForage(world, body, 1)
  body.hunger = 80
  assert.equal(graze(world, body, 100), 0)
  assert.equal(body.hunger, 80)
  assert.equal(graze(world, carnivore, 100), 0)
  carnivore.hunger = 80
  carnivore.breedingReserve = 0
  feedAnimal(carnivore, 35)
  assert.equal(carnivore.hunger, 45)
  assert.equal(carnivore.breedingReserve, 0)
})

test('un adulte affamé malgré sa réserve ne se reproduit pas ; un jeune dépendant reçoit un transfert réel à portée', () => {
  const first = deer(), second = { ...deer(), id: 'animal-3', x: 5.5 }
  const pasture = worldFor(first, second)
  second.hunger = 95
  breedAnimals(pasture, new Set())
  assert.equal(pasture.animals.length, 2)
  second.hunger = 0
  breedAnimals(pasture, new Set())
  assert.equal(pasture.animals.length, 3)

  const parent = wolf(), pup = wolf()
  parent.hunger = 15
  pup.id = 'animal-4'
  pup.age = 0.5
  pup.hunger = 80
  pup.parentIds = [parent.id, 'animal-5']
  const den = worldFor(parent, pup)
  updateWildlife(den, 1, () => 0.5, undefined, spring)
  assert.ok(pup.hunger < 80 && parent.hunger > 16)
  assert.ok(Math.abs(parent.hunger + pup.hunger - 95.88) < 1e-8, 'seul le métabolisme des deux individus change la somme')
})

test('la faim peut faire quitter un pâturage épuisé ; une capture conserve sa cause', () => {
  const body = deer(), pasture = worldFor(body)
  body.hunger = 85
  body.motion = { heading: 0, wanderRemaining: 0, biteCooldown: 0 }
  for (const tile of pasture.tiles) tile.biome = 'rock'
  pasture.tiles[4 * pasture.width + 3].biome = 'grass'
  updateWildlife(pasture, 1, () => 0.5, undefined, spring)
  assert.ok(body.x < 4.5)
  const hunter = wolf()
  hunter.hunger = 90
  hunter.x = body.x
  pasture.animals.push(hunter)
  updateWildlife(pasture, 0.1, () => 0.5, undefined, spring)
  assert.ok(!pasture.animals.includes(body))
  assert.ok(pasture.familyArchive?.find(record => record.id === body.id)?.death?.cause.includes('Loup n°2'))
})

test('un recensement différé vérifie les adultes encore en vie après les autres effets du tick', () => {
  const first = deer(), second = { ...deer(), id: 'animal-3', x: 5.5 }
  const pasture = worldFor(first, second)
  const pending: Array<() => void> = []
  updateWildlife(pasture, 0.05, () => 0.5, undefined, spring,
    (disturbed, at) => pending.push(() => breedAnimals(pasture, disturbed, at)))
  assert.equal(pasture.animals.length, 2)
  assert.equal(pending.length, 1)
  pasture.animals.pop()
  pending[0]()
  assert.equal(pasture.animals.length, 1)
})

test('un petit gibier peut financer la reproduction sans déclencher une attaque sur un humain proche', () => {
  const parent = wolf()
  parent.hunger = 25
  parent.breedingReserve = 0
  const pasture = worldFor(parent)
  const person = createFounder('human-1', 'Ayo', { x: parent.x, y: parent.y }, () => 0.5)
  pasture.humans.push(person)
  assert.equal(updateWildlife(pasture, 0.05, () => 0.5, undefined, spring).length, 0)
  assert.equal(person.health, 100)
  const rabbit = deer()
  rabbit.species = 'rabbit'
  rabbit.x = parent.x
  rabbit.y = parent.y
  pasture.animals.push(rabbit)
  updateWildlife(pasture, 0.05, () => 0.5, undefined, spring)
  assert.ok(!pasture.animals.includes(rabbit))
  assert.equal(person.health, 100)
  assert.equal(parent.hunger, 0)
  assert.ok(parent.breedingReserve > 0 && parent.breedingReserve < 0.5)
})

test('une naissance animale utilise une place réellement libre dans une grotte partagée avec les humains', () => {
  for (const free of [0, 1]) {
    const adults = Array.from({ length: 4 }, (_, index) => ({ ...deer(), id: `animal-${index + 1}` }))
    const world = worldFor(...adults)
    world.tiles[4 * world.width + 4].biome = 'rock'
    const [cave] = worldCaves(world)
    assert.ok(cave)
    world.humans = Array.from({ length: CAVE_CAPACITY - adults.length - free }, (_, i) =>
      createFounder(`human-${i + 1}`, `Habitant ${i + 1}`, { x: cave.x, y: cave.y }, () => 0.5))
    refreshCaveResidents(world)
    assert.equal(caveOccupancy(world, cave), cave.capacity - free)
    breedAnimals(world, new Set())
    const children = world.animals.filter(animal => animal.parentIds)
    assert.equal(children.length, free)
    assert.equal(caveOccupancy(world, cave), cave.capacity)
    assert.ok(children.every(child => world.caveResidents?.[cave.id]?.includes(child.id)))
    assert.equal(world.journal?.filter(entry => entry.newbornId).length ?? 0, free)
    assert.equal(adults.filter(adult => (adult.breedingReserve ?? 1) < 1).length, free * 2)
  }
})

test('seule une vague qui blesse réellement le couple interrompt sa reproduction pendant le pas', () => {
  for (const exposed of [true, false]) {
    const first = deer(), second = { ...deer(), id: 'animal-3', x: 5.5 }
    const world = worldFor(first, second)
    world.elapsedSeconds = 0.95
    for (const tile of world.tiles) tile.elevation = 0.1
    const x = exposed ? 3.5 : 15.5
    const cell = 4 * world.width + Math.floor(x)
    world.tiles[cell] = { biome: 'deep_water', island: null, elevation: -1 }
    world.tsunamis = [{ x, y: 4.5, startedAt: 0.75, charge: 0.25, step: 0, front: [cell], visited: [cell] }]
    const engine = new SimulationEngine(world)
    engine.advance(0.05)
    assert.equal((first.health ?? 100) < 100, exposed)
    assert.ok((first.health ?? 100) > 35 && (second.health ?? 100) === 100)
    assert.equal(world.animals.filter(animal => animal.parentIds).length, exposed ? 0 : 1)
    if (exposed) assert.equal(first.reproductionCooldown ?? 0, 0)
  }
})
