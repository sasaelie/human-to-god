import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { closestVisible } from '../src/engine/animalSociety'
import { cellAt, seaCell, terrainElevationAt } from '../src/engine/disasterTerrain'
import { createFounder } from '../src/engine/mapGenerator'
import { nearbyDrinkSites } from '../src/engine/hydrology'
import { canSeeAcrossRelief } from '../src/engine/sight'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { PerceptionIndex } from '../src/engine/systems/perceptionIndex'
import type { Position, Tile, World } from '../src/types/simulation'

const brain = new LocalLearningBrain()
const draw = () => 0.99
const point = { x: 4.5, y: 3.5 }

function scene() {
  const human = createFounder('human-1', 'Ayo', { x: 2.5, y: 3.5 }, draw)
  human.knowledge.berry_safe = { value: 1, confidence: 1, hungerRelief: 1 }
  human.hunger = 85
  human.thirst = 70
  human.energy = 100
  const berry = { id: 'resource-1', kind: 'berry_safe' as const, ...point, regrowthRemaining: 0 }
  const world: World = { width: 9, height: 7, tiles: Array.from({ length: 63 }, (): Tile => (
    { biome: 'grass', elevation: 0.1, island: 'main' })), seed: 1, randomState: 1, elapsedSeconds: 0,
    humans: [human], resources: [berry], animals: [], islands: [{ id: 'main', name: 'Île', ...point }],
    nextHumanId: 2, maxGeneration: 1, objects: [] }
  return { world, human, berry }
}

const ridge = { island: 'main', biome: 'rock', elevation: 0.9 } as const
const channel = { island: null, biome: 'deep_water', elevation: -0.5 } as const
function barrier(world: World, tile: Tile) {
  world.tiles = world.tiles.map((prior, index) => index % world.width === 3 ? { ...tile } : prior)
}

test('la vue, le trajet direct et la portée de la main sont trois observations distinctes, même avec index', () => {
  for (const indexed of [false, true]) {
    const { world, human, berry } = scene()
    const vision = () => perceive(world, human, undefined, indexed ? new PerceptionIndex(world) : undefined)
    const fruit = () => vision().nearby.find(item => item.id === berry.id)
    assert.equal(fruit()?.inReach, true)
    barrier(world, ridge)
    assert.equal(fruit(), undefined)
    applyDecision(world, human, { type: 'interact', targetId: berry.id }, brain, draw)
    assert.equal(berry.regrowthRemaining, 0)
    barrier(world, channel)
    assert.equal(fruit()?.directPathBlocked, true)
    assert.equal(fruit()?.inReach, false)
    const intent = brain.decide(vision(), draw)
    assert.ok(!('targetId' in intent) || intent.targetId !== berry.id)
    applyDecision(world, human, { type: 'interact', targetId: berry.id }, brain, draw)
    assert.equal(human.hunger, 85)
    assert.equal(berry.regrowthRemaining, 0)
    applyDecision(world, human, { type: 'move', reason: 'approach', targetId: berry.id, direction: { x: 0, y: 1 } }, brain, draw)
    assert.equal(human.activity, 'idle', 'un choix ancien doit revalider la cible avant de bouger')
    barrier(world, { biome: 'grass', elevation: 0.1, island: 'main' })
    applyDecision(world, human, { type: 'interact', targetId: berry.id }, brain, draw)
    assert.equal(human.hunger, 50)
  }
})

test('une source visible à deux cases derrière un chenal ne désaltère pas et ne masque pas une source atteignable', () => {
  const { world, human } = scene()
  world.resources = []
  world.tiles[3 * world.width + 4].freshwater = 'spring'
  const fresh = () => perceive(world, human).nearby.find(site => site.kind === 'fresh_water')
  const drink = fresh()
  assert.ok(drink?.inReach)
  barrier(world, ridge)
  assert.equal(fresh(), undefined)
  barrier(world, channel)
  assert.equal(fresh()?.directPathBlocked, true)
  assert.equal(fresh()?.inReach, false)
  applyDecision(world, human, { type: 'interact', targetId: drink.id }, brain, draw)
  assert.equal(human.thirst, 70)
  assert.equal(human.waterKnowledge?.fresh_water.confidence ?? 0, 0)
  world.tiles = world.tiles.map((tile, cell) => cell === world.width * 2 ? { ...tile, freshwater: 'spring' } : tile)
  const nearBank = nearbyDrinkSites(world, human, 12).find(site => site.kind === 'fresh_water')
  assert.ok(nearBank && nearBank.x === 0.5 && nearBank.y === 2.5 && nearBank.contact && !nearBank.directPathBlocked)
  assert.ok(Math.hypot(nearBank.contact.x - nearBank.x, nearBank.contact.y - nearBank.y) < 2)
  human.x = 0.5
  const reachable = fresh()
  assert.ok(reachable?.inReach)
  applyDecision(world, human, { type: 'interact', targetId: reachable.id }, brain, draw)
  assert.equal(human.thirst, 30)
})

test('un loup ne choisit pas une proie masquée par la crête comme cible de poursuite', () => {
  const { world, human } = scene()
  const wolf = { ...point, kind: 'predator' as const, species: 'wolf' as const, id: 'wolf' }
  assert.equal(closestVisible(world, wolf, 'main', [human], 10)?.id, human.id)
  barrier(world, ridge)
  assert.equal(closestVisible(world, wolf, 'main', [human], 10), undefined)
  barrier(world, channel)
  assert.equal(closestVisible(world, wolf, 'main', [human], 10), undefined)
})

test('tester la hauteur minimale par case conserve la visibilité et tient compte du relief modifié', () => {
  const { world, human } = scene()
  function everySample(from: Position, to: Position) {
    const origin = cellAt(world, from), destination = cellAt(world, to)
    if (origin === destination) return true
    const height = (cell: number) => seaCell(world, cell) ? 0 : terrainElevationAt(world, cell)
    const start = height(origin) + 0.06, end = height(destination) + 0.04
    const dx = from.x - to.x, dy = from.y - to.y
    const steps = Math.ceil(4 * Math.max(Math.abs(dx), Math.abs(dy)))
    for (let i = 1; i < steps; i++) {
      const progress = i / steps
      const cell = cellAt(world, { x: from.x - dx * progress, y: from.y - dy * progress })
      if (cell !== origin && cell !== destination && height(cell) >= start + (end - start) * progress) return false
    }
    return true
  }
  const points = world.tiles.map((_, cell) => ({
    x: cell % world.width + ((cell * 7) % 11 + 0.5) / 11,
    y: Math.floor(cell / world.width) + ((cell * 3) % 5 + 0.5) / 5,
  }))
  const matchesSamples = () => {
    const index = new PerceptionIndex(world)
    for (const from of points) {
      for (const to of points) {
        const expected = everySample(from, to)
        assert.equal(canSeeAcrossRelief(world, from, to), expected)
        assert.equal(index.canSee(from, to), expected)
      }
    }
  }
  const ridgeCell = 3 * world.width + 3
  world.tiles[ridgeCell].elevation = 0.3
  assert.equal(canSeeAcrossRelief(world, human, point), false)
  matchesSamples()
  world.craters = [{ x: 3.5, y: 3.5, radius: 0.9, depth: 0.1 }]
  assert.equal(canSeeAcrossRelief(world, human, point), false)
  world.craters = [{ ...world.craters[0], depth: 0.3 }]
  assert.equal(canSeeAcrossRelief(world, human, point), true)
  matchesSamples()
  world.craters = []
  world.tiles[ridgeCell] = { ...channel }
  assert.equal(canSeeAcrossRelief(world, human, point), true)
  matchesSamples()
})
