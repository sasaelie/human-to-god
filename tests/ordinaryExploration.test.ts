import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { recalledTerrain, rememberTerrain, terrainCell } from '../src/engine/illumination/explorationMemory'
import { frontierGain, ordinaryRouteTo } from '../src/engine/illumination/routes'
import { createFounder } from '../src/engine/mapGenerator'
import { chooseOrdinarySurvey, maxSurveySectors, ordinaryTerrainPatches, recordOrdinaryExploration } from '../src/engine/ordinaryExploration'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { Human, Position, Tile, World } from '../src/types/simulation'

const brain = new LocalLearningBrain()
const dry: Tile = { biome: 'grass', elevation: 0.1, island: 'main' }
const sea: Tile = { biome: 'deep_water', elevation: -1, island: null }

function atlas(width: number, height: number, at: Position, ground = dry): World {
  const person = createFounder('human-1', 'Ayo', at, () => 0.7)
  Object.assign(person, { health: 100, energy: 100, hunger: 0, thirst: 0, age: 25 })
  return {
    width, height, seed: 1, elapsedSeconds: 0, randomState: 73, hydrologyVersion: 1,
    weatherControl: 'dry', humans: [person], resources: [], objects: [], animals: [], nextHumanId: 2, maxGeneration: 1,
    tiles: Array.from({ length: width * height }, () => ({ ...ground })),
    islands: [{ id: 'main', name: 'Crique', ...at }],
  }
}

function recordVisit(world: World, human: Human, point: Position): void {
  Object.assign(human, point)
  recordOrdinaryExploration(human, perceive(world, human), { type: 'idle' })
}

test('la prospection vise une frontière atteignable sans savoir où pousse une baie cachée', () => {
  const left = atlas(30, 1, { x: 1.5, y: 0.5 })
  const right = structuredClone(left)
  left.resources.push({ kind: 'berry_safe', id: 'berry', x: 15.5, y: 0.5, regrowthRemaining: 0 })
  right.resources.push({ ...left.resources[0], x: 24.5 })
  const engines = [new SimulationEngine(left), new SimulationEngine(right)]
  let observed = false
  for (let i = 0; i < 10; i++) {
    const [a, b] = [left, right].map(world => perceive(world, world.humans[0]))
    if (a.nearby.some(entity => entity.id === 'berry') !== b.nearby.some(entity => entity.id === 'berry')) {
      observed = true
      break
    }
    assert.ok(a.exploration && b.exploration)
    assert.equal(recalledTerrain(a.exploration.terrain)(15, 0), terrainCell.unseen)
    assert.deepEqual(brain.decide(a, () => 0.9), brain.decide(b, () => 0.9))
    for (const engine of engines) engine.advance(1)
    const [first, second] = [left.humans[0], right.humans[0]]
    assert.deepEqual({ x: first.x, y: first.y }, { x: second.x, y: second.y })
    assert.equal(first.knowledge.berry_safe.confidence, 0)
  }
  assert.ok(observed, 'le mouvement finit par donner un indice réellement visible')
})

test('sur un secteur entièrement observé la marche cesse puis une baie redevenue disponible peut être goûtée', () => {
  const world = atlas(3, 1, { x: 1.5, y: 0.5 }), [person] = world.humans
  person.hunger = 85
  world.resources.push({ kind: 'berry_safe', id: 'berry', x: 2.5, y: 0.5, regrowthRemaining: 4 })
  const game = new SimulationEngine(world)
  game.advance(3)
  assert.deepEqual({ x: person.x, y: person.y }, { x: 1.5, y: 0.5 })
  assert.equal(person.knowledge.berry_safe.confidence, 0)
  game.advance(2)
  assert.ok(person.hunger < 70)
  assert.ok(person.knowledge.berry_safe.confidence > 0)
})

test('un détour mémorisé permet de revenir d’une impasse puis d’atteindre une frontière hors de vue', () => {
  const world = atlas(32, 13, { x: 6.5, y: 2.5 }, sea), [person] = world.humans
  for (let x = 6; x <= 20; x++) world.tiles[2 * world.width + x] = { ...dry }
  for (let y = 2; y <= 11; y++) world.tiles[y * world.width + 6] = { ...dry }
  for (let x = 6; x <= 20; x++) {
    recordVisit(world, person, { x: x + 0.5, y: 2.5 })
    world.elapsedSeconds++
  }
  const copy = structuredClone(world), walker = copy.humans[0]
  const before = perceive(copy, walker)
  const exit = chooseOrdinarySurvey(before, { x: 1, y: 0 })
  assert.ok(exit && exit.waypoint.x < walker.x && exit.destination.x < 7 && exit.destination.y > 2.5)
  const game = new SimulationEngine(copy)
  for (let i = 0; i < 25 && walker.y < 6; i++) game.advance(1)
  assert.ok(walker.y >= 6)
  assert.ok(walker.x < 7)
  assert.equal(walker.illuminatedAtAge, undefined)
})

test('un passage bloqué invalide l’objectif de prospection et laisse un autre cap accessible', () => {
  const world = atlas(24, 1, { x: 6.5, y: 0.5 }), [person] = world.humans
  const before = perceive(world, person)
  const goal = { x: 9.5, y: 0.5 }
  const walk = { type: 'move', reason: 'explore', waypoint: goal, direction: { x: 1, y: 0 } } as const
  recordOrdinaryExploration(person, before, walk, { target: goal, distance: 3 })
  world.tiles[7] = { ...sea }
  world.hydrologyVersion = 2
  applyDecision(world, person, walk, brain, () => 0.9)
  assert.equal(person.lastAction?.kind, 'move')
  assert.equal(person.lastAction.state, 'blocked')
  const blocked = perceive(world, person)
  assert.deepEqual(blocked.exploration?.failed, [{ ...goal, at: world.elapsedSeconds }])
  assert.equal(ordinaryRouteTo(blocked, goal), undefined)
  const next = chooseOrdinarySurvey(blocked, { x: 1, y: 0 })
  assert.ok(next && next.direction.x < 0)
})

test('la carte et les secteurs visités restent bornés, et la perception est détachée de la sauvegarde', () => {
  const world = atlas(208, 1, { x: 0.5, y: 0.5 }), [person] = world.humans
  for (let x = 0; x < 207; x++) {
    recordVisit(world, person, { x: x + 0.5, y: 0.5 })
    world.elapsedSeconds++
  }
  const memory = person.exploration
  assert.ok(memory)
  assert.equal(memory.terrain.length, ordinaryTerrainPatches)
  assert.equal(memory.visits.length, maxSurveySectors)
  assert.equal(recalledTerrain(memory.terrain)(0, 0), terrainCell.unseen)
  assert.equal(memory.visits.at(-1)?.x, person.x)
  const view = perceive(world, person)
  assert.ok(view.exploration)
  view.exploration.terrain[0].land[0] ^= 1
  view.exploration.visits[0].x = 0
  assert.notEqual(memory.visits[0].x, 0)
  assert.notDeepEqual(memory.terrain, view.exploration.terrain)
  const saved = structuredClone(view.exploration)
  recordOrdinaryExploration(person, view, { type: 'idle' })
  view.exploration.visits[0].x += 5
  view.exploration.terrain[0].land[0] ^= 1
  assert.deepEqual(person.exploration?.terrain, saved.terrain)
  assert.deepEqual(person.exploration?.visits, saved.visits)
})

test('la curiosité mesure le terrain encore à découvrir derrière chaque bord de la carte personnelle', () => {
  const seen = new Set(['0,0', '0,1', '0,-1', '-1,0'])
  const terrain = (x: number, y: number) => seen.has(x + ',' + y) ? terrainCell.open : terrainCell.unseen
  const deepFrontier = frontierGain(terrain, 0, 0)
  seen.add('2,0')
  assert.ok(deepFrontier > frontierGain(terrain, 0, 0), 'un simple trou sur la carte apporte moins de terrain neuf')
  seen.add('1,0')
  assert.equal(frontierGain(terrain, 0, 0), 0)
})

test('une halte pour examiner une trouvaille préserve brièvement la destination de prospection', () => {
  const world = atlas(30, 5, { x: 10.5, y: 2.5 }), [person] = world.humans
  const view = perceive(world, person)
  const route = chooseOrdinarySurvey(view, { x: 1, y: 0 })
  assert.ok(route)
  recordOrdinaryExploration(person, view, { type: 'move', reason: 'explore', direction: route.direction },
    { target: route.destination, distance: route.distance })
  world.elapsedSeconds++
  const atStop = perceive(world, person)
  recordOrdinaryExploration(person, atStop, { type: 'manipulate', action: { gesture: 'take', targetId: 'branche' } })
  assert.deepEqual(person.exploration?.destination, atStop.exploration?.destination)
  world.elapsedSeconds += 20
  const later = perceive(world, person).exploration
  assert.ok(!later?.destination && !later?.failed?.length, 'une halte prolongée ne déclare pas le passage infranchissable')
})

test('un trajet incomplet vise un bord à découvrir, même si une impasse est plus proche du souvenir', () => {
  const world = atlas(30, 24, { x: 3.5, y: 3.5 })
  const raw = perceive(world, world.humans[0])
  const cells = new Uint8Array(49).fill(terrainCell.closed)
  // East is a known cul-de-sac. South bends around it towards a gap in the chart.
  for (const [x, y] of [[3, 3], [4, 3], [3, 4], [3, 5]]) cells[7 * y + x] = terrainCell.open
  cells[7 * 6 + 3] = terrainCell.unseen
  const navigation = { left: 0, top: 0, size: 7, cells, speed: 1, slowSeconds: 0 }
  const terrain = rememberTerrain({ ...raw, navigation })!
  const view = { ...raw, navigation, exploration: { terrain, visits: [] } }
  const target = { x: 14.5, y: 11.5 }
  const route = ordinaryRouteTo(view, target, 1, true)
  assert.ok(route && !route.complete)
  assert.ok(route.direction.y > 0 && route.direction.x === 0)
  assert.ok(route.destination.x === 3.5 && route.destination.y >= 4.5 && route.destination.y <= 5.5)
  const known = ordinaryRouteTo(view, { x: 4.5, y: 3.5 })
  assert.ok(known?.complete && known.direction.x > 0, 'un but réel reste accessible dans l’impasse')
})

test('la rive opposée ne devient pas un trajet aller-retour entre deux cases entièrement reconnues', () => {
  const world = atlas(32, 1, { x: 4.5, y: 0.5 })
  world.tiles[6] = { ...sea }
  const human = world.humans[0]
  const target = { x: 16.5, y: 0.5 }
  recordVisit(world, human, { x: 3.5, y: 0.5 })
  const unknown = ordinaryRouteTo(perceive(world, human), target, 1, true)
  assert.ok(unknown && !unknown.complete && unknown.direction.x > 0, 'le relief cache encore l’eau')
  for (const x of [5.5, 4.5, 3.5]) {
    recordVisit(world, human, { x, y: 0.5 })
    const sight = perceive(world, human)
    assert.equal(ordinaryRouteTo(sight, target, 1, true), undefined)
  }
})

test('un passage déjà traversé reste utile si le souvenir à rejoindre est encore plus loin', () => {
  const world = atlas(30, 1, { x: 3.5, y: 0.5 })
  const human = world.humans[0]
  for (const x of [7.5, 6.5, 5.5, 4.5, 3.5]) recordVisit(world, human, { x, y: 0.5 })
  const view = perceive(world, human)
  const remembered = recalledTerrain(view.exploration!.terrain)
  assert.equal(remembered(7, 0), terrainCell.open)
  assert.equal(remembered(18, 0), terrainCell.unseen)
  const route = ordinaryRouteTo(view, { x: 18.5, y: 0.5 }, 1, true)
  assert.ok(route && !route.complete && route.direction.x > 0)
  assert.deepEqual(route.destination, { x: 6.5, y: 0.5 })
})

test('un trajet trop long pour une promenade reste praticable par étapes lorsque la réserve est vide', () => {
  const world = atlas(36, 1, { x: 1.5, y: 0.5 })
  const person = world.humans[0]
  Object.assign(person, { energy: 0, health: 35, hunger: 0, thirst: 0, thermalLoad: -72 })
  const body = perceive(world, person)
  const heading = { x: 1, y: 0 }
  assert.equal(chooseOrdinarySurvey(body, heading), undefined, 'la promenade peut attendre')
  for (const need of [{ thirst: 100 }, { hunger: 100 }]) {
    const route = chooseOrdinarySurvey({ ...body, ...need }, heading)
    assert.ok(route && route.seconds > 2 && route.direction.x > 0)
  }
  person.thirst = 100
  const decision = brain.decide(perceive(world, person), () => 0.9)
  assert.ok(decision.type === 'move' && decision.reason === 'explore')
  const engine = new SimulationEngine(world, brain)
  engine.advance(1)
  assert.ok(person.x > 1.5 && person.x < 2.5, 'la fatigue réduit encore le déplacement')
  assert.equal(person.energy, 0)
  assert.equal(person.thirst, 100)
})

test('la privation ne crée ni issue fictive, ni chemin à travers la mer', () => {
  const world = atlas(30, 1, { x: 1.5, y: 0.5 }, sea)
  world.tiles[1] = { ...dry }
  const person = world.humans[0]
  Object.assign(person, { thirst: 100, hunger: 100, energy: 0 })
  const view = perceive(world, person)
  assert.equal(chooseOrdinarySurvey(view, { x: 1, y: 0 }), undefined)
  assert.notEqual(brain.decide(view, () => 0.9).type, 'move')
})
