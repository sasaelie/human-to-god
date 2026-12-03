import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { HYDRATION } from '../src/engine/constants'
import { nearbyDrinkSites } from '../src/engine/hydrology'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

function banks(): World {
  const width = 27, height = 27
  return {
    seed: 319, randomState: 73, width, height, elapsedSeconds: 0,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1,
    maxGeneration: 1, nextHumanId: 2, humans: [createFounder('human-1', 'Ayo', { x: 13.5, y: 13.5 }, () => 0.6)],
    animals: [], resources: [], objects: [],
    islands: [{ id: 'main', name: 'Île', x: 13.5, y: 13.5 }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
  }
}

test('la sélection des berges garde les détours visibles, écarte les sources cachées ou salinisées et conserve le choix ordinaire', () => {
  const world = banks(), human = world.humans[0]
  const cell = (x: number, y: number) => y * world.width + x
  for (const [x, y] of [[12, 13], [18, 13], [13, 7], [13, 18]]) world.tiles[cell(x, y)].freshwater = 'spring'
  world.tiles[cell(16, 13)] = { biome: 'deep_water', elevation: -0.3, island: null }
  world.tiles[cell(13, 10)].elevation = 0.95
  const saline = cell(13, 18)
  world.tsunamis = [{ x: 13.5, y: 18.5, charge: 1, startedAt: 0, step: 1, visited: [saline], front: [saline] }]

  const usual = nearbyDrinkSites(world, human, 12).filter(site => site.kind === 'fresh_water')
  assert.deepEqual(usual, [{ kind: 'fresh_water', x: 12.5, y: 13.5 }])
  const visible = nearbyDrinkSites(world, human, 12, undefined, true).filter(site => site.kind === 'fresh_water')
  assert.equal(visible.length, 2)
  assert.ok(visible.some(site => site.x === 12.5 && !site.directPathBlocked))
  assert.ok(visible.some(site => site.x === 18.5 && site.directPathBlocked))
})

test('le contact avec une seconde source visible utilise sa vraie cellule et modifie la soif', () => {
  const world = banks(), human = world.humans[0]
  for (const [x, y] of [[12, 13], [13, 15]]) world.tiles[y * world.width + x].freshwater = 'spring'
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  human.thirst = 70
  const target = perceive(world, human).nearby.find(site => site.kind === 'fresh_water' && site.y === 15.5)
  assert.ok(target?.inReach)
  applyDecision(world, human, { type: 'interact', targetId: target.id }, new LocalLearningBrain(), () => 0.5)
  assert.equal(human.thirst, 70 - HYDRATION.freshRelief)
  assert.ok(human.spatialMemory.some(memory => memory.kind === 'water' && memory.x === human.x && memory.y === human.y))
  // The other source is still within reach, but cannot satisfy an action addressed to this flooded cell.
  const cell = 15 * world.width + 13
  world.tsunamis = [{ x: 13.5, y: 15.5, charge: 1, startedAt: 0, step: 1, visited: [cell], front: [cell] }]
  applyDecision(world, human, { type: 'interact', targetId: target.id }, new LocalLearningBrain(), () => 0.5)
  assert.equal(human.thirst, 70 - HYDRATION.freshRelief)
})

test('même sur une plaine inondée de ruisseaux, les alternatives lointaines sont bornées et les contacts restent tous adressables', () => {
  const world = banks(), human = world.humans[0]
  for (const tile of world.tiles) tile.freshwater = 'river'
  const visible = nearbyDrinkSites(world, human, 12, undefined, true)
  const contact = nearbyDrinkSites(world, human, HYDRATION.drinkRadius, undefined, true)
  assert.equal(contact.length, 13)
  assert.deepEqual(visible.filter(site => Math.hypot(site.x - human.x, site.y - human.y) <= HYDRATION.drinkRadius), contact)
  assert.ok(visible.length > contact.length && visible.length <= contact.length + 12)
  for (const direction of [-1, 1]) {
    assert.ok(visible.some(site => (site.x - human.x) * direction > HYDRATION.drinkRadius))
    assert.ok(visible.some(site => (site.y - human.y) * direction > HYDRATION.drinkRadius))
  }
})
