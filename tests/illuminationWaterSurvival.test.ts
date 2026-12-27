import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { DECISION_SECONDS, HYDRATION, TICK_SECONDS } from '../src/engine/constants'
import { chooseSurvival } from '../src/engine/illumination/survival'
import { deliberate } from '../src/engine/illumination/deliberate'
import { rememberTerrain, terrainCell } from '../src/engine/illumination/explorationMemory'
import { explorationRoute, type IlluminationNavigation } from '../src/engine/illumination/routes'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { Position, World } from '../src/types/simulation'

function clearing(width: number, height: number, position: Position) {
  const person = createFounder('human-1', 'Uma', position, () => 0.8)
  Object.assign(person, { energy: 100, hunger: 0, thirst: 0, illuminatedAtAge: person.age })
  const world: World = { width, height, elapsedSeconds: 0, seed: 8, randomState: 43, nextHumanId: 2, maxGeneration: 1,
    hydrologyVersion: 1, weatherControl: 'dry', islands: [{ id: 'main', name: 'Clairière', ...position }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
    humans: [person], resources: [], objects: [], animals: [] }
  return { world, person }
}

test('au bord du foyer, une gorgée à portée reste possible devant un loup à distance', () => {
  const { world, person } = clearing(22, 16, { x: 8.5, y: 7.5 })
  person.thirst = 100
  world.tiles[7 * world.width + 7].freshwater = 'spring'
  world.fires = [{ cell: 8 * world.width + 8, fuel: 1, intensity: 1, hearth: true }]
  world.animals.push({ id: 'animal-1', kind: 'predator', species: 'wolf', age: 4, hunger: 0, x: 12.5, y: 7.5,
    motion: { heading: Math.PI / 2, wanderRemaining: 3, biteCooldown: 0 } })
  const view = perceive(world, person)
  assert.ok(view.senses?.refuge && !view.senses.refuge.step)
  const water = view.nearby.find(e => e.kind === 'fresh_water' && e.inReach)
  assert.ok(water)
  const lunge = { ...view, nearby: view.nearby.map(e => e.kind === 'predator'
    ? { ...e, x: person.x + 0.7, y: person.y, inReach: true } : e) }
  assert.notDeepEqual(deliberate(lunge), { type: 'interact', targetId: water.id })
  assert.deepEqual(deliberate(view), { type: 'interact', targetId: water.id })
  const before = person.thirst
  new SimulationEngine(world).advance(TICK_SECONDS)
  assert.ok((person.thirst ?? 100) < before - 30)
  assert.ok(person.logs.some(line => line.includes('A bu de l’eau douce')))
})

test('une faim sans piste sur une île entièrement observée ne bloque pas une source atteignable et utile', () => {
  const { world, person } = clearing(8, 3, { x: 0.5, y: 1.5 })
  person.thirst = 65
  person.hunger = 100
  world.tiles[world.width + 6].freshwater = 'spring'
  const water = perceive(world, person).nearby.find(e => e.kind === 'fresh_water')
  assert.ok(water && !water.inReach)
  const game = new SimulationEngine(world)
  game.advance(DECISION_SECONDS)
  assert.ok(person.x > 0.5)
  for (let i = 0; i < 12 && (person.thirst ?? 100) >= 55; i++) game.advance(DECISION_SECONDS)
  assert.ok((person.thirst ?? 100) < 55)
  assert.ok(person.hunger >= 99)
  assert.ok(person.logs.some(line => line.includes('A bu de l’eau douce')))
})

test('la marche plafonne au point d’accès physique de la source, à l’intérieur de la portée de boisson', () => {
  const { world, person } = clearing(22, 16, { x: 4.12, y: 4.23 })
  person.thirst = 97
  const spring = { x: 10.5, y: 8.5 }
  world.tiles[8 * world.width + 10].freshwater = 'spring'
  const first = deliberate(perceive(world, person))
  assert.ok(first?.type === 'move' && first.waypoint)
  assert.ok(Math.hypot(first.waypoint.x - spring.x, first.waypoint.y - spring.y) < HYDRATION.drinkRadius - 0.02)
  const game = new SimulationEngine(world)
  while (world.elapsedSeconds < 9 && (person.thirst ?? 0) >= 70) game.advance(DECISION_SECONDS)
  assert.ok((person.thirst ?? 100) < 70)
  assert.ok(Math.hypot(person.x - spring.x, person.y - spring.y) <= HYDRATION.drinkRadius)
})

test('une lisière mémorisée reste la cible lorsque deux passages sont également praticables hors de vue', () => {
  const { world, person } = clearing(22, 21, { x: 10.5, y: 10.5 })
  const perception = perceive(world, person)
  const surveyed: IlluminationNavigation = { left: 0, top: 0, size: 21, speed: 1.5, slowSeconds: 0,
    cells: Uint8Array.from({ length: 441 }, (_, cell) => {
      const x = cell % 21, y = Math.floor(cell / 21)
      if (y !== 10 || x < 2 || x > 18) return terrainCell.water
      return x === 2 || x === 18 ? terrainCell.unseen : terrainCell.open
    }) }
  const terrain = rememberTerrain({ ...perception, navigation: surveyed })
  const navigation: IlluminationNavigation = { left: 8, top: 8, size: 5, speed: 1.5, slowSeconds: 0,
    cells: Uint8Array.from({ length: 25 }, (_, cell) => Math.floor(cell / 5) === 2 ? terrainCell.open : terrainCell.water) }
  const view = { ...perception, navigation, illuminationMind: { terrain } }
  const defaultRoute = explorationRoute(view)
  assert.ok(defaultRoute)
  const other = { x: defaultRoute.destination.x < person.x ? 17.5 : 3.5, y: person.y }
  const committed = explorationRoute(view, other)
  assert.deepEqual(committed?.destination, other)
  assert.ok(committed?.complete && (committed.waypoint.x - person.x) * (other.x - person.x) > 0)
})

test('déplacer une source hors de vue ne change pas la reconnaissance avant qu’elle puisse être observée', () => {
  const { world } = clearing(37, 3, { x: 0.5, y: 1.5 })
  world.humans[0].thirst = 74
  const nearer = structuredClone(world), farther = structuredClone(world)
  nearer.tiles[nearer.width + 17].freshwater = 'spring'
  farther.tiles[farther.width + 27].freshwater = 'spring'
  const firstGame = new SimulationEngine(nearer), secondGame = new SimulationEngine(farther)
  let firstSight = false
  for (let turn = 0; turn < 8; turn++) {
    const first = perceive(nearer, nearer.humans[0]), second = perceive(farther, farther.humans[0])
    if (first.nearby.some(entity => entity.kind === 'fresh_water')) {
      assert.ok(!second.nearby.some(entity => entity.kind === 'fresh_water'))
      firstSight = true
      break
    }
    assert.ok(!second.nearby.some(entity => entity.kind === 'fresh_water'))
    assert.deepEqual(deliberate(first), deliberate(second))
    firstGame.advance(DECISION_SECONDS)
    secondGame.advance(DECISION_SECONDS)
    assert.equal(nearer.humans[0].x, farther.humans[0].x)
    assert.deepEqual(nearer.humans[0].illuminationMind, farther.humans[0].illuminationMind)
  }
  assert.ok(firstSight)
  while (nearer.elapsedSeconds < 18 && (nearer.humans[0].thirst ?? 0) >= 70) firstGame.advance(DECISION_SECONDS)
  assert.ok((nearer.humans[0].thirst ?? 100) < 70)
})

test('un détour thermique ne peut compter un long repos fictif pendant une recherche urgente', () => {
  const { world, person } = clearing(36, 36, { x: 17.5, y: 17.5 })
  person.thirst = 100
  person.thermalLoad = -68
  const view = { ...perceive(world, person), restSites: [
    { x: person.x + 1, y: person.y, energyGain: 1, healthSaved: 5, sleepRate: 1, immediateHealthSaved: 0.01 },
  ] }
  const decision = deliberate(view)
  assert.ok(decision?.type === 'move' && decision.reason === 'explore')
  const withoutUrgency = deliberate({ ...view, thirst: 0 })
  assert.ok(withoutUrgency?.type === 'move' && withoutUrgency.reason === 'anticipateExposure')
})

test('un détour coûteux pour une faim légère ne supplante pas une déshydratation qui abîme déjà le corps', () => {
  const { world, person } = clearing(65, 3, { x: 32.5, y: 1.5 })
  Object.assign(person, { hunger: 25, thirst: 100, energy: 0, thermalLoad: -70 })
  person.spatialMemory.push({ x: 18.5, y: 1.5, kind: 'food', strength: 1, timestamp: 0 })
  const view = { ...perceive(world, person), travelSpeed: 0.2 }
  assert.ok(explorationRoute(view))
  const previous = { need: 'food' as const, lastLevel: 24, since: 0, evidence: 'remembered' as const,
    destination: { x: 18.5, y: 1.5 } }
  for (const prior of [undefined, previous]) {
    const decision = chooseSurvival(view, prior)
    assert.equal(decision?.intent.need, 'water')
    assert.ok(decision?.intent.searching)
    assert.ok(decision?.decision.type === 'move' && decision.decision.reason === 'explore')
  }
  // With the thirst relieved, the same remembered food can be worth the trip.
  const hydrated = chooseSurvival({ ...view, thirst: 0 }, previous)
  assert.equal(hydrated?.intent.need, 'food')
  assert.equal(hydrated?.decision.type, 'move')
})
