import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deleteDB } from 'idb'
import { HYDRATION, TICK_SECONDS } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { WorldStorage } from '../src/storage/worldStorage'
import type { World } from '../src/types/simulation'

const spring = { x: 12.5, y: 9.5 }
const straitColumn = 8

function makeWorld(): World {
  const width = 23, height = 20
  const human = createFounder('human-1', 'Kael', { x: 4.5, y: 9.5 }, () => 0.6)
  human.thirst = 93
  human.hunger = 10
  human.energy = 92
  const world: World = {
    seed: 42091, randomState: 73, width, height, elapsedSeconds: 0,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    maxGeneration: 1, nextHumanId: 2, humans: [human], animals: [], resources: [], objects: [],
    islands: [
      { id: 'main', name: 'Île', x: 10.5, y: 9.5 },
      { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: width - 0.5, y: height - 0.5 },
    ],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
  }
  world.tiles[0].island = 'northwest'
  world.tiles[width * height - 1].island = 'southeast'
  world.tiles[Math.floor(spring.y) * width + Math.floor(spring.x)].freshwater = 'spring'
  return world
}

function strait(world: World, firstRow: number, lastRow: number): void {
  for (let y = firstRow; y <= lastRow; y++) {
    world.tiles[y * world.width + straitColumn] = { biome: 'deep_water', elevation: -0.3, island: null }
  }
}

function illuminate(world: World): SimulationEngine {
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: world.humans[0].id }).ok)
  return engine
}

/** Stop at the actual drop in thirst so that a later movement cannot hide drinking across an obstacle. */
function reachSpring(engine: SimulationEngine): void {
  const human = engine.world.humans[0]
  for (let i = 0; i < 30 / TICK_SECONDS; i++) {
    const before = human.thirst ?? 0
    engine.advance(TICK_SECONDS)
    const cell = Math.floor(human.y) * engine.world.width + Math.floor(human.x)
    assert.notEqual(engine.world.tiles[cell]?.biome, 'deep_water')
    if ((human.thirst ?? 100) < before - 20) {
      assert.ok(Math.hypot(human.x - spring.x, human.y - spring.y) <= HYDRATION.drinkRadius + 0.001)
      assert.ok(human.logs.some(line => /bu de l’eau douce/u.test(line)))
      return
    }
  }
  assert.fail('L’humain doit effectivement atteindre la source et boire.')
}

test('une source visible par-delà un bras de mer reste accessible par la terre après une sauvegarde en route', async t => {
  const world = makeWorld(), human = world.humans[0]
  strait(world, 7, 11)
  const site = perceive(world, human).nearby.find(target => target.kind === 'fresh_water')
  assert.ok(site?.directPathBlocked)
  const engine = illuminate(world)
  engine.advance(1.05)
  assert.ok((human.thirst ?? 0) >= 93, 'le départ pour la source ne procure pas une gorgée à distance')
  assert.ok(Math.hypot(human.x - 4.5, human.y - 9.5) > 0.1)
  assert.ok(human.illuminationMind?.survival, 'le but en cours fait partie de la partie sauvegardée')

  const name = 'human-to-god-integration-illumination-detour'
  const writer = new WorldStorage(name), reader = new WorldStorage(name)
  t.after(async () => { await writer.close(); await reader.close(); await deleteDB(name) })
  await writer.load()
  await writer.save({ world, clock: engine.clock })
  const saved = await reader.load()
  assert.ok(saved)
  assert.deepEqual(saved.world.humans[0].illuminationMind, human.illuminationMind)
  reachSpring(new SimulationEngine(saved.world, undefined, saved.clock))
  reachSpring(engine)
})

test('il mange la baie accessible avant un trajet pour boire et laisse un vrai buisson récolté', () => {
  const world = makeWorld(), human = world.humans[0]
  human.x = 6.5
  human.hunger = 97
  human.thirst = 65
  world.resources.push({ id: 'berry-1', kind: 'berry_safe', x: 6.5, y: 9.5, regrowthRemaining: 0 })
  const engine = illuminate(world)
  engine.advance(TICK_SECONDS)
  assert.ok(human.hunger < 70)
  assert.ok(world.resources[0].regrowthRemaining > 0)
  assert.ok((human.thirst ?? 0) >= 65)
  reachSpring(engine)
})

test('un Illuminé peut mourir de soif si la seule source est réellement hors de portée', () => {
  const world = makeWorld(), human = world.humans[0]
  strait(world, 0, world.height - 1)
  human.health = 3
  human.thirst = 100
  const engine = illuminate(world)
  engine.advance(15)
  assert.equal(world.humans.length, 0)
  const death = world.familyArchive?.find(person => person.id === human.id)?.death
  assert.match(death?.cause ?? '', /soif/u)
  assert.ok(world.remains?.some(remains => remains.sourceId === human.id))
})

test('un témoin éloigné conserve ses connaissances personnelles quand un autre humain reçoit le don', () => {
  const world = makeWorld()
  const witness = createFounder('human-2', 'Naïa', { x: 22.5, y: 1.5 }, () => 0.4)
  world.humans.push(witness)
  world.nextHumanId = 3
  const engine = illuminate(world)
  engine.advance(TICK_SECONDS)
  assert.equal(witness.illuminatedAtAge, undefined)
  assert.equal(witness.illuminationMind, undefined)
  assert.equal(witness.waterKnowledge?.fresh_water.confidence, 0)
  assert.equal(witness.knowledge.berry_safe.confidence, 0)
})

test('un Illuminé blessé et rassasié se repose et récupère effectivement de la santé', () => {
  const world = makeWorld(), human = world.humans[0]
  Object.assign(human, { health: 42, thirst: 8, hunger: 8, energy: 90 })
  const engine = illuminate(world)
  engine.advance(TICK_SECONDS)
  assert.equal(human.activity, 'sleeping')
  assert.ok(human.health > 42)
  assert.match(human.illuminationMind?.thought ?? '', /blessé/u)
})
