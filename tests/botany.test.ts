import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { canHarvestBerry, harvestBerry, plantGrowth, plantStage, SHRUB_STRESS_SECONDS, updateResources } from '../src/engine/systems/resourceSystem'
import { perceive, applyDecision } from '../src/engine/systems/interactionSystem'
import { PerceptionIndex } from '../src/engine/systems/perceptionIndex'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { addSpring } from '../src/engine/hydrology'
import { markBurned } from '../src/engine/burnScars'
import { createFounder } from '../src/engine/mapGenerator'
import type { BerryKind, Resource, Tile, World } from '../src/types/simulation'

function patch(): World {
  const size = 24
  return {
    width: size, height: size, seed: 7, randomState: 177, elapsedSeconds: 0, humans: [], animals: [], resources: [],
    tiles: Array.from({ length: size * size }, (): Tile => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
    islands: [{ id: 'main', name: 'Prairie', x: 12, y: 12 }], nextHumanId: 1, maxGeneration: 1,
  }
}

function shrub(world: World, kind: BerryKind, x: number, y: number): Resource {
  const next = world.resources.length + 1
  const plant = { id: `resource-${next}`, x: x + 0.5, y: y + 0.5, kind, regrowthRemaining: 0 }
  world.resources.push(plant)
  return plant
}

function advance(world: World, seconds: number): void {
  // Use the ordinary engine cadence without introducing animal or agent random draws.
  for (let tick = 0; tick < Math.round(20 * seconds); tick++) {
    updateResources(world, 0.05)
    world.elapsedSeconds += 0.05
  }
}

test('deux buissons mûrs de chaque espèce produisent une graine à deux parents et des fruits après maturation', () => {
  const world = patch()
  for (const [kind, y] of [['berry_safe', 6], ['berry_toxic', 16]] as const) {
    shrub(world, kind, 6, y).generation = 2
    shrub(world, kind, 10, y)
  }
  advance(world, 12)
  const seeds = world.resources.filter(plant => plant.parentIds)
  assert.equal(seeds.length, 2)
  assert.deepEqual(new Set(seeds.map(plant => plant.kind)), new Set(['berry_safe', 'berry_toxic']))
  const seed = seeds[0]
  assert.ok(seed.parentIds)
  const parents = seed.parentIds.map(id => world.resources.find(plant => plant.id === id))
  assert.ok(parents[0] && parents[1] && parents[0] !== parents[1])
  assert.ok(parents.every(parent => parent?.kind === seed.kind))
  assert.equal(parents[0].pollination?.partnerId, parents[1].id)
  assert.equal(parents[1].pollination?.partnerId, parents[0].id)
  assert.equal(seed.generation, 3)
  assert.equal(plantStage(seed, world.elapsedSeconds), 'seed')
  const human = createFounder('human-1', 'Ayla', seed, () => 0.5)
  assert.equal(harvestBerry(world, human, seed.id), undefined)
  advance(world, 20)
  assert.equal(plantStage(seed, world.elapsedSeconds), 'sapling')
  advance(world, 30)
  assert.ok(Math.abs(plantGrowth(seed, world.elapsedSeconds) - 0.5) < 1e-8)
  advance(world, 30)
  assert.equal(plantStage(seed, world.elapsedSeconds), 'ripe')
  assert.equal(harvestBerry(world, human, seed.id), seed.kind)
  assert.equal(plantStage(seed, world.elapsedSeconds), 'regrowing')
  assert.ok(plantGrowth(seed, world.elapsedSeconds) > 0.99999)
  assert.equal(world.randomState, 177)
})

test('le pollen et le signal de cueillette restent sur la même rive, sans croisement des espèces', () => {
  for (const barrier of ['salt', 'river', 'lake'] as const) {
    const world = patch()
    const first = shrub(world, 'berry_safe', 7, 9)
    const second = shrub(world, 'berry_safe', 11, 9)
    const otherSpecies = shrub(world, 'berry_toxic', 7, 8)
    for (let row = 0; row < world.height; row++) {
      const tile = world.tiles[row * world.width + 9]
      if (barrier === 'salt') { tile.biome = 'shallow_water'; tile.island = null }
      else tile.freshwater = barrier
    }
    advance(world, 12)
    assert.equal(world.resources.length, 3)
    const human = createFounder('human-1', 'Ayla', first, () => 0.5)
    assert.equal(harvestBerry(world, human, first.id), first.kind)
    assert.equal(second.stressSignal, undefined)
    assert.equal(otherSpecies.stressSignal, undefined)
  }
})

test('une récolte alerte le voisin de même espèce et repousse temporairement sa floraison', () => {
  const world = patch()
  const harvested = shrub(world, 'berry_safe', 6, 8)
  const receiver = shrub(world, 'berry_safe', 9, 8)
  const partner = shrub(world, 'berry_safe', 13, 8)
  const different = shrub(world, 'berry_toxic', 6, 9)
  const human = createFounder('human-1', 'Ayla', harvested, () => 0.5)
  advance(world, 1)
  assert.equal(harvestBerry(world, human, harvested.id), harvested.kind)
  assert.equal(receiver.stressSignal?.fromId, harvested.id)
  assert.equal(partner.stressSignal, undefined)
  assert.equal(different.stressSignal, undefined)
  assert.ok(world.journal?.some(entry => entry.message.includes('signal de stress')))
  advance(world, 11)
  assert.equal(world.resources.length, 4)
  assert.equal(world.resources.find(plant => plant.id === receiver.id)?.pollination, undefined)
  advance(world, 12)
  assert.ok(world.elapsedSeconds > 1 + SHRUB_STRESS_SECONDS)
  assert.equal(receiver.pollination?.partnerId, partner.id)
  assert.equal(world.resources.length, 5)
})

test('la germination respecte le sol, la capacité locale et le hasard indépendant des agents', () => {
  const dry = patch()
  shrub(dry, 'berry_toxic', 7, 8)
  shrub(dry, 'berry_toxic', 10, 8)
  const replay = structuredClone(dry)
  advance(dry, 12)
  const seed = dry.resources.find(plant => plant.parentIds)
  assert.ok(seed)
  const cell = Math.floor(seed.y) * dry.width + Math.floor(seed.x)
  dry.tiles[cell].freshwater = 'spring'
  advance(dry, 20)
  assert.ok(!dry.resources.some(plant => plant.id === seed.id))
  assert.ok(dry.familyArchive?.some(ancestor => ancestor.id === seed.id && ancestor.species === seed.kind))

  const twin = structuredClone(replay)
  twin.randomState = 99999
  advance(twin, 2000)
  advance(replay, 2000)
  assert.deepEqual(twin.resources, replay.resources)
  assert.equal(twin.randomState, 99999)
  assert.ok(twin.resources.length > 2 && twin.resources.length <= 42)
  for (const bush of twin.resources.slice(2)) {
    assert.ok(bush.parentIds && bush.parentIds[0] !== bush.parentIds[1])
    assert.equal(twin.tiles[Math.floor(bush.y) * twin.width + Math.floor(bush.x)].biome, 'grass')
  }
})

test('un habitat saturé reçoit encore du pollen sans accueillir de nouvelles graines', () => {
  const world = patch()
  for (const tile of world.tiles) tile.biome = 'rock'
  for (const x of [7, 9]) {
    world.tiles[9 * world.width + x].biome = 'grass'
    shrub(world, 'berry_safe', x, 9)
  }
  advance(world, 12)
  assert.equal(world.resources.length, 2)
  assert.equal(world.resources[0].pollination?.partnerId, world.resources[1].id)
  assert.ok(world.journal?.some(entry => entry.message.includes('reçoit le pollen')))
})

test('percevoir et cueillir exigent la même portion mûre, émergée et intacte', () => {
  for (const [kind, biome] of [['berry_safe', 'sand'], ['berry_toxic', 'rock']] as const) {
    const world = patch()
    const bush = shrub(world, kind, 6, 8)
    const cell = Math.floor(bush.y) * world.width + Math.floor(bush.x)
    world.tiles[cell].biome = biome
    const human = createFounder('human-1', 'Ayla', { x: bush.x - 1, y: bush.y }, () => 0.5)
    world.humans.push(human)
    const index = new PerceptionIndex(world)
    const offered = () => perceive(world, human, undefined, index).nearby.some(entity => entity.id === bush.id)
    assert.ok(canHarvestBerry(world, bush) && offered())

    // The intent was formed on dry land. Its resolution must recheck the current front.
    world.tsunamis = [{ x: bush.x, y: bush.y, charge: 1, startedAt: 0, step: 1, front: [cell], visited: [cell] }]
    assert.equal(canHarvestBerry(world, bush), false)
    assert.equal(offered(), false)
    const brain = new LocalLearningBrain()
    applyDecision(world, human, { type: 'interact', targetId: bush.id }, brain, () => 0.5)
    assert.equal(human.knowledge[kind].confidence, 0)
    assert.equal(harvestBerry(world, human, bush.id), undefined)
    assert.equal(bush.regrowthRemaining, 0)

    world.tsunamis = []
    assert.ok(canHarvestBerry(world, bush) && offered())
    assert.equal(harvestBerry(world, human, bush.id), kind)
    assert.equal(offered(), false)
    assert.equal(harvestBerry(world, human, bush.id), undefined)

    bush.regrowthRemaining = 0
    world.brinePools = [{ id: 'basin', x: bush.x, y: bush.y, waterKg: 3, dissolvedSaltKg: 0.1, capacityKg: 30 }]
    assert.equal(offered(), false)
    assert.equal(harvestBerry(world, human, bush.id), undefined)
    world.brinePools[0].waterKg = 0
    assert.ok(canHarvestBerry(world, bush) && offered())
    assert.ok(addSpring(world, bush))
    assert.equal(offered(), false)
    assert.equal(harvestBerry(world, human, bush.id), undefined)
  }
  const world = patch()
  const bush = shrub(world, 'berry_safe', 4, 4)
  markBurned(world, 4 * world.width + 4)
  assert.equal(canHarvestBerry(world, bush), false)
})
