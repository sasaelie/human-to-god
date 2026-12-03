import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { harvestTreeBranch, plantTree, treeBranchSource, woodcutState } from '../src/engine/forest'
import { depositMaterial } from '../src/engine/materials'
import { recordIntention } from '../src/engine/illumination/mind'
import { perceive } from '../src/engine/systems/interactionSystem'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'

test('la recherche reprend après sauvegarde, retrouve une pierre hors de vue et ramène la hache au bon arbre', () => {
  const width = 46, height = 16, camp = { x: 8.5, y: 7.5 }, quarry = { x: 27.5, y: 7.5 }
  const person = createFounder('human-1', 'Uma', quarry, () => 0.8)
  Object.assign(person, { hunger: 0, thirst: 0, energy: 100 })
  let world: World = { width, height, elapsedSeconds: 0, seed: 8, randomState: 43, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Camp', ...camp }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: width - 0.5, y: height - 0.5 }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [person], resources: [], objects: [], animals: [] }
  world.tiles[0].island = 'northwest'
  world.tiles[width * height - 1].island = 'southeast'
  world.tiles[7 * width + 6].freshwater = 'spring'
  for (let i = 0; i < 5; i++) world.resources.push({ id: 'resource-' + (i + 1), kind: 'berry_safe', x: 6.5 + i, y: 9.5, regrowthRemaining: 0 })
  const oak = plantTree(world, { x: 13.5, y: 8.5 }, 'oak', 'adult')
  assert.ok(oak.id)
  assert.ok(harvestTreeBranch(world, oak.id, treeBranchSource(world, oak.id)!.availableKg))
  const stone = depositMaterial(world, 'stone', quarry, 0.5)
  assert.ok(stone)
  let engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: person.id }).ok)
  // The trip starts at camp after an earlier sighting. No action or direction is supplied during the journey.
  recordIntention(person, perceive(world, person), { type: 'idle' }, undefined, 'J’observe les alentours.')
  assert.deepEqual(person.illuminationMind?.toolStones, [quarry])
  Object.assign(person, camp)
  assert.ok(!perceive(world, person).workshop?.options.some(p => p.id === stone.id))
  engine.advance(1)
  assert.ok(person.illuminationMind?.woodTrip)
  assert.ok(isValidWorld(world))
  world = structuredClone(world)
  engine = new SimulationEngine(world, undefined, engine.clock)
  for (let step = 0; step < 200 && !world.woodcuts?.length; step++) engine.advance(0.5)
  assert.equal(world.objects?.find(o => o.id === stone.id)?.implement?.kind, 'stoneAxe')
  assert.ok(woodcutState(world, oak.id)?.progress, world.humans[0]?.illuminationMind?.history?.join(' / '))
})
