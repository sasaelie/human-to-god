import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { HYDRATION } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { explorationRoute, routeOffFire, routeTo } from '../src/engine/illumination/routes'
import { rememberTerrain, validExplorationMemory } from '../src/engine/illumination/explorationMemory'

function corridor(width: number, height: number, x: number, y: number): World {
  const pos = { x: x + 0.5, y: y + 0.5 }
  const human = createFounder('human-1', 'Uma', pos, () => 0.8)
  Object.assign(human, { energy: 100, hunger: 0, thirst: 0 })
  const world: World = { width, height, elapsedSeconds: 0, seed: 8, randomState: 43, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Éperon', ...pos }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'deep_water', elevation: -1, island: null })),
    humans: [human], resources: [], objects: [], animals: [] }
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
  return world
}
function land(world: World, x: number, y: number) {
  world.tiles[y * world.width + x] = { biome: 'grass', island: 'main', elevation: 0 }
}

test('au bord du monde, un couloir déjà entièrement observé ne déclenche plus de navette de reconnaissance', () => {
  const world = corridor(9, 3, 0, 1)
  for (let x = 0; x < 9; x++) land(world, x, 1)
  const human = world.humans[0]
  human.hunger = 88
  const p = perceive(world, human)
  assert.equal(explorationRoute(p), undefined)
  assert.ok(routeTo(p, { x: 8.5, y: 1.5 })?.complete, 'la même voie reste disponible pour un déplacement utile')
  assert.ok(routeOffFire(p), 'la fuite peut aboutir sur un terrain déjà exploré')
  const engine = new SimulationEngine(world)
  for (let i = 0; i < 10; i++) engine.advance(1)
  assert.equal(human.x, 0.5)
  assert.equal(human.y, 1.5)
  assert.ok(validExplorationMemory(human.illuminationMind?.terrain, world.width, world.height))
})

test('après reprise dans une longue impasse, la mémoire guide le retour à la bifurcation puis vers des baies hors de vue', () => {
  let world = corridor(87, 43, 35, 10)
  const junction = 35, end = 73, trailY = 10
  for (let x = 31; x <= end; x++) land(world, x, trailY)
  for (let y = trailY; y <= 37; y++) land(world, junction, y)
  world.resources.push({ id: 'resource-1', x: junction + 0.5, y: 36.5, kind: 'berry_safe', regrowthRemaining: 0 })
  let human = world.humans[0]
  // Fixture: the person really saw the junction on an earlier trip into the dead end.
  // Populate the same terrain observations as normal decisions, without revealing the berry.
  for (let x = junction; x <= end; x++) {
    human.x = x + 0.5
    const p = perceive(world, human)
    assert.ok(!p.nearby.some(e => e.id === 'resource-1'))
    const mind = human.illuminationMind ??= {}
    mind.terrain = rememberTerrain(p, mind.terrain)
  }
  world = structuredClone(world)
  human = world.humans[0]
  const seen = perceive(world, human)
  const exit = explorationRoute(seen)
  assert.ok(exit && exit.waypoint.x < human.x)
  assert.ok(exit.destination.y > trailY + 2 && exit.destination.x < end - 12, 'la sortie visée se trouve au-delà du champ de vision')
  human.hunger = 87
  const engine = new SimulationEngine(world)
  let reachedJunction = false
  for (let t = 0; t < 115 && world.humans.includes(human); t++) {
    const before = human.hunger
    engine.advance(0.5)
    if (human.x < junction + 1.5) reachedJunction = true
    if (human.hunger < before - 10) {
      assert.ok(reachedJunction)
      assert.ok(human.y >= 34.5)
      return
    }
  }
  assert.fail('L’humain doit sortir de l’impasse et atteindre la nourriture aperçue en chemin. ' + human.illuminationMind?.history?.join(' / '))
})

test('une source connue de l’autre côté d’un chenal est rejointe en repassant par le détour terrestre mémorisé', () => {
  const x = 7, y = 31, farX = 12, bridgeY = 5
  const world = corridor(24, 40, x, y)
  for (let row = bridgeY; row <= y; row++) {
    land(world, x, row)
    land(world, farX, row)
  }
  for (let col = x; col <= farX; col++) land(world, col, bridgeY)
  const spring = { x: farX + 0.5, y: y + 0.5 }
  world.tiles[y * world.width + farX].freshwater = 'spring'
  const h = world.humans[0]
  assert.equal(routeTo(perceive(world, h), spring, 1), undefined)
  const remember = (col: number, row: number) => {
    h.x = col + 0.5
    h.y = row + 0.5
    const mind = h.illuminationMind ??= {}
    mind.terrain = rememberTerrain(perceive(world, h), mind.terrain)
  }
  remember(farX, y)
  remember(x, y)
  assert.equal(routeTo(perceive(world, h), spring, 1), undefined, 'avoir vu deux rives ne révèle aucune liaison entre elles')
  for (let row = y; row >= bridgeY; row--) remember(farX, row)
  for (let col = farX; col >= x; col--) remember(col, bridgeY)
  for (let row = bridgeY; row <= y; row++) remember(x, row)
  h.spatialMemory.push({ kind: 'water', ...spring, timestamp: world.elapsedSeconds, strength: 1 })
  h.thirst = 93
  const engine = new SimulationEngine(world)
  const first = routeTo(perceive(world, h), spring, 1)
  assert.ok(first?.complete && first.waypoint.y < h.y && first.distance > 45)
  let reachedBridge = false
  for (let step = 0; step < 100; step++) {
    const before = h.thirst ?? 0
    engine.advance(0.5)
    assert.notEqual(world.tiles[Math.floor(h.y) * world.width + Math.floor(h.x)].biome, 'deep_water')
    if (h.y < bridgeY + 1) reachedBridge = true
    if ((h.thirst ?? 0) < before - 20) {
      assert.ok(reachedBridge)
      assert.ok(Math.hypot(spring.x - h.x, spring.y - h.y) <= HYDRATION.drinkRadius + 1e-8)
      return
    }
  }
  assert.fail('Le premier verre doit être bu sur la berge qui porte la source. ' + h.illuminationMind?.history?.join(' / '))
})

test('la perception de terrain est détachée et les limites aperçues ne deviennent jamais une passerelle', () => {
  const world = corridor(9, 3, 0, 1)
  land(world, 0, 1)
  const h = world.humans[0]
  const p = perceive(world, h)
  const forged = rememberTerrain(p)!
  assert.ok(validExplorationMemory(forged, world.width, world.height))
  const exterior = forged.find(patch => patch.x < 0)!
  exterior.land = [...exterior.seen]
  assert.equal(validExplorationMemory(forged, world.width, world.height), false)
  p.navigation!.ground!.fill(1)
  p.navigation!.cells.fill(1)
  assert.equal(explorationRoute(perceive(world, h)), undefined)
})
