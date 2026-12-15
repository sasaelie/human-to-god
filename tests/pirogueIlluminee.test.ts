import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { workedPiece } from '../src/engine/brain/visibleResources'
import { recordLocationSightings } from '../src/engine/brain/resourceSightings'
import { moveHuman } from '../src/engine/systems/humanMovement'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { CANOE_FIBER, CANOE_WOOD, chooseCanoe, canoeReady, resolveCanoe, updateCanoes, validCanoes, type Canoe, type CanoeAction } from '../src/engine/illumination/canoes'
import type { World } from '../src/types/simulation'
import { isValidWorld } from '../src/storage/validateWorld'

function strait(): World {
  const width = 21, height = 13
  const human = createFounder('human-1', 'Ayo', { x: 6.5, y: 6.5 }, () => 0.8)
  Object.assign(human, { health: 100, energy: 100, hunger: 0, thirst: 0 })
  const world: World = {
    width, height, seed: 862, randomState: 892, calendar: { version: 2, legacyUntil: 0 }, elapsedSeconds: 0,
    hydrologyVersion: 1, weatherControl: 'dry', maxGeneration: 1, nextHumanId: 2,
    humans: [human], animals: [], objects: [], resources: [], islands: [
      { id: 'main', x: 3.5, y: 6.5, name: 'Auréa' }, { id: 'northwest', x: 15.5, y: 6.5, name: 'Îlot du Nord' }, { id: 'southeast', x: 20.5, y: 12.5, name: 'Îlot du Sud' },
    ], tiles: Array.from({ length: width * height }, (_, i) => {
      const col = i % width
      if (col >= 7 && col <= 11) return { biome: 'deep_water', elevation: -0.4, island: null }
      return { biome: 'grass', elevation: 0.1, island: i === width * height - 1 ? 'southeast' : col < 7 ? 'main' : 'northwest' }
    })
  }
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
  return world
}

test('la pirogue consomme les stocks réels, supporte la reprise en pleine eau et permet de débarquer sur l’îlot', () => {
  const world = strait(), human = world.humans[0], brain = new LocalLearningBrain()
  const wood = depositMaterial(world, 'branch', human, CANOE_WOOD + 0.3)
  const fibre = depositMaterial(world, 'fiber', human, CANOE_FIBER)
  assert.ok(wood && fibre)
  // Follow the decisions made by the bounded canoe planner using the game's physical action resolution.
  for (let turn = 0; turn < 30 && !world.canoes?.[0]?.pilotId; turn++) {
    const intent = chooseCanoe(perceive(world, human))
    assert.ok(intent, 'un geste de fabrication ou de mise à l’eau doit être disponible')
    applyDecision(world, human, intent.decision, brain, () => 0.5)
    if (human.moveDirection) moveHuman(world, human, human.moveDirection, 1)
  }
  const boat = world.canoes?.[0]
  assert.ok(boat && canoeReady(boat))
  assert.equal(boat.wood, CANOE_WOOD)
  assert.equal(boat.fiber, CANOE_FIBER)
  assert.equal(boat.pilotId, human.id)
  assert.ok(!world.objects?.includes(fibre) && Math.abs(wood.parts[0].mass - 0.3) < 1e-8)
  const next = chooseCanoe(perceive(world, human))!
  applyDecision(world, human, next.decision, brain, () => 0.5)
  updateCanoes(world, 0.15)
  assert.equal(world.tiles[Math.floor(human.y) * world.width + Math.floor(human.x)].biome, 'deep_water')
  assert.deepEqual({ x: human.x, y: human.y }, { x: boat.x, y: boat.y })
  assert.ok(isValidWorld(world))
  const copy = structuredClone(world)
  const wrong = structuredClone(copy)
  wrong.canoes![0].pilotId = 'absent'
  assert.equal(isValidWorld(wrong), false)
  function finish(state: World) {
    const engine = new SimulationEngine(state), boat = state.canoes![0]
    for (let i = 0; i < 30 && boat.pilotId; i++) engine.advance(0.5)
    assert.equal(boat.pilotId, undefined)
    const h = state.humans[0], cell = Math.floor(h.y) * state.width + Math.floor(h.x)
    assert.equal(state.tiles[cell].island, 'northwest')
    assert.ok(h.logs.some(line => line.includes('débarque')))
    assert.ok(isValidWorld(state))
  }
  finish(world); finish(copy)
  assert.deepEqual(copy.humans[0], world.humans[0])
})

test('une coque incomplète reste à quai et une consigne périmée ne débite rien', () => {
  const world = strait(), human = world.humans[0]
  const wood = depositMaterial(world, 'branch', human, 0.45)!
  wood.location = { kind: 'carried', humanId: human.id }
  const action = { type: 'canoe', verb: 'supply', objectId: wood.id, bank: { x: 6.5, y: 6.5 } } as const
  assert.deepEqual(resolveCanoe(world, human, action), { state: 'performed', effect: 'hullWood', massKg: 0.45, energySpent: 1 })
  assert.deepEqual(resolveCanoe(world, human, action), { state: 'refused', reason: 'unavailable' })
  const boat = world.canoes![0]
  assert.equal(boat.wood, 0.45)
  assert.deepEqual(resolveCanoe(world, human, { type: 'canoe', verb: 'shape', boatId: boat.id }),
    { state: 'refused', reason: 'unavailable' })
  assert.deepEqual(resolveCanoe(world, human, { type: 'canoe', verb: 'embark', boatId: boat.id }),
    { state: 'refused', reason: 'unavailable' })
  assert.equal(boat.pilotId, undefined)
  assert.equal(boat.formed, 0)
  assert.equal(validCanoes([{ ...boat, formed: 1 }], world), false)
})

test('la coque annonce seulement le bois débité, sa progression et sa mise à l’eau effective', () => {
  const world = strait(), human = world.humans[0], bank = { x: human.x, y: human.y }
  const wood = depositMaterial(world, 'branch', bank, CANOE_WOOD + 0.2)!
  const fibre = depositMaterial(world, 'fiber', bank, CANOE_FIBER)!
  const supply = (objectId: string): CanoeAction => ({ type: 'canoe', verb: 'supply', bank, objectId })
  assert.deepEqual(resolveCanoe(world, human, supply(wood.id)), { state: 'refused', reason: 'notHeld' })
  assert.equal(world.canoes, undefined)
  assert.equal(human.energy, 100)
  for (const object of [wood, fibre]) object.location = { kind: 'carried', humanId: human.id }
  const view = perceive(world, human)
  applyDecision(world, human, supply(wood.id), new LocalLearningBrain(), () => 0)
  assert.deepEqual(human.lastAction, { kind: 'work', at: world.elapsedSeconds, action: 'canoe', targetId: wood.id,
    state: 'performed', effect: 'hullWood', massKg: CANOE_WOOD, energySpent: 1 })
  recordLocationSightings(human, view, workedPiece(world, human, view))
  const residue = human.locationSightings?.find(site => site.id === wood.parts[0].id)
  assert.equal(residue?.stock, 'carried')
  assert.equal(residue?.stockKg, wood.parts[0].mass)
  assert.ok(Math.abs(wood.parts[0].mass - 0.2) < 1e-8)
  assert.deepEqual(resolveCanoe(world, human, supply(wood.id)), { state: 'refused', reason: 'complete' })
  assert.deepEqual(resolveCanoe(world, human, supply(fibre.id)), { state: 'performed', effect: 'hullFiber', massKg: CANOE_FIBER, energySpent: 1 })
  assert.ok(!world.objects!.includes(fibre))
  const boat = world.canoes![0]
  for (const progress of [0.25, 0.5, 0.75, 1]) {
    assert.deepEqual(resolveCanoe(world, human, { type: 'canoe', verb: 'shape', boatId: boat.id }), {
      state: 'performed', effect: progress === 1 ? 'hullReady' : 'hullShaped', progress, energySpent: 1.5,
    })
    assert.equal(boat.formed, progress)
  }
  assert.equal(human.energy, 92)
  assert.deepEqual(resolveCanoe(world, human, { type: 'canoe', verb: 'embark', boatId: boat.id }),
    { state: 'performed', effect: 'embarked' })
  assert.equal(boat.pilotId, human.id)
  assert.deepEqual(resolveCanoe(world, human, { type: 'canoe', verb: 'land', boatId: boat.id, cell: 6 * world.width + 6 }),
    { state: 'performed', effect: 'landed' })
  assert.equal(boat.pilotId, undefined)
})

test('la pagaie attend le mouvement réel, garde le débit partiel à l’obstacle et s’arrête à l’attente', () => {
  const world = strait(), human = world.humans[0], brain = new LocalLearningBrain()
  const bank = { x: human.x, y: human.y }
  const boat: Canoe = { ...bank, id: 'canoe-' + human.id, builderId: human.id, home: bank, formed: 1, wood: CANOE_WOOD, fiber: CANOE_FIBER, heading: 0 }
  world.canoes = [boat]
  const cell = 6 * world.width + 8
  const doWork = (action: CanoeAction) => applyDecision(world, human, action, brain, () => 0.5)
  const outcome = () => human.lastAction
  const paddle = { type: 'canoe', verb: 'paddle', boatId: boat.id, cell } as const
  doWork({ type: 'canoe', verb: 'embark', boatId: boat.id })
  const start = { x: human.x, y: human.y }
  const work = { kind: 'work', action: 'canoe', at: world.elapsedSeconds, targetId: boat.id }
  const energyBefore = human.energy
  applyDecision(world, human, { type: 'weave' }, brain, () => 0)
  assert.deepEqual(outcome(), { kind: 'work', at: world.elapsedSeconds, action: 'weave', state: 'refused', reason: 'unsafe' })
  assert.ok(isValidWorld(world))
  const closePassage = () => {
    world.tsunamis = [{ x: 8.5, y: 6.5, step: 0, charge: 1, startedAt: 0, front: [cell], visited: [cell] }]
  }
  doWork(paddle)
  assert.deepEqual(outcome(), { ...work, state: 'pending', effect: 'paddling' })
  assert.ok(isValidWorld(world))
  closePassage()
  updateCanoes(world, 0.5)
  assert.deepEqual(outcome(), { ...work, state: 'refused', reason: 'blocked' })
  assert.deepEqual({ x: human.x, y: human.y }, start)
  assert.equal(human.energy, energyBefore)

  world.tsunamis = []
  doWork(paddle)
  updateCanoes(world, 0.34)
  const moving = outcome()
  assert.ok(moving?.kind === 'work' && moving.state === 'performed')
  assert.equal(moving.effect, 'paddling')
  assert.equal(moving.distance, human.x - start.x)
  assert.equal(moving.energySpent, energyBefore - human.energy)
  assert.equal(Math.floor(human.x), 8)
  assert.ok(human.x < 8.5)
  closePassage()
  updateCanoes(world, 0.5)
  assert.deepEqual(outcome(), { ...moving, effect: 'paddleInterrupted' })
  assert.equal(boat.leg, undefined)
  assert.equal(boat.trail?.at(-1), cell)
  assert.ok(validCanoes(world.canoes, world))

  world.tsunamis = []
  doWork({ ...paddle, cell: cell + 1 })
  updateCanoes(world, 0.55)
  assert.ok(boat.leg !== undefined && Math.floor(human.x) === 9)
  const whileWaiting = { x: human.x, y: human.y, energy: human.energy }
  doWork({ type: 'canoe', verb: 'wait', boatId: boat.id })
  assert.deepEqual(outcome(), { ...work, state: 'performed', effect: 'waiting' })
  updateCanoes(world, 0.5)
  assert.deepEqual({ x: human.x, y: human.y, energy: human.energy }, whileWaiting)
  assert.ok(validCanoes(world.canoes, world))

  doWork(paddle)
  updateCanoes(world, 1)
  const arrived = outcome()
  assert.ok(arrived?.kind === 'work' && arrived.state === 'performed')
  assert.equal(arrived.effect, 'paddled')
  assert.equal(arrived.distance, whileWaiting.x - human.x)
  assert.equal(arrived.energySpent, whileWaiting.energy - human.energy)
  assert.equal(human.x, 8.5)
  assert.ok(isValidWorld(world))
})

test('le cerveau de production entreprend un chantier en autonomie, pagaie et accoste', () => {
  const world = strait(), human = world.humans[0]
  for (let i = 0; i < 10; i++) depositMaterial(world, 'branch', human, 0.9)
  for (let i = 0; i < 5; i++) depositMaterial(world, 'fiber', human, 0.27)
  for (let i = 0; i < 3; i++) depositMaterial(world, 'stone', human)
  world.tiles[6 * world.width + 5].freshwater = 'spring'
  world.resources.push({ id: 'resource-1', kind: 'berry_safe', x: 5.5, y: 7.5, regrowthRemaining: 0 })
  const engine = new SimulationEngine(world)
  for (let turn = 0; turn < 80 && !world.canoes?.some(b => b.lastLandingAt !== undefined); turn++) engine.advance(1)
  const boat = world.canoes?.[0]
  assert.ok(boat && canoeReady(boat) && boat.lastLandingAt !== undefined, JSON.stringify({ boat, x: human.x, y: human.y, thought: human.thought, logs: human.logs }))
  assert.equal(world.tiles[Math.floor(human.y) * world.width + Math.floor(human.x)].island, 'northwest')
})

test('une personne assoiffée traverse pour la seule source vue et ne boit qu’une fois débarquée', () => {
  const world = strait(), human = world.humans[0], bank = { x: human.x, y: human.y }
  world.tiles[6 * world.width + 12].freshwater = 'spring'
  human.thirst = 87
  world.canoes = [{ ...bank, id: 'canoe-' + human.id, builderId: human.id, home: bank, formed: 1, wood: CANOE_WOOD, fiber: CANOE_FIBER, heading: 0 }]
  const engine = new SimulationEngine(world)
  let sailed = false, drank = false
  for (let turn = 0; turn < 40 && !drank; turn++) {
    const before = human.thirst
    engine.advance(0.5)
    if (world.canoes[0].pilotId) sailed = true
    if (human.thirst < before - 20) {
      assert.equal(world.canoes[0].pilotId, undefined)
      assert.equal(world.tiles[Math.floor(human.y) * world.width + Math.floor(human.x)].island, 'northwest')
      drank = true
    }
  }
  assert.ok(sailed && drank, JSON.stringify({ boat: world.canoes[0], thought: human.thought, logs: human.logs }))
})

test('un feu, une vague ou une cabane pleine ferment la rive à un débarquement', () => {
  const world = strait(), human = world.humans[0], bank = { x: human.x, y: human.y }
  const boat = { ...bank, id: 'canoe-' + human.id, builderId: human.id, home: bank, formed: 1, wood: CANOE_WOOD, fiber: CANOE_FIBER, heading: 0 }
  world.canoes = [boat]
  const cell = 6 * world.width + 6
  world.fires = [{ cell, intensity: 1, fuel: 1 }]
  resolveCanoe(world, human, { type: 'canoe', verb: 'embark', boatId: boat.id })
  assert.equal(world.canoes[0].pilotId, undefined)
  world.fires = []
  resolveCanoe(world, human, { type: 'canoe', verb: 'embark', boatId: boat.id })
  assert.equal(world.canoes[0].pilotId, human.id)
  const land = { type: 'canoe', verb: 'land', boatId: boat.id, cell } as const
  world.tsunamis = [{ ...bank, step: 1, charge: 1, startedAt: 0, front: [cell], visited: [cell] }]
  resolveCanoe(world, human, land)
  assert.equal(world.canoes[0].pilotId, human.id)
  world.tsunamis = []
  world.fires = [{ cell, intensity: 1, fuel: 1 }]
  resolveCanoe(world, human, land)
  assert.equal(world.canoes[0].pilotId, human.id)
  assert.ok(!perceive(world, human).canoe?.chart?.landings.some(l => l.cell === cell))
  world.fires = []
  const residents = Array.from({ length: 5 }, (_, i) => createFounder('human-' + (i + 2), 'Nia', bank, () => 0.6))
  world.humans.push(...residents)
  world.huts = [{ ...bank, id: 'hut-' + residents[0].id, builderId: residents[0].id, frameKg: 3.6, coverKg: 0.54, residents: residents.map(r => r.id) }]
  resolveCanoe(world, human, land)
  assert.equal(world.canoes[0].pilotId, human.id)
  assert.ok(!perceive(world, human).canoe?.chart?.landings.some(l => l.cell === cell))
  world.humans.pop()
  resolveCanoe(world, human, land)
  assert.equal(world.canoes[0].pilotId, undefined)
})
