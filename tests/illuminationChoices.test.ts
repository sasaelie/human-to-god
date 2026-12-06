import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { remember } from '../src/engine/brain/cognitiveMemory'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { CANOE_FIBER, CANOE_WOOD, chooseCanoe, resourcePassages, updateCanoes, type Canoe } from '../src/engine/illumination/canoes'
import { deliberate } from '../src/engine/illumination/deliberate'
import { chooseHut, HUT_COVER_KG, HUT_FRAME_KG } from '../src/engine/illumination/huts'
import { choosePredatorHunt } from '../src/engine/illumination/implements'
import { chooseSite } from '../src/engine/illumination/projects'
import { routeTo } from '../src/engine/illumination/routes'
import { chooseSocialLife } from '../src/engine/illumination/socialLife'
import { chooseSurvival } from '../src/engine/illumination/survival'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { Position, Tile, World } from '../src/types/simulation'

const brain = new LocalLearningBrain()
const dry: Tile = { biome: 'grass', elevation: 0.1, island: 'main' }
const sea: Tile = { biome: 'deep_water', elevation: -0.4, island: null }
const cellAt = (world: World, x: number, y: number) => y * world.width + x

function atlas(width: number, height: number, at: Position, ground: (x: number, y: number) => Tile): World {
  const person = createFounder('human-1', 'Ayo', at, () => 0.8)
  Object.assign(person, { health: 100, energy: 100, hunger: 0, thirst: 0, age: 25 })
  const world: World = {
    width, height, seed: 862, randomState: 892, calendar: { version: 2, legacyUntil: 0 }, elapsedSeconds: 0,
    hydrologyVersion: 1, weatherControl: 'dry', maxGeneration: 1, nextHumanId: 2,
    humans: [person], animals: [], resources: [], objects: [],
    islands: [{ id: 'main', x: 2.5, y: 1.5, name: 'Auréa' }, { id: 'northwest', x: width - 3.5, y: 1.5, name: 'Îlot du Nord' },
      { id: 'southeast', x: width - 0.5, y: height - 0.5, name: 'Îlot du Sud' }],
    tiles: Array.from({ length: width * height }, (_, i) => ({ ...ground(i % width, Math.floor(i / width)) })),
  }
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: person.id }).ok)
  return world
}

function channel(left: number, right: number) {
  return (x: number): Tile => x >= left && x <= right ? sea : x > right ? { ...dry, island: 'northwest' } : dry
}

function canoe(builderId: string, place: Position): Canoe {
  return { ...place, home: { ...place }, id: 'canoe-' + builderId, builderId, formed: 1, wood: CANOE_WOOD, fiber: CANOE_FIBER, heading: 0 }
}

test('la cabane la plus proche derrière un chenal ne masque pas un abri accessible', () => {
  const world = atlas(21, 17, { x: 6.5, y: 6.5 }, channel(8, 9)), [person] = world.humans
  person.thermalLoad = -25
  const base = { builderId: person.id, frameKg: HUT_FRAME_KG, coverKg: HUT_COVER_KG, residents: [] }
  const blocked = { ...base, id: 'hut-blocked', x: 10.5, y: 6.5 }
  const open = { ...base, id: 'hut-open', x: 6.5, y: 12.5 }
  world.huts = [blocked]
  assert.equal(chooseHut(perceive(world, person)), undefined)
  world.huts.push(open)
  const view = perceive(world, person)
  assert.equal(view.huts?.sites.length, 2)
  const refuge = chooseHut(view)?.decision
  assert.equal(refuge?.type, 'move')
  assert.ok(refuge.direction.y > 0 && Math.abs(refuge.direction.x) < 1e-8)
})

test('une coque personnelle hors de vue ne masque pas la pirogue disponible au quai', () => {
  const world = atlas(21, 30, { x: 6.5, y: 6.5 }, channel(7, 11)), [person] = world.humans
  const hidden = canoe(person.id, { x: 6.5, y: 25.5 })
  const harbour = canoe('human-2', { x: person.x, y: person.y })
  world.canoes = [hidden]
  assert.equal(chooseCanoe(perceive(world, person)), undefined)
  world.canoes.push(harbour)
  const action = chooseCanoe(perceive(world, person))?.decision
  assert.deepEqual(action, { type: 'canoe', verb: 'embark', boatId: harbour.id })
  applyDecision(world, person, action, brain, () => 0.5)
  assert.equal(harbour.pilotId, person.id)
  assert.equal(hidden.pilotId, undefined)
})

test('un trajet terrestre mémorisé et une traversée visible se comparent avant le choix de ravitaillement', () => {
  const world = atlas(32, 13, { x: 14.5, y: 6.5 }, channel(15, 18)), [person] = world.humans
  world.tiles[cellAt(world, 19, 6)].freshwater = 'spring'
  world.tiles[cellAt(world, 0, 6)].freshwater = 'spring'
  person.thirst = 87
  world.canoes = [canoe(person.id, { x: person.x, y: person.y })]
  remember(person, { kind: 'water', x: 0.5, y: 6.5, strength: 1, timestamp: world.elapsedSeconds, source: 'reported' })
  const view = perceive(world, person)
  const best = chooseSurvival(view)
  assert.equal(best?.transport, 'canoe')
  assert.equal(best.intent.evidence, 'seen')
  assert.ok(resourcePassages(view, 'water').length)
  const action = deliberate(view)
  assert.ok(action?.type === 'canoe' && action.verb === 'embark')
  applyDecision(world, person, action, brain, () => 0.5)
  assert.equal(world.canoes[0].pilotId, person.id)
  const game = new SimulationEngine(world)
  for (let turn = 0; turn < 24 && person.thirst > 75; turn++) game.advance(0.5)
  assert.ok(person.thirst < 75)
  assert.equal(world.canoes[0].pilotId, undefined)

  const local = atlas(32, 13, { x: 14.5, y: 6.5 }, channel(15, 18))
  const walker = local.humans[0]
  local.tiles[cellAt(local, 19, 6)].freshwater = 'spring'
  local.tiles[cellAt(local, 13, 6)].freshwater = 'spring'
  local.canoes = [canoe(walker.id, walker)]
  walker.thirst = 87
  const nearer = perceive(local, walker)
  assert.ok(resourcePassages(nearer, 'water').length)
  assert.equal(chooseSurvival(nearer)?.transport, 'land')
  assert.equal(deliberate(nearer)?.type, 'interact')
})

test('un lieu indiqué garde sa provenance jusqu’à une observation directe et ne devient pas un repas', () => {
  const world = atlas(32, 13, { x: 14.5, y: 6.5 }, () => dry), [person] = world.humans
  person.thirst = 87
  const spot = { x: 0.5, y: 6.5 }
  remember(person, { ...spot, kind: 'water', timestamp: 0, strength: 1, source: 'reported' })
  const choice = chooseSurvival(perceive(world, person))
  assert.equal(choice?.intent.evidence, 'reported')
  assert.equal(choice.decision.type, 'move')
  assert.match(choice.reason, /indiqué/)
  assert.equal(person.thirst, 87)
  remember(person, { ...spot, kind: 'water', timestamp: 1, strength: 0.9 })
  assert.equal(person.spatialMemory[0].source, undefined)
})

test('les trajets jusqu’aux provisions partent de la parcelle envisagée', () => {
  function choose(withChannel: boolean) {
    const world = atlas(21, 17, { x: 8.5, y: 3.5 }, (x, y) => withChannel && x === 10 && y >= 3 && y <= 14 ? sea : dry)
    world.tiles[cellAt(world, 9, 8)].freshwater = 'spring'
    world.resources.push({ id: 'food', kind: 'berry_safe', x: 9.5, y: 7.5, regrowthRemaining: 0 })
    const view = perceive(world, world.humans[0])
    assert.ok(view.illuminationProject)
    const sites = [{ x: 11.5, y: 8.5 }, { x: 5.5, y: 8.5 }]
    assert.ok(sites.every(site => routeTo(view, site)?.complete))
    return chooseSite(view, { ...view.illuminationProject, shelterSites: sites })
  }
  assert.deepEqual(choose(false), { x: 11.5, y: 8.5 })
  assert.deepEqual(choose(true), { x: 5.5, y: 8.5 })
})

test('la vague invalide la prochaine étape de rame même après la décision', () => {
  const world = atlas(21, 13, { x: 6.5, y: 6.5 }, channel(7, 11)), [person] = world.humans
  const boat = canoe(person.id, { x: person.x, y: person.y })
  world.canoes = [boat]
  applyDecision(world, person, { type: 'canoe', verb: 'embark', boatId: boat.id }, brain, () => 0.5)
  const intended = chooseCanoe(perceive(world, person))?.decision
  assert.ok(intended?.type === 'canoe' && intended.verb === 'paddle')
  applyDecision(world, person, intended, brain, () => 0.5)
  assert.equal(boat.leg, intended.cell)
  const position = { x: person.x, y: person.y }
  world.tsunamis = [{ ...position, step: 1, charge: 1, startedAt: 0, front: [intended.cell], visited: [intended.cell] }]
  const revised = chooseCanoe(perceive(world, person))?.decision
  assert.ok(revised?.type === 'canoe' && revised.verb === 'paddle' && revised.cell !== intended.cell)
  updateCanoes(world, 1)
  assert.deepEqual({ x: person.x, y: person.y }, position)
  assert.equal(boat.leg, undefined)
  applyDecision(world, person, revised, brain, () => 0.5)
  updateCanoes(world, 1)
  assert.notDeepEqual({ x: person.x, y: person.y }, position)
})

test('un partenaire visible exige un passage complet et la recherche vise la cible par un détour connu', () => {
  const world = atlas(21, 13, { x: 6.5, y: 6.5 }, (x, y) => x === 8 && y >= 5 ? sea : dry), [person] = world.humans
  const peer = createFounder('human-2', 'Uma', { x: 9.5, y: 6.5 }, () => 0.8)
  peer.sex = 'female'
  person.sex = 'male'
  world.humans.push(peer)
  const choice = chooseSocialLife(perceive(world, person))
  assert.equal(choice?.purpose, 'courtship')
  assert.equal(choice.decision.type, 'move')
  assert.equal(choice.decision.targetId, peer.id)
  const separated = atlas(21, 13, { x: 6.5, y: 6.5 }, channel(8, 8))
  separated.humans[0].sex = 'male'
  separated.humans.push(peer)
  assert.equal(perceive(separated, separated.humans[0]).courtship, undefined)
})

test('un témoin ou une alerte ne fournit pas un renfort pour chasser deux loups', () => {
  const world = atlas(21, 13, { x: 6.5, y: 6.5 }, () => dry), [person] = world.humans
  const peer = createFounder('human-2', 'Uma', { x: 6.5, y: 8.5 }, () => 0.8)
  world.humans.push(peer)
  const stick = depositMaterial(world, 'branch', person)
  assert.ok(stick)
  applyDecision(world, person, { type: 'craftImplement', kind: 'huntingStaff', targetId: stick.id }, brain, () => 0.5)
  const wolf = { kind: 'predator' as const, species: 'wolf' as const, id: 'animal-1', x: 7.5, y: 6.5,
    health: 100, hunger: 100, energy: 100, age: 5 }
  world.animals.push(wolf)
  assert.ok(choosePredatorHunt(perceive(world, person)))
  world.animals.push({ ...wolf, id: 'animal-2', x: 8.5 })
  assert.equal(choosePredatorHunt(perceive(world, person)), undefined)
  peer.cooperation = { warning: { predatorId: wolf.id, x: wolf.x, y: wolf.y, fromId: person.id, strength: 1, at: 0 } }
  assert.equal(choosePredatorHunt(perceive(world, person)), undefined)
  person.cooperation = { rally: { predatorId: wolf.id, at: 0 } }
  peer.cooperation.rally = { predatorId: wolf.id, leaderId: person.id, at: 0 }
  assert.ok(choosePredatorHunt(perceive(world, person)))
  world.elapsedSeconds = 4
  assert.equal(choosePredatorHunt(perceive(world, person)), undefined)
})
