import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { describeThought } from '../src/engine/brain/describeThought'
import { DECISION_SECONDS, TICK_SECONDS } from '../src/engine/constants'
import { travelTimeToProvision } from '../src/engine/illumination/knownProvisions'
import { chooseSurvival } from '../src/engine/illumination/survival'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

function clearing() {
  const human = createFounder('human-1', 'Ayla', { x: 6.5, y: 6.5 }, () => 0.6)
  Object.assign(human, { hunger: 0, thirst: 0, energy: 100, health: 100 })
  const width = 32, height = 13
  const world: World = { width, height, elapsedSeconds: 0, seed: 319, randomState: 73, maxGeneration: 1, nextHumanId: 2,
    humans: [human], animals: [], resources: [], objects: [], weatherControl: 'dry',
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Clairière', x: 6.5, y: 6.5 }] }
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { world, human, engine, sight: () => perceive(world, human) }
}

test('la baie du panier couvre le retour et sa consommation débite la même réserve', () => {
  const { human, engine, sight } = clearing()
  human.basket = { berry: 'berry_toxic' }
  assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
  human.basket.berry = 'berry_safe'
  assert.equal(travelTimeToProvision(sight(), 'food'), 0)
  assert.equal(chooseSurvival(sight()), undefined)
  human.hunger = 85
  const meal = chooseSurvival(sight())
  assert.deepEqual(meal?.decision, { type: 'eatStored' })
  assert.equal(meal.intent.destination, undefined)
  engine.advance(TICK_SECONDS)
  assert.ok(human.hunger < 55)
  assert.equal(human.basket.berry, undefined)
  assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
})

test('rassasié ou affamé, un Illuminé reconnaît les mêmes portions fraîches de viande crue ou cuite', () => {
  for (const cooked of [false, true]) {
    const { human, world, sight } = clearing()
    const piece = depositMaterial(world, 'meat', { x: human.x + 7, y: human.y })!
    if (cooked) piece.parts[0].cooked = 1
    const trip = travelTimeToProvision(sight(), 'food')
    assert.ok(trip !== undefined && trip > 0)
    human.hunger = 85
    const approaching = chooseSurvival(sight())
    assert.equal(approaching?.intent.destination?.id, piece.id)
    const hungryTrip = travelTimeToProvision(sight(), 'food')
    assert.ok(hungryTrip !== undefined && hungryTrip > trip, 'la carence ralentit le même trajet')
    assert.equal(approaching.arrivalSeconds, hungryTrip + DECISION_SECONDS)
    piece.location = { kind: 'carried', humanId: human.id }
    assert.equal(travelTimeToProvision(sight(), 'food'), 0)
    const carried = chooseSurvival(sight())
    assert.deepEqual(carried?.decision, { type: 'eatMeat', targetId: piece.id })
    assert.equal(carried.intent.destination, undefined)
    piece.location = { kind: 'carried', humanId: 'human-2' }
    assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
    piece.location = { kind: 'ground', x: human.x, y: human.y }
    piece.parts[0].decay = 0.9
    assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
  }
})

test('une dépouille fraîche exige un prélèvement possible et du temps avant le repas', () => {
  const { human, world, sight } = clearing()
  const body = { sourceId: 'animal-12', species: 'deer' as const, x: human.x + 5, y: human.y, decay: 0 }
  world.remains = [body]
  assert.ok((travelTimeToProvision(sight(), 'food') ?? 0) > DECISION_SECONDS)
  human.energy = 0
  assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
  human.energy = 100
  const stones = [depositMaterial(world, 'stone', human)!, depositMaterial(world, 'stone', human)!]
  for (const stone of stones) stone.location = { kind: 'carried', humanId: human.id }
  human.spatialMemory = [{ x: body.x, y: body.y, kind: 'food', strength: 1, timestamp: 0 }]
  assert.equal(travelTimeToProvision(sight(), 'food'), undefined, 'le souvenir ne libère aucune main')
  for (const stone of stones) stone.location = { kind: 'ground', x: human.x, y: human.y }
  body.x = human.x
  assert.equal(travelTimeToProvision(sight(), 'food'), DECISION_SECONDS)
  human.hunger = 85
  assert.deepEqual(chooseSurvival(sight())?.decision, { type: 'cutMeat', targetId: body.sourceId })
  body.decay = 0.9
  assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
})

test('la proie visible exige une route, des forces et du temps de capture, même pour préparer une excursion', () => {
  const { human, world, sight } = clearing()
  const rabbit = { id: 'animal-1', kind: 'prey' as const, species: 'rabbit' as const, x: human.x + 5, y: human.y }
  world.animals.push(rabbit)
  human.energy = 2
  assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
  human.energy = 90
  const distant = travelTimeToProvision(sight(), 'food')
  rabbit.x = human.x
  const atHand = travelTimeToProvision(sight(), 'food')
  assert.ok(distant !== undefined && atHand !== undefined && distant > atHand && atHand > 0)
  human.illuminationMind = { survival: { need: 'food', since: 0,
    hunt: { id: rabbit.id, distance: 0, progressAt: 0, retryAt: 10 } } }
  assert.equal(travelTimeToProvision(sight(), 'food'), undefined)
  delete human.illuminationMind
  rabbit.x = human.x + 5
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 9].freshwater = 'lake'
  world.hydrologyVersion = 1
  const blocked = sight()
  assert.ok(blocked.nearby.some(e => e.id === rabbit.id && e.directPathBlocked))
  assert.equal(travelTimeToProvision(blocked, 'food'), undefined)
})

test('la fiche distingue des baies vues pour la première fois du retour vers un souvenir hors de vue', () => {
  const { human, world, engine, sight } = clearing()
  human.hunger = 93
  world.resources.push({ id: 'fruit', kind: 'berry_safe', x: human.x + 7, y: human.y, regrowthRemaining: 0 })
  const view = sight()
  assert.equal(view.spatialMemory.length, 0)
  const seen = chooseSurvival(view)?.decision
  assert.ok(seen?.type === 'move' && seen.reason === 'approach' && seen.targetId === 'fruit')
  engine.advance(TICK_SECONDS)
  assert.match(human.thought!.text, /baies ambrées/)
  assert.match(human.illuminationMind!.thought!, /baies comestibles/)
  assert.ok(human.locationSightings?.some(place => place.id === 'fruit'))
  human.x = 28.5
  const fromMemory = sight()
  assert.ok(!fromMemory.nearby.some(entity => entity.id === 'fruit'))
  const recalled = chooseSurvival(fromMemory)?.decision
  assert.ok(recalled?.type === 'move' && recalled.reason === 'recall')
  assert.match(describeThought(fromMemory, recalled), /souviens/)
})
