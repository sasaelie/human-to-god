import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { refreshCaveResidents, shelteredCave, worldCaves } from '../src/engine/caves'
import type { WeatherConditions } from '../src/engine/climate'
import { createFounder } from '../src/engine/mapGenerator'
import { tryHuntPrey, updateWildlife } from '../src/engine/systems/wildlifeSystem'
import type { Animal, World } from '../src/types/simulation'

const snow: WeatherConditions = { season: 'winter', weather: 'snow', temperature: -5 }
const summer: WeatherConditions = { season: 'summer', weather: 'clear', temperature: 22 }
const still = () => 0.5

function clearing(): World {
  const width = 13, height = 11
  return {
    width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 1, maxGeneration: 1,
    islands: [{ id: 'main', name: 'Prairie', x: 6.5, y: 5.5 }],
    tiles: Array.from({ length: width * height }, (_, i) => i === 5 * width + 6
      ? { biome: 'rock', island: 'main', elevation: 0.65 } : { biome: 'grass', island: 'main', elevation: 0.25 }),
    humans: [], animals: [], resources: [],
  }
}

function tick(world: World, weather: WeatherConditions) {
  const dt = 0.05
  updateWildlife(world, dt, still, undefined, weather)
  world.elapsedSeconds += dt
}

test('le lapin et le renard rassasié peuvent rejoindre la même sorte de refuge pendant une chute de neige', () => {
  for (const species of ['rabbit', 'fox'] as const) {
    const world = clearing(), summerWorld = clearing()
    const [cave] = worldCaves(world)
    assert.ok(cave)
    const start = { id: 'animal-1', x: cave.x - 3.2, y: cave.y, motion: { heading: Math.PI, biteCooldown: 0, wanderRemaining: 3 } }
    const animal: Animal = species === 'rabbit' ? { ...start, kind: 'prey', species } :
      { ...start, kind: 'predator', species, hunger: 0 }
    world.animals.push(animal)
    summerWorld.animals.push(structuredClone(animal))
    for (let i = 0; i < 50; i++) { tick(world, snow); tick(summerWorld, summer) }
    assert.equal(shelteredCave(world, animal)?.id, cave.id)
    assert.equal(shelteredCave(summerWorld, summerWorld.animals[0]), undefined)
    const visitor = createFounder('human-1', 'Ayla', { x: cave.x, y: cave.y }, still)
    world.humans.push(visitor)
    const before = animal.x
    for (let i = 0; i < 15; i++) tick(world, snow)
    assert.ok(animal.x < before)
    assert.equal(shelteredCave(world, animal), undefined)
  }
})

test('un loup qui poursuit un occupant ne peut pas prendre une vingt-et-unième place dans la grotte', () => {
  const world = clearing(), [cave] = worldCaves(world)
  assert.ok(cave)
  for (let i = 0; i < cave.capacity; i++) {
    world.humans.push(createFounder(`human-${i + 1}`, 'Habitant', { x: cave.x, y: cave.y }, still))
  }
  const wolf: Animal = { kind: 'predator', species: 'wolf', id: 'animal-1', x: cave.x - cave.radius - 0.1, y: cave.y, hunger: 90 }
  world.animals.push(wolf)
  refreshCaveResidents(world)
  for (let i = 0; i < 30; i++) {
    tick(world, snow)
    assert.ok(Math.hypot(wolf.x - cave.x, wolf.y - cave.y) >= cave.radius)
    assert.equal(shelteredCave(world, wolf), undefined)
  }
  for (const resident of world.humans) assert.equal(shelteredCave(world, resident)?.id, cave.id)
})

test('une grosse prise conserve une portion de chair après le repas du chasseur, une petite est consommée', () => {
  for (const species of ['rabbit', 'deer'] as const) {
    for (const hunterKind of ['wolf', 'human']) {
      const world = clearing()
      const prey: Animal = { kind: 'prey', species, id: 'animal-2', x: 6.5, y: 5.5 }
      world.animals.push(prey)
      if (hunterKind === 'wolf') {
        world.animals.push({ kind: 'predator', species: 'wolf', id: 'animal-1', x: prey.x, y: prey.y, hunger: 90 })
        tick(world, snow)
      } else {
        const human = createFounder('human-1', 'Ayla', { x: prey.x, y: prey.y }, still)
        world.humans.push(human)
        assert.ok(tryHuntPrey(world, human, prey, () => 0))
      }
      const body = world.remains?.find(body => body.sourceId === prey.id)
      assert.ok(body)
      assert.equal(body.meatTaken === true, species === 'rabbit')
    }
  }
})
