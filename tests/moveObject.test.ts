import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { applyGodPower } from '../src/engine/godPowers'
import { depositMaterial, materialShelterAt } from '../src/engine/materials'
import type { Position, World } from '../src/types/simulation'

const origin = { x: 1.5, y: 1.5 }
const destination = { x: 5.5, y: 1.5 }

function clearing(): World {
  return { width: 7, height: 3, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 1,
    tiles: Array.from({ length: 21 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Clairière', ...origin }], humans: [], animals: [], resources: [], objects: [] }
}

function move(world: World, targetId: string, point: Position) {
  return applyGodPower(world, { power: 'move_object', point, targetId, radius: 0 }, () => 0.5)
}

test('la main divine réunit de vrais objets, avec leurs matières, contenu et provenance', () => {
  const world = clearing()
  const wood = depositMaterial(world, 'branch', origin, 0.52, 'tree-1')
  const berryBasket = depositMaterial(world, 'fiber', destination, 0.3, 'resource-1')
  assert.ok(wood && berryBasket)
  berryBasket.location = { kind: 'ground', ...origin, tool: 'basket', berry: 'berry_safe' }
  const first = structuredClone(wood)
  assert.ok(move(world, wood.id, destination).ok)
  assert.ok(move(world, berryBasket.id, destination).ok)
  assert.deepEqual(wood, { ...first, location: { kind: 'ground', ...destination } })
  assert.deepEqual(berryBasket.location, { kind: 'ground', ...destination, tool: 'basket', berry: 'berry_safe' })
  assert.equal(world.objects?.length, 2)
  assert.equal(world.elapsedSeconds, 0)
})

test('le dépôt refuse le lac, la mer, une position hors carte et un objet pris entre les deux touches', () => {
  const world = clearing()
  const stone = depositMaterial(world, 'stone', origin, 1)
  assert.ok(stone)
  world.tiles[2].freshwater = 'lake'
  world.tiles[3] = { biome: 'deep_water', island: null, elevation: -1 }
  for (const point of [{ x: 2.5, y: 0.5 }, { x: 3.5, y: 0.5 }, { x: -0.5, y: 1.5 }, { x: NaN, y: 0 }]) {
    assert.equal(move(world, stone.id, point).ok, false)
    assert.deepEqual(stone.location, { kind: 'ground', ...origin })
  }
  stone.location = { kind: 'carried', humanId: 'human-1' }
  assert.equal(move(world, stone.id, destination).ok, false)
  assert.deepEqual(stone.location, { kind: 'carried', humanId: 'human-1' })
  assert.equal(move(world, 'objet-disparu', destination).ok, false)
})

test('un assemblage déplacé quitte son ancienne zone de couverture', () => {
  const world = clearing()
  const roof = depositMaterial(world, 'branch', origin, 1)
  assert.ok(roof)
  roof.parts.push({ id: 'hide-part', kind: 'hide', mass: 1 })
  const cover = materialShelterAt(world, origin.x, origin.y)
  assert.ok(cover > 0)
  assert.equal(materialShelterAt(world, destination.x, destination.y), 0)
  assert.ok(move(world, roof.id, destination).ok)
  assert.equal(materialShelterAt(world, origin.x, origin.y), 0)
  assert.equal(materialShelterAt(world, destination.x, destination.y), cover)
})

test('un dépôt de viande prélève une seule portion sur une dépouille fraîche et conserve sa provenance', () => {
  const world = clearing()
  const fresh = { species: 'deer' as const, sourceId: 'animal-1', decay: 0, ...origin }
  world.remains = [fresh, { species: 'rabbit', sourceId: 'animal-2', decay: 1, ...origin },
    { species: 'human', sourceId: 'human-1', decay: 0, ...origin }]
  world.tiles[2].freshwater = 'lake'
  assert.equal(move(world, fresh.sourceId, { x: 2.5, y: 0.5 }).ok, false)
  assert.equal(world.objects?.length, 0)
  const result = move(world, fresh.sourceId, destination)
  assert.ok(result.ok)
  const portion = world.objects?.find(item => item.id === result.objectId)
  assert.ok(portion)
  assert.equal(portion.parts[0].kind, 'meat')
  assert.equal(portion.parts[0].sourceId, fresh.sourceId)
  assert.deepEqual(portion.location, { kind: 'ground', ...destination })
  assert.ok(world.remains.includes(fresh))
  for (const body of world.remains) assert.equal(move(world, body.sourceId, origin).ok, false)
  assert.equal(world.objects?.length, 1)
  assert.equal(move(world, portion.id, origin).ok, true)
  assert.equal(world.objects?.length, 1)
})
