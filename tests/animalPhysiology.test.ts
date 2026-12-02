import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Animal, World } from '../src/types/simulation'
import { advanceAnimalLife, feedAnimal } from '../src/engine/animalSociety'
import { animalEnergy, animalThirst, freshBank } from '../src/engine/animalPhysiology'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import { worldCaves } from '../src/engine/caves'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import type { WeatherConditions } from '../src/engine/climate'

const mild: WeatherConditions = { season: 'spring', weather: 'clear', temperature: 14 }
const hot: WeatherConditions = { season: 'summer', weather: 'clear', temperature: 45 }
const cold: WeatherConditions = { season: 'winter', weather: 'snow', temperature: -45 }
function meadow(...animals: Animal[]): World {
  const width = 17, height = 11
  return { width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 1, maxGeneration: 1,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [], resources: [], animals, islands: [{ id: 'main', name: 'Prairie', x: 8.5, y: 5.5 }] }
}
function herbivore(species: 'rabbit' | 'deer' | 'ibex' = 'deer'): Animal {
  return { kind: 'prey', species, id: 'animal-1', age: 2, x: 7.5, y: 5.5 }
}

test('métabolisme mesuré par jour : un ancien animal et une reprise fractionnée suivent la même évolution', () => {
  const first = herbivore(), second = herbivore(), a = meadow(first), b = meadow(second)
  assert.equal(animalThirst(first), 20)
  assert.equal(animalEnergy(first), 90)
  advanceAnimalLife(a, SECONDS_PER_DAY, mild)
  for (let i = 0; i < 50; i++) advanceAnimalLife(b, SECONDS_PER_DAY / 50, mild)
  for (const key of ['age','hunger','thirst','thermalLoad','energy'] as const) {
    assert.ok(Math.abs((first[key] ?? 0) - (second[key] ?? 0)) < 1e-8, key)
  }
  assert.equal(first.hunger, 54)
  assert.equal(first.thirst, 50)
  assert.equal(first.thermalLoad, 0)
  assert.equal(first.energy, 84)
})

test('même température : les espèces ont des sensibilités différentes et la couverture de la grotte modifie le bilan', () => {
  const warm = { ...mild, temperature: 25 }
  const deer = herbivore('deer'), ibex = herbivore('ibex')
  advanceAnimalLife(meadow(deer), 25, warm)
  advanceAnimalLife(meadow(ibex), 25, warm)
  assert.ok((ibex.thermalLoad ?? 0) > (deer.thermalLoad ?? 0))
  const sheltered = herbivore(), field = meadow(sheltered)
  field.tiles[5 * field.width + 7].biome = 'rock'
  assert.ok(worldCaves(field).length)
  advanceAnimalLife(field, SECONDS_PER_DAY, hot)
  const exposed = herbivore()
  advanceAnimalLife(meadow(exposed), SECONDS_PER_DAY, hot)
  assert.ok((exposed.health ?? 100) < 100 && (exposed.thirst ?? 0) > (sheltered.thirst ?? 0))
  assert.equal(sheltered.health ?? 100, 100)
})

test('l’accès à la berge est terrestre ; mer, chenal et source réellement franchissable produisent des choix différents', () => {
  const body = herbivore(), world = meadow(body)
  body.thirst = 90
  const y = Math.floor(body.y)
  for (let row = 0; row < world.height; row++) world.tiles[row * world.width + 8] = { island: null, biome: 'shallow_water', elevation: 0 }
  world.tiles[y * world.width + 9].freshwater = 'spring'
  assert.equal(freshBank(world, body, 'main'), undefined)
  world.tiles[y * world.width + 4].freshwater = 'lake'
  world.hydrologyVersion = 1
  const bank = freshBank(world, body, 'main')
  assert.ok(bank && bank.x >= 5 && bank.x < 5.01)
  for (let i = 0; i < 18; i++) {
    updateWildlife(world, 0.25, () => 0.5, undefined, mild)
    world.elapsedSeconds += 0.25
  }
  assert.equal(body.bodyActivity, 'drinking')
  assert.ok((body.thirst ?? 100) < 86 && body.x >= 5)
  assert.ok(body.logs?.some(entry => entry.includes('boire de l’eau douce')))
  const before = body.thirst ?? 0
  feedAnimal(body, 3)
  assert.ok((body.thirst ?? 100) < before)
})

test('un jeune sans parent peut boire ; fatigue, repos, chaleur et déshydratation ont des conséquences physiques', () => {
  const pup: Animal = { kind: 'predator', species: 'wolf', age: 0, id: 'animal-1', x: 7.5, y: 5.5, thirst: 82 }
  const den = meadow(pup)
  den.tiles[5 * den.width + 7].freshwater = 'spring'
  updateWildlife(den, 1, () => 0.5, undefined, mild)
  assert.equal(pup.bodyActivity, 'drinking')
  assert.ok((pup.thirst ?? 100) < 82)
  const tired = herbivore(), field = meadow(tired)
  tired.energy = 10
  updateWildlife(field, 3, () => 0.5, undefined, mild)
  assert.equal(tired.bodyActivity, 'resting')
  assert.ok((tired.energy ?? 0) > 10)
  const outcomes = [
    { weather: hot, load: 100, thirst: 0, reason: 'hyperthermie' },
    { weather: cold, load: -100, thirst: 0, reason: 'hypothermie' },
    { weather: mild, load: 0, thirst: 100, reason: 'déshydratation' },
  ]
  for (const outcome of outcomes) {
    const body = herbivore(), world = meadow(body)
    body.health = 1
    body.thirst = outcome.thirst
    body.thermalLoad = outcome.load
    advanceAnimalLife(world, 8, outcome.weather)
    assert.equal(world.animals.length, 0)
    assert.ok(world.familyArchive?.[0].death?.cause.includes(outcome.reason))
    assert.equal(world.remains?.length, 1)
  }
})

test('un animal déjà échauffé se dirige vers un refuge voisin qui améliore réellement son exposition', () => {
  const body = herbivore(), world = meadow(body)
  world.tiles[5 * world.width + 12].biome = 'rock'
  body.thermalLoad = 58
  const start = body.x
  updateWildlife(world, 0.5, () => 0.5, undefined, hot)
  assert.ok(body.x > start)
  for (let i = 0; i < 15; i++) {
    world.elapsedSeconds += 0.5
    updateWildlife(world, 0.5, () => 0.5, undefined, hot)
  }
  assert.equal(body.bodyActivity, 'sheltering')
  assert.ok((body.thermalLoad ?? 100) < 60)
})

test('la même journée réellement jouée à ×1 et ×50 conserve les actions et l’état corporel', () => {
  const animal = herbivore()
  animal.thirst = 74
  const world = meadow(animal)
  world.tiles[5 * world.width + 7].freshwater = 'spring'
  const first = new SimulationEngine(world), fast = new SimulationEngine(structuredClone(world))
  first.setSpeed(1)
  fast.setSpeed(50)
  first.advance(SECONDS_PER_DAY)
  fast.advance(SECONDS_PER_DAY / 50)
  assert.deepEqual(fast.world.animals, first.world.animals)
  assert.deepEqual(fast.world.familyArchive, first.world.familyArchive)
  assert.ok(first.world.animals[0].logs?.some(line => line.includes('boire de l’eau douce')))
})

test('un même foyer réchauffe un animal transi et aggrave la chaleur d’un autre sans brûlure de contact', () => {
  function after(temperature: number, lit: boolean) {
    const deer = herbivore(), world = meadow(deer)
    if (lit) world.fires = [{ cell: 5 * world.width + 8, fuel: 1, intensity: 1, hearth: true }]
    advanceAnimalLife(world, 10, { ...mild, temperature })
    assert.equal(deer.health ?? 100, 100)
    return deer
  }
  assert.ok(after(-15, true).thermalLoad! > after(-15, false).thermalLoad!)
  assert.ok(after(25, true).thermalLoad! > after(25, false).thermalLoad!)
  assert.ok(after(25, true).thirst! > after(25, false).thirst!)
})
