import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { TICK_SECONDS } from '../src/engine/constants'
import { foodStage } from '../src/engine/cooking'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { SurvivalChoice } from '../src/engine/illumination/survival'
import { chooseCampCooking, placeHearthPiece } from '../src/engine/illumination/campCooking'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'
import type { World } from '../src/types/simulation'

function clearing(): World {
  const width = 17, height = 13
  const human = createFounder('human-1', 'Ayla', { x: 4.5, y: 4.5 }, () => 0.8)
  Object.assign(human, { energy: 93, thirst: 4, hunger: 32, health: 100, age: 24 })
  const tiles: World['tiles'] = Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.25 }))
  tiles[0].island = 'northwest'
  tiles[tiles.length - 1].island = 'southeast'
  return { width, height, tiles, seed: 42091, randomState: 73, elapsedSeconds: 0, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Clairière', x: 4.5, y: 4.5 }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: 16.5, y: 12.5 }], nextHumanId: 2, nextAnimalId: 2, maxGeneration: 1,
    humans: [human], animals: [], resources: [], objects: [], fireStonesSeeded: true,
    remains: [{ x: 4.5, y: 4.5, sourceId: 'animal-1', species: 'deer', decay: 0 }] }
}

function ingredients(world: World) {
  const first = depositMaterial(world, 'stone', { x: 5.5, y: 5.5 }, 0.6)!
  const second = depositMaterial(world, 'stone', { x: 8.5, y: 5.5 }, 0.65)!
  first.parts[0].fireStone = true
  second.parts[0].fireStone = true
  return { stones: [first, second], wood: depositMaterial(world, 'branch', { x: 4.5, y: 3.5 }, 0.45)! }
}

function illuminate(world: World) {
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: world.humans[0].id }).ok)
  return engine
}

test('en partant de pièces éparses un Illuminé allume le feu, fait cuire la viande puis mange la portion réelle', () => {
  const world = clearing(), human = world.humans[0], { stones, wood } = ingredients(world)
  const engine = illuminate(world)
  let cookingSave: World | undefined
  for (let i = 0; i < 50 / TICK_SECONDS; i++) {
    engine.advance(TICK_SECONDS)
    const portion = world.objects!.find(o => o.parts[0].kind === 'meat')
    if (!cookingSave && portion?.location.kind === 'ground' && (portion.parts[0].cooked ?? 0) > 0) cookingSave = structuredClone(world)
    if (human.mealKnowledge?.cooked?.hungerRelief) break
  }
  assert.ok(world.fires?.some(f => f.hearth), 'un vrai foyer allumé avec le bois au sol')
  assert.ok(stones.every(s => world.objects!.includes(s) && s.location.kind === 'ground'))
  assert.ok(!world.objects!.includes(wood), 'le bois est devenu le combustible du foyer')
  assert.ok(cookingSave, 'une portion au sol a commencé à cuire')
  assert.ok(cookingSave.humans[0].illuminationMind?.camp)
  assert.equal(world.remains?.[0].meatTaken, true)
  assert.ok(human.mealKnowledge?.cooked?.hungerRelief && human.hunger < 12)
  assert.ok(!world.objects!.some(o => foodStage(o)))
  assert.equal(human.health, 100, 'la cuisinière opère depuis le bord')
  assert.ok(world.journal?.some(e => e.message.includes('cuite')))
  const resumed = new SimulationEngine(cookingSave)
  for (let i = 0; i < 20 / TICK_SECONDS && !cookingSave.humans[0].mealKnowledge?.cooked?.hungerRelief; i++) resumed.advance(TICK_SECONDS)
  assert.ok(cookingSave.humans[0].mealKnowledge?.cooked?.hungerRelief)
})

test('un feu faible reçoit du bois sec avant cuisson sans prélever deux fois la même branche', () => {
  const world = clearing(), human = world.humans[0]
  const wood = depositMaterial(world, 'branch', { x: 4.5, y: 3.5 }, 0.45)!
  world.fires = [{ cell: 4 * world.width + 5, fuel: 0.06, intensity: 1, hearth: true }]
  const engine = illuminate(world)
  for (let i = 0; i < 16 / TICK_SECONDS && !human.mealKnowledge?.cooked?.hungerRelief; i++) engine.advance(TICK_SECONDS)
  assert.ok(wood.parts[0].mass < 0.45 && wood.parts[0].lit, 'le bois réel entretient le foyer')
  assert.equal(wood.location.kind, 'ground')
  assert.ok(human.mealKnowledge?.cooked?.hungerRelief)
  assert.ok(!placeHearthPiece(world, human, { type: 'setHearthPiece', targetId: wood.id, cell: 4 * world.width + 5 }))
})

test('une soif urgente interrompt la cuisine et une branche détrempée ne fait pas démarrer un feu', () => {
  const world = clearing(), human = world.humans[0], { wood } = ingredients(world)
  human.thirst = 97
  wood.wetness = 1
  world.tiles[4 * world.width + 5].freshwater = 'spring'
  const engine = illuminate(world)
  engine.advance(TICK_SECONDS)
  assert.ok((human.thirst ?? 0) < 70 && human.logs.some(l => l.includes('bu de l’eau douce')))
  assert.equal(world.fires?.length ?? 0, 0)
  // Even a stale placement fails if water has since covered the intended site.
  wood.location = { kind: 'carried', humanId: human.id }
  assert.equal(placeHearthPiece(world, human, { type: 'setHearthPiece', targetId: wood.id, cell: 4 * world.width + 5 }), false)
  assert.equal(wood.location.kind, 'carried')
  assert.equal(placeHearthPiece(world, human, { type: 'setHearthPiece', targetId: wood.id, cell: 4 * world.width + 3 }), false)
  assert.ok(isValidWorld(world))
})

test('une course ancienne pour le foyer cède devant le repas immédiat quand la faim est critique', () => {
  const world = clearing(), human = world.humans[0]
  const flint = depositMaterial(world, 'stone', { x: 4.5, y: 3.5 })!
  flint.parts[0].fireStone = true
  const engine = illuminate(world)
  human.hunger = 98
  human.illuminationMind = { camp: { cell: 4 * world.width + 5, fetchId: flint.id } }
  engine.advance(TICK_SECONDS)
  assert.equal(world.remains?.[0].meatTaken, true)
  assert.equal(flint.location.kind, 'ground')
  engine.advance(1)
  assert.ok(human.hunger < 75)
})


test('la mémoire d’une pierre hors de vue permet de la rapporter au foyer et de cuire le repas', () => {
  const world = clearing(), human = world.humans[0]
  const width = 32
  world.width = width
  world.tiles = Array.from({ length: world.height * width }, () => ({ biome: 'grass', island: 'main', elevation: 0.25 }))
  const { stones } = ingredients(world)
  const flint = stones[1]
  flint.location = { kind: 'ground', x: 21.5, y: 5.5 }
  // Survey first, then start the cooking episode from camp, beyond the range of sight.
  Object.assign(human, { x: 21.5, y: 4.5, hunger: 0 })
  const engine = illuminate(world)
  engine.advance(TICK_SECONDS)
  assert.ok(human.illuminationMind?.flints?.some(s => s.id === flint.id))
  Object.assign(human, { x: 4.5, y: 4.5, hunger: 20, thirst: 0, energy: 100, nextDecisionAt: 0 })
  const resumed = new SimulationEngine(structuredClone(world))
  const person = resumed.world.humans[0]
  for (let i = 0; i < 65 / TICK_SECONDS && !person.mealKnowledge?.cooked?.hungerRelief; i++) resumed.advance(TICK_SECONDS)
  assert.ok(person.mealKnowledge?.cooked?.hungerRelief)
  const carriedBack = resumed.world.objects?.find(o => o.id === flint.id)?.location
  assert.ok(carriedBack?.kind === 'ground' && carriedBack.x < 10)
})

test('un ingrédient qui redevient visible ne détourne pas un trajet alimentaire encore réalisable', () => {
  const world = clearing(), h = world.humans[0]
  ingredients(world)
  illuminate(world)
  const destination = { x: 10.5, y: 4.5, id: 'resource-1' }
  const trip: SurvivalChoice = {
    intent: { need: 'food', since: 0, destination }, urgent: false, reason: 'Retour au buisson',
    decision: { type: 'move', reason: 'recall', direction: { x: 1, y: 0 }, waypoint: destination },
  }
  const view = { ...perceive(world, h), illuminationMind: { survival: trip.intent } }
  assert.ok(chooseCampCooking(view, trip))
  const previous = { kind: 'move', state: 'walking', direction: { x: 1, y: 0 },
    at: 0, distance: 1, position: { x: h.x, y: h.y } } as const
  assert.equal(chooseCampCooking({ ...view, lastAction: previous }, trip), undefined)
  const memory = { ...trip.intent, destination: { x: 10.5, y: 4.5 } }
  const returning = { ...view, lastAction: previous, illuminationMind: { survival: memory } }
  assert.equal(chooseCampCooking(returning, trip), undefined, 'la baie remémorée redevient visible')
  const other = { ...trip, intent: { ...trip.intent, destination: { ...destination, id: 'resource-2' } } }
  assert.ok(chooseCampCooking({ ...view, lastAction: previous }, other), 'deux ressources identifiées restent distinctes')
  assert.ok(chooseCampCooking({ ...view, lastAction: { ...previous, state: 'blocked' } }, trip))
  assert.ok(chooseCampCooking({ ...view, lastAction: previous }, undefined))
})

test('quand le froid blesse, apporter le bois après les pierres prépare un répit réel', () => {
  const w = clearing(), h = w.humans[0], { stones, wood } = ingredients(w)
  w.remains = []
  w.weatherControl = 'wet'
  Object.assign(h, { thermalLoad: -72, wetness: 100, hunger: 31, thirst: 31 })
  stones[1].location = { kind: 'carried', humanId: h.id }
  wood.location = { kind: 'ground', x: 8.5, y: 7.5 }
  const game = illuminate(w)
  game.advance(1)
  assert.deepEqual(stones[1].location, stones[0].location)
  game.advance(10)
  assert.ok(w.fires?.some(f => f.hearth && f.fuel > 0))
  assert.ok(!w.objects!.includes(wood))
  assert.ok((h.thermalLoad ?? -100) > -55)
  assert.ok(h.health > 94)
  assert.ok(isValidWorld(JSON.parse(JSON.stringify(w))))
})

test('le besoin de chaleur ne crée aucune pierre, ne détourne ni d’une boisson urgente ni du danger', () => {
  for (const obstacle of ['stone', 'water', 'fire']) {
    const w = clearing(), h = w.humans[0], { stones } = ingredients(w)
    w.remains = []
    Object.assign(h, { thermalLoad: -66, wetness: 100 })
    stones[1].location = { kind: 'carried', humanId: h.id }
    if (obstacle === 'stone') delete stones[0].parts[0].fireStone
    if (obstacle === 'water') {
      h.thirst = 97
      w.hydrologyVersion = 2
      w.tiles[4 * w.width + 3].freshwater = 'spring'
    }
    if (obstacle === 'fire') w.fires = [{ cell: 4 * w.width + 4, fuel: 1, intensity: 1 }]
    const game = illuminate(w)
    game.advance(1)
    assert.notDeepEqual(stones[1].location, stones[0].location)
    if (obstacle === 'stone') {
      game.advance(10)
      assert.ok(!w.fires?.some(f => f.hearth))
    } else if (obstacle === 'water') assert.ok((h.thirst ?? 100) < 70)
    else assert.ok(Math.floor(h.x) !== 4 || Math.floor(h.y) !== 4)
  }
})
