import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Animal, Position, World } from '../src/types/simulation'
import type { WeatherConditions } from '../src/engine/climate'
import { canHarvestMeat } from '../src/engine/cooking'
import { advanceScents, scentResponse, wolfOdorAt, MAX_WOLF_SCENTS } from '../src/engine/scent'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { windDirectionAt } from '../src/engine/wind'

const dry: WeatherConditions = { season: 'summer', weather: 'clear', temperature: 18, windKph: 30 }
const center = { x: 25.5, y: 25.5 }
const stable = () => 0.5

function meadow(): World {
  return { width: 52, height: 52, seed: 33, randomState: 33, elapsedSeconds: 0,
    tiles: Array.from({ length: 52 * 52 }, () => ({ biome: 'grass', island: 'main', elevation: 0.2 })),
    islands: [{ id: 'main', name: 'Prairie', ...center }], humans: [], animals: [], resources: [], nextHumanId: 1, maxGeneration: 1 }
}

function alongWind(distance: number): Position {
  const wind = windDirectionAt(33, 0)
  return { x: center.x + distance * wind.x, y: center.y + distance * wind.y }
}

test('un cerf écourte son repas sous le vent d’un passage de loup déjà terminé', () => {
  function run(distance: number) {
    const world = meadow()
    world.animals.push({ id: 'animal-1', species: 'wolf', kind: 'predator', ...center })
    advanceScents(world, dry, 0.25)
    const deer: Animal = { id: 'animal-2', kind: 'prey', species: 'deer', breedingReserve: 0.2, ...alongWind(distance) }
    world.animals = [deer]
    world.elapsedSeconds += 0.25
    updateWildlife(world, 0.25, stable, undefined, dry)
    return deer
  }
  const downwind = run(8), upwind = run(-8)
  assert.equal(downwind.breedingReserve, 0.2)
  assert.ok(downwind.logs?.some(line => line.includes('odeur de loup')))
  assert.ok((upwind.breedingReserve ?? 0) > 0.2)
  assert.ok(!upwind.logs?.some(line => line.includes('odeur de loup')))
})

test('le vent déplace le signal et la pluie efface plus vite les marques déjà présentes', () => {
  const world = meadow()
  world.wolfScents = [{ ...center, strength: 1, at: 0 }]
  const east = advanceScents(world, dry, 0.25, { x: 1, y: 0 })
  const nose = { x: center.x + 7, y: center.y }
  assert.ok(wolfOdorAt(east, nose).strength > 0.13)
  assert.equal(wolfOdorAt({ ...east, wind: { x: -1, y: 0 } }, nose).strength, 0)
  assert.equal(wolfOdorAt({ ...east, windKph: 0 }, nose).strength, 0)
  const rain = structuredClone(world)
  advanceScents(rain, { ...dry, weather: 'rain' }, 9)
  advanceScents(world, dry, 9)
  assert.ok(world.wolfScents?.length)
  assert.equal(rain.wolfScents, undefined)
  const resumed = structuredClone(world)
  updateWildlife(world, 40, stable, undefined, dry)
  updateWildlife(resumed, 40, stable, undefined, dry)
  assert.deepEqual(resumed, world)
  assert.equal(world.wolfScents, undefined)
})

test('un renard affamé remonte une odeur de chair et deux charognards partagent un stock fini', () => {
  const world = meadow()
  const fox: Extract<Animal, { kind: 'predator' }> = { id: 'animal-1', species: 'fox', kind: 'predator', hunger: 80, ...alongWind(8) }
  world.animals.push(fox)
  const body = { sourceId: 'animal-3', species: 'deer' as const, decay: 0.05, ...center }
  world.remains = [body]
  const before = Math.hypot(fox.x - center.x, fox.y - center.y)
  updateWildlife(world, 0.25, stable, undefined, dry)
  assert.ok(Math.hypot(fox.x - center.x, fox.y - center.y) < before)
  assert.ok(fox.logs?.some(line => line.includes('odeur de viande')))
  assert.ok(canHarvestMeat(body))
  Object.assign(fox, center)
  const second: Extract<Animal, { kind: 'predator' }> = { id: 'animal-2', kind: 'predator', species: 'fox', hunger: 80, ...center }
  world.animals.push(second)
  updateWildlife(world, 0.25, stable, undefined, dry)
  assert.ok((fox.hunger ?? 100) < 55)
  assert.ok((second.hunger ?? 0) >= 80)
  assert.equal(canHarvestMeat(body), false)
  assert.ok(fox.logs?.some(line => line.includes('mangé une portion')))
  assert.ok(!second.logs?.some(line => line.includes('mangé une portion')))
})

test('une odeur de loup assez forte interrompt la recherche du renard et un lac empêche le prélèvement', () => {
  const world = meadow()
  const fox: Extract<Animal, { kind: 'predator' }> = { id: 'animal-1', species: 'fox', kind: 'predator', hunger: 80, ...center }
  world.animals = [fox]
  const body = { sourceId: 'animal-9', species: 'rabbit' as const, decay: 0, ...center }
  world.remains = [body]
  world.wolfScents = [{ ...center, strength: 1, at: 0 }]
  const field = advanceScents(world, dry, 0.25)
  assert.equal(scentResponse(world, fox, field)?.step, 1)
  assert.ok(canHarvestMeat(body))
  delete world.wolfScents
  body.x = 27.01
  fox.x = 25.99
  world.tiles[25 * world.width + 26].freshwater = 'lake'
  scentResponse(world, fox, advanceScents(world, dry, 0.25))
  assert.ok(canHarvestMeat(body))
})

test('les marques de toute la population restent bornées et les parties sans traces gardent leur historique vierge', () => {
  const world = meadow()
  updateWildlife(world, 0.25, stable, undefined, dry)
  assert.ok(!Object.hasOwn(world, 'wolfScents'))
  world.animals = Array.from({ length: MAX_WOLF_SCENTS + 2 }, (_, index) => ({ kind: 'predator' as const,
    species: 'wolf' as const, id: `animal-${index + 1}`, x: (index % 10) * 2 + 0.5, y: Math.floor(index / 10) * 2 + 0.5 }))
  advanceScents(world, dry, 0.25)
  assert.equal(world.wolfScents?.length, MAX_WOLF_SCENTS)
})

test('un cerf reprend son repas face à la même odeur et réexamine une marque devenue plus forte', () => {
  const world = meadow()
  world.elapsedSeconds = 1
  const deer: Animal = { id: 'animal-2', kind: 'prey', species: 'deer', breedingReserve: 0.2, ...center }
  world.animals = [deer]
  world.wolfScents = [{ ...center, strength: 0.55, at: 1 }]
  updateWildlife(world, 0.25, stable, undefined, dry)
  assert.ok(deer.scentWatch)
  assert.equal(deer.breedingReserve, 0.2)
  world.elapsedSeconds = 3
  const resumed = structuredClone(world)
  const naive = structuredClone(world)
  delete naive.animals[0].scentWatch
  for (const w of [world, resumed, naive]) updateWildlife(w, 0.25, stable, undefined, dry)
  assert.ok((deer.breedingReserve ?? 0) > 0.2)
  assert.equal(naive.animals[0].breedingReserve, 0.2)
  assert.deepEqual(resumed, world)
  const fed = deer.breedingReserve
  world.elapsedSeconds += 0.25
  // A fresh passing wolf renewed the strength at the same spot.
  world.wolfScents[0].strength = 1
  world.wolfScents[0].at = world.elapsedSeconds
  updateWildlife(world, 0.25, stable, undefined, dry)
  assert.equal(deer.breedingReserve, fed)
  assert.equal(deer.scentWatch.at, world.elapsedSeconds)
})
