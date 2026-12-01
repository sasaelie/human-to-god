import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { ForestRecruit, TreeSpecies, World } from '../src/types/simulation'
import { SEASON_SECONDS } from '../src/engine/climate'
import { igniteFromLightning } from '../src/engine/fireSystem'
import { forestRevision, forestTrees, inspectTree, updateForest } from '../src/engine/forest'
import { generateWorld } from '../src/engine/mapGenerator'

const year = 4 * SEASON_SECONDS
const blossom = SEASON_SECONDS / 2

function yearOfFlowers(world: World) {
  world.elapsedSeconds += year
  updateForest(world, 0.1)
  world.elapsedSeconds += 0.1
}

test('la migration des arbres conserve les positions, silhouettes et tailles de l’atlas original', () => {
  const landscape = generateWorld(42091)
  const trees = forestTrees(landscape)
  assert.equal(trees.length, 155)
  assert.equal(landscape.forestRecruits, undefined)
  const first = trees[0]
  assert.deepEqual([first.species, first.x, first.y, first.width, first.height],
    ['oak', 34.91590680476837, 28.340009570186957, 5.208419459345506, 4.577125631459057])
  const portrait = forestTrees(generateWorld(8, 'portrait'))
  assert.equal(portrait.length, 191)
  assert.deepEqual([portrait[0].species, portrait[0].x, portrait[0].y], ['oak', 16.098497647405384, 22.91892719419586])
  assert.equal(new Set(trees.map(tree => tree.id)).size, trees.length)
})

test('le pollen, les deux parents, la maturation et les IDs de semis persistent entre deux sessions', () => {
  const world = generateWorld(42091)
  const before = forestRevision(world)
  updateForest(world, blossom - 0.2)
  assert.equal(world.forestPollen?.length ?? 0, 0)
  world.elapsedSeconds = blossom - 0.2
  updateForest(world, 0.2)
  world.elapsedSeconds = blossom
  const seedling = world.forestRecruits?.[0]
  assert.ok(seedling)
  assert.equal(forestTrees(world).length, 156)
  assert.notEqual(forestRevision(world), before)
  const observation = inspectTree(world, seedling.id)
  assert.equal(observation?.stage, 'sapling')
  const pollen = world.forestPollen?.at(-1)
  assert.ok(pollen && pollen.fromId !== pollen.toId)
  assert.deepEqual(seedling.parentIds, [pollen.toId, pollen.fromId])
  for (const id of seedling.parentIds) {
    const parent = inspectTree(world, id)
    assert.equal(parent?.species, seedling.species)
    assert.ok(parent.children.includes(seedling.id) && parent.logs.some(line => line.includes('pollen')))
  }
  assert.deepEqual(inspectTree(structuredClone(world), seedling.id), observation)
  const small = forestTrees(world).find(tree => tree.id === seedling.id)!.height
  world.elapsedSeconds += 2 * year
  assert.equal(inspectTree(world, seedling.id)?.stage, 'adult')
  assert.ok(forestTrees(world).find(tree => tree.id === seedling.id)!.height > small)
  for (let i = 3; i <= 80; i++) {
    world.elapsedSeconds = i * year + blossom - 0.05
    updateForest(world, 0.05)
  }
  assert.equal(world.forestRecruits?.length, 24)
  assert.equal(world.forestPollen?.length, 12)
  assert.equal(new Set(world.forestRecruits?.map(child => child.id)).size, 24)
})

function grove() {
  const world = generateWorld(7)
  const width = 16, height = 14
  world.width = width
  world.height = height
  world.tiles = Array.from({ length: width * height }, () => ({ island: 'main', biome: 'grass', elevation: 0.5 }))
  world.elapsedSeconds = 2 * year + blossom - 0.05
  function plant(id: string, species: TreeSpecies, x: number, y: number): ForestRecruit {
    return { id, species, x, y, bornAt: 0, parentIds: ['tree-100', 'tree-101'], generation: 2 }
  }
  world.forestRecruits = [plant('tree-a', 'oak', 5.5, 6.5), plant('tree-b', 'oak', 7.5, 6.5),
    plant('tree-c', 'oak', 11.5, 6.5), plant('tree-d', 'alder', 5.5, 7.5)]
  return world
}

test('le stress d’un arbre brûlé suspend la floraison du voisin vivant de la même espèce', () => {
  const world = grove()
  const burned = world.forestRecruits![0]
  assert.equal(igniteFromLightning(world, burned), true)
  assert.deepEqual(world.forestStress, [{ fromId: 'tree-a', toId: 'tree-b', at: world.elapsedSeconds }])
  assert.equal(inspectTree(world, 'tree-a')?.stage, 'dead')
  assert.ok(inspectTree(world, 'tree-b')?.logs.some(line => line.includes('Floraison suspendue')))
  assert.deepEqual(inspectTree(world, 'tree-d')?.logs, [])
  updateForest(world, 0.1)
  assert.equal(world.forestPollen?.length ?? 0, 0)
  yearOfFlowers(world)
  const pollen = world.forestPollen?.at(-1)
  assert.ok(pollen)
  assert.deepEqual(new Set([pollen.fromId, pollen.toId]), new Set(['tree-b', 'tree-c']))
  assert.ok(!inspectTree(world, 'tree-b')?.logs.some(line => line.includes('Floraison suspendue')))
})

test('une rive d’eau profonde ou la différence d’espèce empêche la pollinisation', () => {
  const world = grove()
  world.forestRecruits!.splice(0, 1)
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 9] = { island: null, biome: 'deep_water', elevation: -1 }
  updateForest(world, 0.1)
  assert.equal(world.forestPollen?.length ?? 0, 0)
  assert.equal(world.forestRecruits?.length, 3)
})
