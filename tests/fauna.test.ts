import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { advanceAnimalLife, breedAnimals, graze, inspectAnimalBreeding } from '../src/engine/animalSociety'
import { markBurned } from '../src/engine/burnScars'
import { inAnimalHabitat } from '../src/engine/fauna'
import { availableForage, pruneForage, takeForage } from '../src/engine/forage'
import { updateSurfaceMoisture } from '../src/engine/climate'
import { applyGodPower } from '../src/engine/godPowers'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { isPredatorSpecies, type Animal, type AnimalSpecies, type World } from '../src/types/simulation'

function pasture(): World {
  const width = 25, height = 14
  return { width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 1, maxGeneration: 1,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [], animals: [], resources: [], islands: [{ id: 'main', name: 'Prairie', x: 10, y: 7 }] }
}

function add(world: World, species: AnimalSpecies, x = 4.5, y = 5.5) {
  const start = { id: `animal-${world.animals.length + 1}`, x, y, motion: { heading: 0, wanderRemaining: 3, biteCooldown: 0 } }
  const animal: Animal = isPredatorSpecies(species) ? { ...start, kind: 'predator', species, hunger: 90 } : { ...start, kind: 'prey', species }
  world.animals.push(animal)
  return animal
}

test('la création divine respecte l’espèce et les nouveaux fondateurs démarrent dans leur habitat', () => {
  for (const seed of [1, 4, 42]) {
    const world = generateWorld(seed)
    for (const species of ['ibex', 'beaver', 'fox'] as const) {
      const group = world.animals.filter(animal => animal.species === species)
      assert.ok(group.length >= 2, `${species} graine ${seed}`)
      assert.ok(group.every(a => inAnimalHabitat(world, species, a.x, a.y)))
    }
  }
  const world = pasture(), point = { x: 8.5, y: 4.5 }
  for (const species of ['ibex', 'beaver', 'fox'] as const) {
    const command = species === 'fox' ? { power: 'spawn_predator', species } as const : { power: 'spawn_prey', species } as const
    assert.ok(applyGodPower(world, { ...command, radius: 1, point }, () => 0).ok)
    assert.equal(world.animals.at(-1)?.species, species)
  }
})

test('le renard évite un humain même affamé et ignore cerf, castor et bouquetin ; seul le lapin nourrit la chasse', () => {
  const world = pasture(), fox = add(world, 'fox', 10)
  const rabbit = add(world, 'rabbit', 10.1)
  world.humans.push(createFounder('human-1', 'Ayo', { x: 9.8, y: 5.5 }, () => 0.5))
  assert.equal(updateWildlife(world, 0.1, () => 0.1).length, 0)
  assert.ok(fox.x > 10 && world.animals.includes(rabbit))
  assert.equal(world.humans[0].health, 100)
  world.humans = []
  for (const species of ['deer', 'ibex', 'beaver'] as const) add(world, species, fox.x)
  rabbit.x = fox.x + 0.5
  updateWildlife(world, 0.1, () => 0.1)
  assert.ok(!world.animals.includes(rabbit) && world.animals.length === 4)
  assert.equal(world.remains?.[0].species, 'rabbit')
  assert.ok(fox.kind === 'predator' && (fox.hunger ?? 100) < 40)
})

test('le loup se nourrit des nouvelles proies selon leur gabarit et laisse leurs dépouilles', () => {
  const eat = (species: 'ibex' | 'beaver') => {
    const world = pasture(), wolf = add(world, 'wolf')
    add(world, species)
    updateWildlife(world, 0.05, () => 0.5)
    assert.equal(world.remains?.[0].species, species)
    assert.ok(wolf.kind === 'predator')
    return wolf.hunger ?? 100
  }
  assert.ok(eat('ibex') < eat('beaver'))
})

test('les spécialistes ont besoin de leur habitat pour se reproduire ; leurs descendants et dépouilles gardent leur espèce', () => {
  for (const species of ['ibex', 'beaver', 'fox'] as const) {
    const world = pasture(), first = add(world, species), second = add(world, species, 5.5)
    first.hunger = second.hunger = 20
    if (species !== 'fox') {
      breedAnimals(world, new Set())
      assert.equal(world.animals.length, 2)
      const tiles = world.tiles.map(tile => ({ ...tile }))
      for (let x = 0; x < world.width; x++) {
        const tile = tiles[4 * world.width + x]
        if (species === 'beaver') tile.freshwater = 'lake'
        else tile.biome = 'rock'
      }
      world.tiles = tiles
    } else for (let i = 0; i < 6; i++) add(world, 'rabbit', 21.5 + (i % 3), 9 + Math.floor(i / 3))
    assert.ok(inspectAnimalBreeding(world, first).partner)
    breedAnimals(world, new Set())
    const child = world.animals.find(a => a.parentIds?.[0] === first.id && a.parentIds[1] === second.id)
    assert.ok(child)
    assert.equal(child.species, species)
    assert.equal(child.generation, 2)
    first.age = 100
    advanceAnimalLife(world, 0.05)
    assert.equal(world.remains?.find(body => body.sourceId === first.id)?.species, species)
    assert.equal(world.familyArchive?.find(record => record.id === first.id)?.species, species)
  }
})

test('les herbivores se partagent un stock de fourrage borné, qui repousse et survit à la reprise', () => {
  const world = pasture()
  const first = add(world, 'deer'), second = add(world, 'rabbit')
  first.breedingReserve = second.breedingReserve = 0
  graze(world, first, 40)
  graze(world, second, 40)
  assert.ok(Math.abs((first.breedingReserve ?? 0) - 0.6) < 1e-8)
  assert.ok(Math.abs((second.breedingReserve ?? 0) - 0.4) < 1e-8)
  assert.equal(availableForage(world, first), 0)
  const restored = structuredClone(world)
  restored.elapsedSeconds = 100
  assert.equal(availableForage(restored, first), 0.3)
  graze(restored, restored.animals[1], 100)
  assert.equal(availableForage(restored, first), 0)
  assert.equal(availableForage(world, first), 0)
  restored.elapsedSeconds = 10000
  assert.equal(availableForage(restored, first), 1)
  pruneForage(restored)
  assert.equal(restored.foragePatches?.length, 0)
  const cell = Math.floor(first.y) * world.width + Math.floor(first.x)
  markBurned(world, cell)
  assert.equal(availableForage(world, first, 10000), 0)
  world.tiles[cell + 1].biome = 'rock'
  assert.equal(availableForage(world, { x: first.x + 1, y: first.y }), 0)
})

test('une foule conserve les égalités, la visibilité et les déplacements entre cases de voisinage', () => {
  const world = pasture(), wolf = add(world, 'wolf', 11, 5.5)
  const person = (i: number, x: number) => createFounder(`human-${i}`, `Témoin ${i}`, { x, y: 5.5 }, () => 0.6)
  const left = person(1, 10.5), right = person(2, 11.5)
  world.humans = [left, right, ...Array.from({ length: 25 }, (_, i) => person(i + 3, 24.5))]
  assert.equal(updateWildlife(world, 0.05, () => 0)[0].humanId, right.id)
  assert.ok(wolf.motion)
  wolf.motion.biteCooldown = 0
  right.x = 24.5
  const moved = world.humans.at(-1)!
  moved.x = 10.5
  assert.equal(updateWildlife(world, 0.05, () => 0)[0].humanId, moved.id)
  wolf.motion.biteCooldown = 0
  moved.health = 0
  assert.equal(updateWildlife(world, 0.05, () => 0)[0].humanId, left.id)
  wolf.motion.biteCooldown = 0
  world.tiles[5 * world.width + 10].freshwater = 'lake'
  assert.equal(updateWildlife(world, 0.05, () => 0).length, 0)
})

test('la neige couvre le fourrage restant, puis le dégel le rend à nouveau accessible', () => {
  const world = generateWorld(371)
  const cell = world.tiles.findIndex(tile => tile.island !== null && tile.biome === 'grass' && !tile.freshwater)
  assert.ok(cell >= 0)
  const spot = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
  assert.equal(takeForage(world, spot, 0.2), 0.2)
  updateSurfaceMoisture(world, { season: 'winter', weather: 'snow', temperature: -10 }, 12)
  assert.equal(availableForage(world, spot), 0)
  assert.equal(takeForage(world, spot, 1), 0)
  updateSurfaceMoisture(world, { season: 'spring', weather: 'clear', temperature: 24 }, 20)
  assert.equal(availableForage(world, spot), 0.8)
})
