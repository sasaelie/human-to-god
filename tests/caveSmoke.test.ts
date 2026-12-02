import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { caveAt, worldCaves } from '../src/engine/caves'
import { breatheCaveAir, caveSmokeAt, clearerCaveAir, updateCaveSmoke, validCaveSmoke } from '../src/engine/caveSmoke'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'

const still = { season: 'spring', temperature: 16, weather: 'clear', windKph: 0 } as const
const back = { x: 6.5, y: 3.5 }, mouth = { x: 6.5, y: 7.5 }
function hillside(): World {
  const centre = { x: 6.5, y: 5.5 }
  const world: World = { width: 13, height: 11, seed: 1, elapsedSeconds: 0, randomState: 1,
    islands: [{ id: 'main', name: 'Colline', ...centre }], maxGeneration: 1, nextHumanId: 2,
    humans: [createFounder('human-1', 'Ayla', back, () => 0.6)],
    animals: [], resources: [], objects: [],
    tiles: Array.from({ length: 143 }, () => ({ biome: 'grass', island: 'main', elevation: 0.25 })) }
  world.tiles[5 * 13 + 6] = { biome: 'rock', island: 'main', elevation: 0.65 }
  return world
}
function light(world: World, spot: typeof back) {
  world.fires = [{ cell: Math.floor(spot.x) + Math.floor(spot.y) * world.width, intensity: 1, fuel: 1, hearth: true }]
}

test('la même flambée enfume davantage le fond que l’entrée, puis le vent renouvelle l’air', () => {
  const deep = hillside(), entry = hillside()
  assert.ok(caveAt(entry, mouth.x, mouth.y) && caveAt(deep, back.x, back.y))
  light(deep, back)
  light(entry, mouth)
  updateCaveSmoke(deep, 14, still)
  updateCaveSmoke(entry, 14, still)
  assert.ok(caveSmokeAt(deep, back.x, back.y) > 3 * caveSmokeAt(entry, back.x, back.y))
  assert.ok(caveSmokeAt(deep, back.x, back.y) > 3 * caveSmokeAt(deep, mouth.x, mouth.y))
  assert.deepEqual(clearerCaveAir(deep, back), { x: 0, y: 1 })
  assert.equal(caveSmokeAt(deep, back.x - 4, back.y), 0)
  delete deep.fires
  const windy = structuredClone(deep)
  updateCaveSmoke(deep, 10, still)
  updateCaveSmoke(windy, 10, { ...still, windKph: 30 })
  assert.ok((deep.caveSmoke?.main ?? 0) > (windy.caveSmoke?.main ?? 0) && (windy.caveSmoke?.main ?? 0) > 0)
  const old = structuredClone(deep)
  updateCaveSmoke(deep, 0, still)
  assert.deepEqual(deep, old)
  updateCaveSmoke(deep, 500, still)
  assert.equal(deep.caveSmoke, undefined)
  assert.ok(validCaveSmoke(undefined) && validCaveSmoke({ main: .6 }))
  assert.ok(!validCaveSmoke({ main: Infinity }) && !validCaveSmoke({ anywhere: .2 }))
})

test('la dose respirée monte progressivement et cesse de monter à l’air libre ; la fumée peut causer un décès', () => {
  const world = hillside(), human = world.humans[0]
  world.caveSmoke = { main: 1 }
  const original = human.health
  updatePhysiology(world, 0.25, () => 1, still)
  assert.equal(human.health, original)
  assert.ok((human.smokeLoad ?? 0) > 0)
  updatePhysiology(world, 14, () => 1, still)
  assert.ok(human.health < original && human.logs.some(line => line.includes('fumée')))
  const irritated = human.smokeLoad ?? 0
  const outside = { ...human, x: human.x + 5 }
  breatheCaveAir(world, outside, 2)
  assert.ok((outside.smokeLoad ?? 0) < irritated)
  human.health = 0.1
  updatePhysiology(world, 1, () => 1, still)
  assert.equal(world.humans.length, 0)
  assert.match(world.familyArchive?.find(p => p.id === human.id)?.death?.cause ?? '', /fumée/)
  const survivor = { x: back.x + 5, y: back.y, id: 'animal-2', kind: 'prey', species: 'deer' } as const
  world.animals.push({ ...back, id: 'animal-1', kind: 'prey', species: 'rabbit', smokeLoad: .9, health: .1 }, survivor)
  updateCaveSmoke(world, 1, still)
  assert.deepEqual(world.animals, [survivor])
  assert.ok(world.remains?.some(body => body.sourceId === 'animal-1'))
  assert.ok(world.journal?.some(entry => entry.message.includes('Lapin') && entry.message.includes('fumées')))
})

test('une torche enfume la grotte de son porteur, et le nuage résiduel retrouve son évolution après reprise', () => {
  const world = hillside(), human = world.humans[0]
  const wood = depositMaterial(world, 'branch', human)
  assert.ok(wood)
  wood.location = { kind: 'carried', humanId: human.id }
  wood.parts[0].lit = true
  updateCaveSmoke(world, 15, still)
  const inside = world.caveSmoke?.main ?? 0
  assert.ok(inside > .2 && worldCaves(world).length === 1)
  human.x += 5
  const restored = structuredClone(world)
  for (const w of [world, restored]) updateCaveSmoke(w, 6, still)
  assert.deepEqual(world.caveSmoke, restored.caveSmoke)
  assert.ok((world.caveSmoke?.main ?? 0) < inside)
})
