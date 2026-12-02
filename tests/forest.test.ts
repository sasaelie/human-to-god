import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { ForestRecruit, TreeSpecies, World } from '../src/types/simulation'
import { SEASON_SECONDS } from '../src/engine/climate'
import { igniteFromLightning } from '../src/engine/fireSystem'
import { forestRevision, forestTrees, harvestTreeBranch, inspectTree, nearbyTreeBranches, treeBranchSource, updateForest } from '../src/engine/forest'
import { generateWorld } from '../src/engine/mapGenerator'

import { SimulationEngine } from '../src/engine/SimulationEngine'
import { canopyCoverAt } from '../src/engine/exposure'
import { isValidWorld } from '../src/storage/validateWorld'

const year = 4 * SEASON_SECONDS
const blossom = SEASON_SECONDS / 2

function yearOfFlowers(world: World) {
  world.elapsedSeconds += year
  updateForest(world, 0.1)
  world.elapsedSeconds += 0.1
}

test('la migration des arbres conserve les positions, silhouettes et tailles de l’atlas original', () => {
  const landscape = generateWorld(42091)
  delete landscape.nativePines
  const trees = forestTrees(landscape)
  assert.equal(trees.length, 155)
  assert.equal(landscape.forestRecruits, undefined)
  const first = trees[0]
  assert.deepEqual([first.species, first.x, first.y, first.width, first.height],
    ['oak', 34.91590680476837, 28.340009570186957, 5.208419459345506, 4.577125631459057])
  const oldPortrait = generateWorld(8, 'portrait')
  delete oldPortrait.nativePines
  const portrait = forestTrees(oldPortrait)
  assert.equal(portrait.length, 191)
  assert.deepEqual([portrait[0].species, portrait[0].x, portrait[0].y], ['oak', 16.098497647405384, 22.91892719419586])
  assert.equal(new Set(trees.map(tree => tree.id)).size, trees.length)
})

test('le pollen, les deux parents, la maturation et les IDs de semis persistent entre deux sessions', () => {
  const world = generateWorld(42091)
  const initialTreeCount = forestTrees(world).length
  const before = forestRevision(world)
  updateForest(world, blossom - 0.2)
  assert.equal(world.forestPollen?.length ?? 0, 0)
  world.elapsedSeconds = blossom - 0.2
  updateForest(world, 0.2)
  world.elapsedSeconds = blossom
  const seedling = world.forestRecruits?.[0]
  assert.ok(seedling)
  const firstCrop = world.forestRecruits!
  assert.ok(firstCrop.length <= world.islands.length)
  assert.equal(forestTrees(world).length, initialTreeCount + firstCrop.length)
  assert.notEqual(forestRevision(world), before)
  const observation = inspectTree(world, seedling.id)
  assert.equal(observation?.stage, 'sapling')
  const pollen = world.forestPollen?.find(trace => seedling.parentIds.includes(trace.fromId) && seedling.parentIds.includes(trace.toId))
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
  const recruits = world.forestRecruits!
  assert.ok(recruits.length > 24)
  assert.equal(world.forestPollen?.length, 12)
  assert.equal(new Set(recruits.map(child => child.id)).size, recruits.length)
  assert.equal(new Set(recruits.map(child => Math.floor(child.y) * world.width + Math.floor(child.x))).size, recruits.length)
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


function meadow(): World {
  const width = 24, height = 16
  return { width, height, seed: 42091, randomState: 42, elapsedSeconds: 0, humans: [], resources: [], animals: [],
    maxGeneration: 1, nextHumanId: 1, islands: [{ id: 'main', name: 'Prairie', x: 10, y: 8 }],
    tiles: Array.from({ length: width * height }, () => ({ island: 'main', biome: 'grass', elevation: 0.3 })) }
}

test('la création divine distingue espèces et tailles et vérifie le sol, l’occupation et la pause', () => {
  const world = meadow(), engine = new SimulationEngine(world)
  engine.setSpeed(0)
  const point = { x: 5.5, y: 8.5 }
  const action = { power: 'spawn_tree' as const, point, radius: 1 }
  const rng = world.randomState
  const pine = engine.usePower({ ...action, treeSpecies: 'pine', treeSize: 'giant' })
  assert.ok(pine.ok && pine.plantId)
  const crown = inspectTree(world, pine.plantId)!
  assert.equal(crown.species, 'pine')
  assert.equal(crown.origin, 'divine')
  assert.equal(crown.appearedAt, 0)
  assert.equal(crown.size, 'giant')
  assert.equal(crown.parentIds, null)
  assert.ok(crown.branchMass > 5)
  assert.equal(engine.usePower(action).ok, false)
  const standard = engine.usePower({ ...action, point: { x: 12.5, y: 8.5 } })
  assert.ok(standard.plantId)
  assert.equal(inspectTree(world, standard.plantId)?.species, 'oak')
  assert.equal(inspectTree(world, standard.plantId)?.size, 'adult')
  assert.ok(canopyCoverAt(world, point.x + 2, point.y) > 0)
  assert.equal(canopyCoverAt(world, 12.5 + 2, 8.5), 0)
  world.tiles[4 * world.width + 3].freshwater = 'river'
  world.tiles[5 * world.width + 3].biome = 'rock'
  for (const pos of [{ x: 3.5, y: 4.5 }, { x: 3.5, y: 5.5 }, { x: -1, y: 8 }]) {
    assert.equal(engine.usePower({ ...action, point: pos }).ok, false)
  }
  engine.advance(1500)
  assert.equal(world.randomState, rng)
  assert.equal(world.elapsedSeconds, 0)
  assert.equal(world.plantedTrees?.length, 2)
  const witness = engine.usePower({ power: 'spawn_human', point, radius: 1 })
  assert.ok(witness.humanId)
  const memory = structuredClone(world.humans[0].knowledge)
  assert.ok(engine.usePower({ power: 'spawn_food', point, radius: 1 }).ok)
  assert.ok(engine.usePower({ power: 'spawn_food', berryKind: 'berry_toxic', point, radius: 1 }).ok)
  assert.deepEqual(world.resources.map(plant => plant.kind), ['berry_safe', 'berry_toxic'])
  assert.deepEqual(world.humans[0].knowledge, memory)
  assert.deepEqual(inspectTree(structuredClone(world), pine.plantId), crown)
})

test('les semis et les stocks traversent le changement de calendrier sans perdre les années déjà vécues', () => {
  const world = meadow()
  const at = 118.75
  world.calendar = { version: 2, legacyUntil: at }
  world.elapsedSeconds = at
  world.nativePines = [{ x: 17.5, y: 8.5 }, { x: 20.5, y: 8.5 }]
  world.forestRecruits = [{ id: 'tree-young-1', species: 'pine', generation: 2, x: 5.5, y: 4.5,
    bornAt: 43.75, parentIds: ['tree-native-pine-1', 'tree-native-pine-2'] }]
  const id = world.forestRecruits[0].id
  assert.equal(inspectTree(world, id)?.stage, 'sapling')
  const adult = 'tree-native-pine-1'
  const original = treeBranchSource(world, adult)!.availableKg
  world.treeHarvests = [{ treeId: adult, at: 68.75, removedKg: 1 }]
  assert.ok(Math.abs(treeBranchSource(world, adult)!.availableKg - (original - 1 + 0.65)) < 1e-10)
  world.elapsedSeconds = at + year / 2 - 0.05
  assert.equal(inspectTree(world, id)?.stage, 'sapling')
  world.elapsedSeconds += 0.05
  assert.equal(inspectTree(world, id)?.stage, 'adult')
  // 2.375 legacy years at migration. The next midspring comes at year 3.125.
  world.elapsedSeconds = at + 0.75 * year - 0.05
  updateForest(world, 0.05)
  world.elapsedSeconds += 0.05
  assert.ok(world.forestPollen?.some(pollen => pollen.at === world.elapsedSeconds))
  const reloaded = structuredClone(world)
  updateForest(reloaded, 0.05)
  assert.deepEqual(reloaded.forestPollen, world.forestPollen)
})

test('une pousse créée gagne une couronne, se reproduit et devient un très grand pin', () => {
  const world = meadow(), engine = new SimulationEngine(world)
  const action = { power: 'spawn_tree' as const, radius: 1, treeSize: 'sapling' as const, treeSpecies: 'pine' as const }
  const first = engine.usePower({ ...action, point: { x: 6.5, y: 8.5 } }).plantId!
  const second = engine.usePower({ ...action, point: { x: 10.5, y: 8.5 } }).plantId!
  const baby = inspectTree(world, first)!
  assert.equal(baby.stage, 'sapling')
  assert.equal(baby.branchMass, 0)
  assert.equal(canopyCoverAt(world, baby.x, baby.y), 0)
  world.elapsedSeconds = year
  assert.ok(inspectTree(world, first)!.crownWidth > baby.crownWidth)
  world.elapsedSeconds = 2 * year
  const mature = inspectTree(world, first)!
  assert.equal(mature.stage, 'adult')
  assert.ok(mature.branchMass > 0 && canopyCoverAt(world, baby.x, baby.y) > 0)
  world.elapsedSeconds = 2 * year + blossom - 0.05
  updateForest(world, 0.05)
  const child = world.forestRecruits?.[0]
  assert.ok(child?.species === 'pine' && child.parentIds.includes(first) && child.parentIds.includes(second))
  world.elapsedSeconds = 55 * year
  const giant = inspectTree(world, first)!
  assert.equal(giant.size, 'giant')
  assert.ok(giant.crownWidth > mature.crownWidth * 2)
  assert.deepEqual(inspectTree(structuredClone(world), first), giant)
})

test('une branche déduite ne réapparaît pas pendant la pause ; la reprise et la proximité d’une rivière modulent le stock vivant', () => {
  const world = meadow(), engine = new SimulationEngine(world)
  const origins = [{ x: 5.5, y: 5.5 }, { x: 15.5, y: 7.5 }]
  world.tiles[5 * world.width + 6].freshwater = 'river'
  const ids = origins.map(point => engine.usePower({ power: 'spawn_tree', treeSpecies: 'alder', treeSize: 'adult', point, radius: 1 }).plantId!)
  ids.forEach(id => {
    const source = treeBranchSource(world, id)!
    assert.ok(nearbyTreeBranches(world, source.x, source.y, 1).some(tree => tree.id === id))
    assert.ok(harvestTreeBranch(world, id, source.availableKg))
    assert.equal(harvestTreeBranch(world, id, 0.01), false)
    assert.equal(treeBranchSource(world, id), undefined)
  })
  const loaded = structuredClone(world)
  loaded.elapsedSeconds = year
  const [wet, dry] = ids.map(id => treeBranchSource(loaded, id)!.availableKg)
  assert.ok(dry > 0 && wet > dry)
  assert.ok(Math.abs(wet - 0.9) < 1e-10 && Math.abs(dry - 0.6) < 1e-10)
  assert.equal(world.treeHarvests?.length, 2)
})

test('une foudre ciblée sur la couronne abat le bon arbre ; le bois tombé conserve son origine et le tronc ne repousse plus', () => {
  const world = meadow(), engine = new SimulationEngine(world)
  const point = { x: 9.5, y: 7.5 }
  const id = engine.usePower({ power: 'spawn_tree', treeSize: 'giant', point, radius: 1 }).plantId!
  const before = inspectTree(world, id)!
  world.elapsedSeconds = 25
  const impact = engine.usePower({ power: 'smite', point: { x: 9.5, y: 3.5 }, radius: 1, targetId: id })
  assert.ok(impact.ok && world.fires?.length)
  assert.equal(inspectTree(world, id)?.stage, 'dead')
  assert.equal(world.plantedTrees?.[0].stoppedAt, 25)
  assert.equal(canopyCoverAt(world, point.x, point.y), 0)
  assert.equal(harvestTreeBranch(world, id, 0.01), false)
  const branches = world.objects!.filter(object => object.parts[0].sourceId === id)
  assert.equal(branches.length, 1)
  assert.ok(branches[0].parts[0].mass <= before.branchMass)
  assert.deepEqual(branches[0].location, { kind: 'ground', ...point })
  engine.usePower({ power: 'smite', point, radius: 1, targetId: id })
  assert.equal(world.objects!.filter(object => object.parts[0].sourceId === id).length, 1)
  world.elapsedSeconds += year * 100
  assert.equal(treeBranchSource(world, id), undefined)
  const sapling = engine.usePower({ power: 'spawn_tree', treeSize: 'sapling', point: { x: 5.5, y: 5.5 }, radius: 1 }).plantId!
  assert.ok(engine.usePower({ power: 'spawn_spring', point: { x: 5.5, y: 5.5 }, radius: 1 }).ok)
  world.elapsedSeconds += year * 60
  const flooded = inspectTree(world, sapling)!
  assert.equal(flooded.stage, 'dead')
  assert.equal(flooded.size, 'sapling')
  assert.equal(flooded.branchMass, 0)
})

test('un ancien semis déjà brûlé garde sa silhouette à la reprise sans créer des branches après coup', () => {
  const world = meadow(), x = 6.5, y = 5.5
  world.forestRecruits = [{ id: 'tree-young-1', species: 'oak', x, y, bornAt: 0,
    parentIds: ['tree-1', 'tree-5'], generation: 2 }]
  world.elapsedSeconds = year / 2
  world.burnScars = [Math.floor(y) * world.width + Math.floor(x)]
  const before = inspectTree(world, 'tree-young-1')!
  assert.equal(before.stage, 'dead')
  assert.equal(world.forestRecruits[0].stoppedAt, undefined)
  updateForest(world, 0.05)
  const copy = structuredClone(world)
  copy.elapsedSeconds += 100 * year
  const after = inspectTree(copy, 'tree-young-1')!
  assert.deepEqual([after.size, after.crownWidth, after.branchMass], [before.size, before.crownWidth, 0])
  assert.equal(copy.objects, undefined)
})

test('les pins sauvages poussent en paires identifiées sur une carte neuve ; les anciens atlas gardent leurs seuls fondateurs', () => {
  const world = generateWorld(42091)
  const pines = forestTrees(world).filter(tree => tree.species === 'pine')
  assert.equal(pines.length, 6)
  assert.equal(new Set(pines.map(tree => world.tiles[Math.floor(tree.y) * world.width + Math.floor(tree.x)].island)).size, 3)
  for (const tree of pines) {
    const details = inspectTree(world, tree.id)!
    assert.equal(details.origin, 'wild')
    assert.equal(details.generation, 1)
    assert.equal(details.parentIds, null)
    assert.ok(details.branchMass > 0 && details.stage === 'adult')
  }
  const old = structuredClone(world)
  delete old.nativePines
  assert.ok(forestTrees(old).every(tree => tree.species !== 'pine'))
  assert.deepEqual(forestTrees(old), forestTrees(world).filter(tree => tree.species !== 'pine'))
  assert.deepEqual(forestTrees(structuredClone(world)), forestTrees(world))
  world.elapsedSeconds = 55 * year
  assert.ok(pines.every(pine => inspectTree(world, pine.id)?.size === 'giant'))
})

test('un bosquet saturé et 24 troncs morts laissent se renouveler les îlots voisins après sauvegarde', () => {
  const width = 75, height = 17
  const ids = ['main', 'northwest', 'southeast'] as const
  const clear: World = {
    ...meadow(), width, height, elapsedSeconds: blossom - 0.05,
    islands: ids.map((id, i) => ({ id, name: id, x: i * 25 + 10.5, y: 8.5 })),
    tiles: Array.from({ length: width * height }, (_, cell) => {
      const col = cell % width
      if (col % 25 === 24) return { island: null, biome: 'deep_water', elevation: -1 }
      return { island: ids[Math.floor(col / 25)], biome: 'grass', elevation: 0.3 }
    }),
    nativePines: ids.flatMap((_, i) => [{ x: i * 25 + 10.5, y: 8.5 }, { x: i * 25 + 13.5, y: 8.5 }]),
  }
  const crowded = structuredClone(clear)
  // Two mature pines can exchange pollen on the main island, but every fertile cell already has a root.
  for (const tile of crowded.tiles) if (tile.island === 'main') tile.biome = 'rock'
  for (const x of [10, 13]) crowded.tiles[8 * width + x].biome = 'grass'
  crowded.forestRecruits = Array.from({ length: 24 }, (_, i) => ({
    id: `tree-young-${90 + i}`, x: i + .5, y: .5, species: 'pine', generation: 2,
    bornAt: 0, stoppedAt: 1, parentIds: ['tree-native-pine-1', 'tree-native-pine-2'],
  }))
  const oldIds = crowded.forestRecruits.map(tree => tree.id)
  assert.ok(isValidWorld(crowded))
  for (const world of [clear, crowded]) {
    updateForest(world, 0.05)
    world.elapsedSeconds += 0.05
  }
  const islandOffspring = (world: World) => (world.forestRecruits ?? []).filter(tree => tree.x >= 25)
    .map(({ x, y, species, parentIds, bornAt }) => ({ x, y, species, parentIds, bornAt }))
  assert.equal(clear.forestRecruits?.length, 3)
  assert.equal(crowded.forestRecruits.length, 26)
  assert.deepEqual(islandOffspring(crowded), islandOffspring(clear))
  assert.deepEqual(crowded.forestRecruits.slice(0, 24).map(tree => tree.id), oldIds)
  assert.equal(new Set(crowded.forestRecruits.map(tree => tree.id)).size, 26)
  assert.equal(inspectTree(crowded, oldIds[0])?.stage, 'dead')
  assert.deepEqual(inspectTree(crowded, 'tree-native-pine-1')?.children, oldIds)
  assert.ok(isValidWorld(crowded))
  const restored = structuredClone(crowded)
  for (const world of [crowded, restored]) {
    world.elapsedSeconds += year - 0.05
    updateForest(world, 0.05)
  }
  assert.deepEqual(restored.forestRecruits, crowded.forestRecruits)
  assert.deepEqual(restored.forestPollen, crowded.forestPollen)
})
