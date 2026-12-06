import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { animalThermalTarget } from '../src/engine/animalPhysiology'
import { markBurned } from '../src/engine/burnScars'
import { isWadingAt } from '../src/engine/exposure'
import { availableForage } from '../src/engine/forage'
import { applyGodPower } from '../src/engine/godPowers'
import { dryHutGround } from '../src/engine/hutStructure'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isExposedGround, nearbyDrinkSites } from '../src/engine/hydrology'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { applyMaterialAction, depositMaterial, materialOpportunities } from '../src/engine/materials'
import { availableShrubFiber, canHarvestBerry } from '../src/engine/systems/resourceSystem'
import type { World } from '../src/types/simulation'

const point = { x: 2.5, y: 2.5 }
const cell = 12

function clearing(): World {
  return { width: 5, height: 5, elapsedSeconds: 0, seed: 319, randomState: 319, maxGeneration: 1, nextHumanId: 2,
    tiles: Array.from({ length: 25 }, () => ({ island: 'main', biome: 'grass', elevation: 0.1 })),
    islands: [{ id: 'main', name: 'Île', ...point }], humans: [createFounder('human-1', 'Ayo', point, () => 0.6)],
    resources: [{ id: 'resource-1', kind: 'berry_safe', ...point, regrowthRemaining: 0 }], animals: [], objects: [] }
}

for (const overlay of ['mare', 'vague'] as const) {
  test('le retrait de l’eau rend la même parcelle à ses usages · ' + overlay, () => {
    const world = clearing(), human = world.humans[0], bush = world.resources[0]
    const stone = depositMaterial(world, 'stone', point)!
    if (overlay === 'mare') world.brinePools = [{ id: 'brine-1', ...point, waterKg: 20, dissolvedSaltKg: 1, capacityKg: 30 }]
    else world.tsunamis = [{ ...point, charge: 1, startedAt: 0, step: 0, front: [cell], visited: [cell] }]
    const take = { gesture: 'take' as const, targetId: stone.id }
    function check(exposed: boolean) {
      assert.equal(isExposedGround(world, cell), exposed)
      assert.equal(isWadingAt(world, cell), !exposed)
      assert.equal(dryHutGround(world, point), exposed)
      assert.equal(canHarvestBerry(world, bush), exposed)
      assert.equal(availableShrubFiber(world, bush) > 0, exposed)
      assert.equal(availableForage(world, point) > 0, exposed)
      assert.equal(materialOpportunities(world, human).some(a => a.gesture === 'take' && a.targetId === stone.id), exposed)
      assert.equal(!!applyMaterialAction(world, human, take), exposed)
    }
    check(false)
    for (const power of ['spawn_human', 'spawn_prey', 'spawn_predator', 'spawn_tree', 'spawn_food'] as const) {
      assert.equal(applyGodPower(world, { power, point, radius: 0 }, () => 0.5).ok, false, power)
    }
    if (overlay === 'vague') assert.equal(applyGodPower(world, { power: 'spawn_spring', point, radius: 0 }, () => 0.5).ok, false)
    if (world.brinePools) world.brinePools[0].waterKg = 0
    delete world.tsunamis
    check(true)
    assert.ok(applyGodPower(world, { power: 'spawn_food', point, radius: 0 }, () => 0.5).ok)
  })
}

test('la plantation indique un sol brûlé avant de créer un buisson improductif', () => {
  const world = clearing()
  markBurned(world, cell)
  const before = world.resources.length
  const planting = applyGodPower(world, { power: 'spawn_food', point, radius: 0 }, () => 0.5)
  assert.equal(planting.ok, false)
  assert.match(planting.message, /brûl/)
  assert.equal(world.resources.length, before)
  assert.ok(applyGodPower(world, { power: 'spawn_human', point, radius: 0 }, () => 0.5).ok)
})

test('la source affleure sans immerger le corps, sauf au passage de la vague', () => {
  const world = clearing()
  assert.ok(applyGodPower(world, { power: 'spawn_spring', point, radius: 0 }, () => 0.5).ok)
  assert.equal(isExposedGround(world, cell), false)
  assert.equal(isWadingAt(world, cell), false)
  world.tsunamis = [{ ...point, charge: 1, startedAt: 0, step: 0, front: [cell], visited: [cell] }]
  assert.equal(isWadingAt(world, cell), true)
})

test('une source peut alimenter une mare saline et son exutoire reste potable hors vague', () => {
  const world = clearing()
  world.brinePools = [{ id: 'brine-1', ...point, waterKg: 20, dissolvedSaltKg: 1, capacityKg: 30 }]
  assert.ok(applyGodPower(world, { power: 'spawn_spring', point, radius: 0 }, () => 0.5).ok)
  assert.ok(isWadingAt(world, cell))
  assert.ok(nearbyDrinkSites(world, point, 0).some(site => site.kind === 'fresh_water'))
  world.tsunamis = [{ ...point, charge: 1, startedAt: 0, step: 0, front: [cell], visited: [cell] }]
  const sites = nearbyDrinkSites(world, point, 0)
  assert.ok(sites.some(site => site.kind === 'salt_water'))
  assert.ok(!sites.some(site => site.kind === 'fresh_water'))
})

test('la décharge frappe une mare sans y allumer un feu et peut incendier ses rives', () => {
  const world = clearing()
  world.brinePools = [{ id: 'brine-1', ...point, waterKg: 20, dissolvedSaltKg: 1, capacityKg: 30 }]
  const result = applyGodPower(world, { power: 'smite', point, radius: 0, terrainOnly: true, charge: 1 }, () => 0.5)
  assert.match(result.message, /eau/)
  assert.ok(world.fires?.some(fire => fire.cell === cell + 1))
  assert.ok(!world.fires?.some(fire => fire.cell === cell))
})

test('le toit achevé protège aussi le corps d’un animal du vent et de la pluie', () => {
  const world = clearing()
  const rabbit = { id: 'animal-1', species: 'rabbit' as const, kind: 'prey' as const, ...point }
  world.animals.push(rabbit)
  const weather = { weather: 'rain' as const, season: 'winter' as const, temperature: 0, windKph: 35 }
  const outside = animalThermalTarget(world, rabbit, weather)
  const hut = { id: 'hut-12', builderId: 'human-1', frameKg: 4, coverKg: 0, residents: [], ...point }
  world.huts = [hut]
  assert.equal(animalThermalTarget(world, rabbit, weather), outside)
  hut.coverKg = 0.6
  assert.ok(animalThermalTarget(world, rabbit, weather) > outside)
})

test('les fondateurs terrestres sont placés après lecture des cours d’eau sur les deux orientations', () => {
  for (const layout of ['portrait', 'landscape'] as const) {
    const world = generateWorld(96, layout)
    for (const individual of [...world.humans, ...world.animals, ...world.resources]) {
      assert.ok(isExposedGround(world, Math.floor(individual.y) * world.width + Math.floor(individual.x)), individual.id)
    }
  }
})

test('le journal relie la création et la mort à la même fiche animale', () => {
  const world = clearing(), sim = new SimulationEngine(world)
  const spawned = sim.usePower({ power: 'spawn_prey', point, species: 'deer', radius: 0 })
  assert.ok(spawned.animalId)
  assert.equal(world.journal?.at(-1)?.individualId, spawned.animalId)
  sim.usePower({ power: 'smite', point, targetId: spawned.animalId, radius: 0 })
  assert.equal(world.journal?.at(-1)?.individualId, spawned.animalId)
  assert.ok(world.familyArchive?.some(record => record.id === spawned.animalId && record.death))
})
