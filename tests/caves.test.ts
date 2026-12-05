import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { CAVE_CAPACITY, canEnterCave, caveAt, caveOccupancy, refreshCaveResidents, settleCaveOccupant,
  shelteredCave, validCaveResidents, worldCaves } from '../src/engine/caves'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { learnFromExposure, perceive, senseContext } from '../src/engine/systems/interactionSystem'
import { updateChemistry } from '../src/engine/chemistry'
import { coverAt, updateBodyExposure } from '../src/engine/exposure'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { applyMaterialAction, depositMaterial } from '../src/engine/materials'
import { moveHuman } from '../src/engine/systems/humanMovement'

function hillside(): World {
  const centre = { x: 6.5, y: 5.5 }
  const world: World = { width: 13, height: 11, seed: 1, elapsedSeconds: 0, randomState: 1,
    islands: [{ id: 'main', name: 'Colline', ...centre }], maxGeneration: 1, nextHumanId: 2,
    humans: [createFounder('human-1', 'Ayla', centre, () => 0.6)],
    animals: [], resources: [], objects: [],
    tiles: Array.from({ length: 143 }, () => ({ biome: 'grass', island: 'main', elevation: 0.25 })) }
  world.tiles[5 * 13 + 6] = { biome: 'rock', island: 'main', elevation: 0.65 }
  return world
}

test('les grottes du relief sont sèches, accessibles et identiques après reprise, y compris sur les îlots', () => {
  for (const seed of [7, 92, 319]) {
    const world = generateWorld(seed)
    const sites = worldCaves(world)
    assert.deepEqual(sites.map(site => site.id).sort(), ['main', 'northwest', 'southeast'])
    for (const site of sites) {
      assert.equal(caveAt(world, site.x, site.y)?.id, site.id)
      assert.equal(caveAt(world, site.x + 1, site.y)?.id, site.id)
      assert.equal(caveAt(world, site.x + site.radius + 0.1, site.y), undefined)
    }
    const main = sites[0], cell = Math.floor(main.y) * world.width + Math.floor(main.x)
    world.tiles[cell].freshwater = 'river'
    const resumed = structuredClone(world)
    assert.deepEqual(worldCaves(resumed), sites)
    assert.equal(caveAt(resumed, main.x, main.y), undefined)
    delete resumed.tiles[cell].freshwater
    assert.deepEqual(caveAt(resumed, main.x, main.y), main)
  }
})

test('vingt places au total pour humains et animaux, sans éviction ni réservation par une prévision', () => {
  const world = hillside(), cave = worldCaves(world)[0], resident = world.humans[0]
  for (let i = 1; i < CAVE_CAPACITY; i++) {
    world.animals.push({ id: `animal-${i}`, kind: 'prey', species: 'rabbit', x: cave.x, y: cave.y })
  }
  assert.equal(caveOccupancy(world, cave), CAVE_CAPACITY)
  assert.equal(world.caveResidents, undefined, 'consulter la carte en pause conserve la sauvegarde intacte')
  refreshCaveResidents(world)
  assert.equal(caveOccupancy(world, cave), CAVE_CAPACITY)
  assert.ok(shelteredCave(world, resident))
  const newcomer = createFounder('human-2', 'Kael', { x: cave.x - 2.3, y: cave.y }, () => 0.6)
  world.humans.unshift(newcomer)
  assert.equal(canEnterCave(world, newcomer, cave), false)
  const initialX = newcomer.x
  moveHuman(world, newcomer, { x: 1, y: 0 }, 0.4)
  assert.equal(newcomer.x, initialX)
  assert.equal(shelteredCave(world, { ...newcomer, x: cave.x }), undefined)

  // A god can place a person directly on a crowded entrance. Existing residents keep their places.
  newcomer.x = cave.x
  refreshCaveResidents(world)
  assert.equal(shelteredCave(world, newcomer), undefined)
  assert.equal(coverAt(world, cave.x, cave.y, newcomer), 0)
  assert.equal(coverAt(world, cave.x, cave.y, resident), 1)
  const copy = structuredClone(world)
  refreshCaveResidents(copy)
  assert.deepEqual(copy.caveResidents, world.caveResidents)
  assert.ok(validCaveResidents(copy.caveResidents))
  assert.equal(validCaveResidents({ main: Array(21).fill('animal-1') }), false)
  const animal = world.animals[0]
  animal.x += 3
  settleCaveOccupant(world, animal)
  const count = caveOccupancy(world, cave)
  assert.equal(count, CAVE_CAPACITY - 1)
  assert.ok(shelteredCave(world, newcomer))
  assert.equal(caveOccupancy(world, cave), count)
  settleCaveOccupant(world, newcomer)
  assert.equal(caveOccupancy(world, cave), CAVE_CAPACITY)
})

test('une grotte pleine laisse voir la peau et la viande sans promettre un accès à portée de main', () => {
  const world = hillside(), cave = worldCaves(world)[0]
  const visitor = createFounder('human-2', 'Kael', { x: cave.x - 3, y: cave.y }, () => 0.6)
  visitor.hunger = 97
  world.humans.push(visitor)
  const skin = depositMaterial(world, 'hide', cave, 0.5)!
  skin.parts[0].species = 'rabbit'
  const meat = depositMaterial(world, 'meat', cave)!
  for (let i = 1; i < CAVE_CAPACITY; i++) {
    world.animals.push({ id: `animal-${i}`, kind: 'prey', species: 'rabbit', x: cave.x, y: cave.y })
  }
  refreshCaveResidents(world)
  const full = perceive(world, visitor)
  assert.equal(full.visibleHide?.id, skin.id)
  assert.ok(full.visibleHide.directPathBlocked)
  assert.equal(full.meals?.visiblePortions, undefined)

  world.animals.pop()
  refreshCaveResidents(world)
  const free = perceive(world, visitor)
  assert.equal(free.visibleHide?.directPathBlocked, undefined)
  assert.equal(free.meals?.visiblePortions?.[0]?.id, meat.id)
})

test('le toit coupe pluie et vent, le corps mouillé sèche et le froid diminue sans feu', () => {
  const world = hillside(), cave = worldCaves(world)[0]
  const sheltered = world.humans[0]
  sheltered.previousThermalLoad = sheltered.thermalLoad = -60
  sheltered.wetness = 40
  const outside = { ...sheltered, id: 'human-2', x: cave.x + 3 }
  world.humans.push(outside)
  const snow = { season: 'winter', weather: 'snow', temperature: -16, windKph: 35 } as const
  const inside = updateBodyExposure(world, sheltered, snow, 10)
  const exposed = updateBodyExposure(world, outside, snow, 10)
  assert.ok((sheltered.thermalLoad ?? 0) > (outside.thermalLoad ?? 0) + 10)
  assert.ok(sheltered.wetness < 40 && outside.wetness !== undefined && outside.wetness > 40)
  assert.ok(inside.restEfficiency > exposed.restEfficiency)
  assert.equal(sheltered.spatialMemory.length, 0)
  learnFromExposure(world, sheltered, new LocalLearningBrain(), senseContext(world, sheltered, snow.temperature))
  assert.ok(sheltered.spatialMemory.some(memory => memory.kind === 'coldRelief' && memory.x === cave.x && memory.y === cave.y))
})

test('les objets et la nourriture déposés au sol restent récupérables sans prendre de place de couchage', () => {
  const world = hillside(), cave = worldCaves(world)[0], human = world.humans[0]
  const branch = depositMaterial(world, 'branch', cave)
  const basket = depositMaterial(world, 'fiber', cave)
  assert.ok(branch && basket)
  basket.location = { kind: 'ground', x: cave.x, y: cave.y, tool: 'basket', berry: 'berry_safe' }
  branch.wetness = 0.2
  const uncovered = depositMaterial(world, 'branch', { x: cave.x + 3.5, y: cave.y })
  assert.ok(uncovered)
  uncovered.wetness = 0.2
  updateChemistry(world, 1, { season: 'spring', weather: 'rain', temperature: 10 })
  assert.ok(branch.wetness < 0.2 && uncovered.wetness > 0.2)
  assert.equal(caveOccupancy(world, cave), 1)
  assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: branch.id })?.success)
  assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: branch.id })?.success)
  assert.ok(branch.location.kind === 'ground' && caveAt(world, branch.location.x, branch.location.y))
  assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: basket.id })?.success)
  assert.equal(human.basket?.berry, 'berry_safe')
  assert.equal(caveOccupancy(world, cave), 1)
})
