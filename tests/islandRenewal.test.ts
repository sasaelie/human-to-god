import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { IslandId, Tile, World } from '../src/types/simulation'
import type { MaterialObject } from '../src/types/materials'
import { climateOf, SEASON_SECONDS } from '../src/engine/climate'
import { treeBranchSource } from '../src/engine/forest'
import { depositMaterial, updateMaterialGrowth } from '../src/engine/materials'

function threeIslands(): World {
  const ids = ['main', 'northwest', 'southeast'] as const
  const islands = ids.map((id, i) => ({ id, name: id, x: i * 7 + 2.5, y: 1.5 }))
  const width = 21, height = 4
  const tiles = Array.from({ length: width * height }, (_, i): Tile => {
    const x = i % width
    if (x % 7 === 6) return { island: null, biome: 'deep_water', elevation: -1 }
    return { island: ids[Math.floor(x / 7)], biome: 'grass', elevation: 0.1 }
  })
  return { width, height, tiles, islands, nativePines: islands.map(({ x, y }) => ({ x, y })),
    seed: 42091, randomState: 1337, elapsedSeconds: 0, humans: [], animals: [], resources: [], objects: [],
    nextHumanId: 1, maxGeneration: 1, weatherControl: 'dry', surfaceMoisture: 1 }
}

function warmWindyPulse(world: World): number {
  for (let season = 0; season < 128; season++) {
    const at = (season + 0.5) * SEASON_SECONDS
    const climate = climateOf(world, at)
    if ((climate.season === 'spring' || climate.season === 'summer') && climate.temperature > 6 && climate.windKph >= 25) return at
  }
  throw new Error('Aucun épisode favorable dans la période de test')
}

function islandOf(world: World, object: MaterialObject): IslandId | null {
  assert.ok(object.location.kind === 'ground')
  return world.tiles[Math.floor(object.location.y) * world.width + Math.floor(object.location.x)].island
}

function offshoreStock(world: World) {
  return world.objects!.filter(object => islandOf(world, object) !== 'main').map(object =>
    ({ location: object.location, kind: object.parts[0].kind, source: object.parts[0].sourceId, mass: object.parts[0].mass }))
}

test('entasser les branches et les fibres sur la grande île ne change ni les sources ni le stock des deux îlots', () => {
  const empty = threeIslands()
  const at = warmWindyPulse(empty)
  empty.elapsedSeconds = at - 0.05
  const piled = structuredClone(empty)
  for (let i = 0; i < 64; i++) {
    assert.ok(depositMaterial(piled, 'branch', { x: 0.5, y: 0.5 }))
    assert.ok(depositMaterial(piled, 'fiber', { x: 0.5, y: 0.5 }))
  }
  const sources = piled.islands.map((_, i) => `tree-native-pine-${i + 1}`)
  const before = sources.map(id => treeBranchSource(piled, id)!.availableKg)
  updateMaterialGrowth(empty, 0.05)
  updateMaterialGrowth(piled, 0.05)
  assert.equal(empty.objects!.length, 6)
  assert.equal(piled.objects!.length, 128 + 4)
  assert.deepEqual(offshoreStock(piled), offshoreStock(empty))
  assert.equal(piled.randomState, 1337)
  for (const [i, id] of sources.entries()) {
    const after = treeBranchSource(piled, id)!.availableKg
    const material = piled.objects!.filter(object => object.parts[0].sourceId === id)
    assert.equal(material.length, i === 0 ? 0 : 1)
    const fallenKg = material.reduce((sum, object) => sum + object.parts[0].mass, 0)
    assert.ok(Math.abs(before[i] - after - fallenKg) < 1e-8)
  }
})

test('la première pousse saisonnière après migration respecte la phase déjà entamée', () => {
  const world = threeIslands()
  const legacyUntil = 53.125 // Year 1.0625, halfway to the midspring pulse.
  world.calendar = { version: 2, legacyUntil }
  world.elapsedSeconds = legacyUntil
  world.weatherControl = 'wet'
  const remaining = SEASON_SECONDS / 4
  updateMaterialGrowth(world, remaining - 0.05)
  assert.equal(world.objects!.length, 0)
  world.elapsedSeconds += remaining - 0.05
  updateMaterialGrowth(world, 0.05)
  assert.ok(world.objects!.some(object => object.parts[0].kind === 'fiber'))
  world.elapsedSeconds += 0.05
  const restored = structuredClone(world)
  updateMaterialGrowth(restored, 0.05)
  assert.deepEqual(restored.objects, world.objects)
})

test('ramasser puis recharger après la saison ne recrée pas une pièce avant le prochain passage', () => {
  const world = threeIslands()
  const at = warmWindyPulse(world)
  world.elapsedSeconds = at - 0.05
  updateMaterialGrowth(world, 0.05)
  world.elapsedSeconds = at
  assert.ok(world.objects!.pop())
  const saved = structuredClone(world)
  for (const simulation of [world, saved]) {
    const count = simulation.objects!.length
    updateMaterialGrowth(simulation, SEASON_SECONDS - 0.05)
    assert.equal(simulation.objects!.length, count)
    simulation.elapsedSeconds += SEASON_SECONDS - 0.05
    updateMaterialGrowth(simulation, 0.05)
  }
  assert.deepEqual(saved.objects, world.objects)
  assert.deepEqual(saved.treeHarvests, world.treeHarvests)
})
