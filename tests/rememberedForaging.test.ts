import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { recordLocationSightings } from '../src/engine/brain/resourceSightings'
import { provisionOptions } from '../src/engine/illumination/knownProvisions'
import { createFounder } from '../src/engine/mapGenerator'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

function pasture(illuminated: boolean) {
  const human = createFounder('human-1', 'Ayo', { x: 12.5, y: 1.5 }, () => 0.8)
  Object.assign(human, { hunger: 0, thirst: 0, health: 100, energy: 100 })
  if (illuminated) human.illuminatedAtAge = human.age
  const world: World = { width: 40, height: 3, seed: 1, randomState: 73, elapsedSeconds: 0, hydrologyVersion: 1,
    nextHumanId: 2, maxGeneration: 1, islands: [], humans: [human], resources: [], objects: [],
    tiles: Array.from({ length: 120 }, () => ({ biome: 'grass', elevation: 0.2, island: 'main' })),
    animals: [{ id: 'deer-1', kind: 'prey', species: 'deer', x: 4.5, y: 1.5, hunger: 0, age: 4,
      motion: { heading: 0, wanderRemaining: 3, biteCooldown: 0 } }] }
  recordLocationSightings(human, perceive(world, human))
  assert.ok(human.locationSightings?.some(place => place.id === 'deer-1'))
  human.x = 18.5
  human.hunger = 85
  world.elapsedSeconds = 3
  return { world, human }
}

test('le passage du cerf devient une piste pour l’humain qui a appris à se nourrir par la chasse', () => {
  const { world, human } = pasture(false)
  const brain = new LocalLearningBrain()
  const decide = () => brain.decide(perceive(world, human), () => 0.95)
  const naive = decide()
  assert.ok(naive.type !== 'move' || naive.recalledResource !== 'prey')
  human.knowledge.prey = { value: 0.7, confidence: 0.8, hungerRelief: 0.7 }
  const trip = decide()
  assert.ok(trip.type === 'move' && trip.reason === 'recall' && trip.recalledResource === 'prey' && trip.direction.x < 0)
  assert.equal(trip.targetId, undefined)
  world.animals[0].x = 39.5
  assert.deepEqual(decide(), trip, 'le mouvement réel du cerf hors de vue ne guide pas le marcheur')
  human.x = 4.5
  recordLocationSightings(human, perceive(world, human))
  assert.equal(human.locationSightings?.find(site => site.id === 'deer-1')?.checkedEmptyAt, 3)
  const empty = decide()
  assert.ok(empty.type !== 'move' || empty.recalledResource !== 'prey')
})

test('l’Illuminé peut vérifier un passage récent de gibier sans le compter comme un repas assuré pour un départ', () => {
  const { world, human } = pasture(true)
  const options = () => provisionOptions(perceive(world, human)).food
  assert.equal(options().best?.evidence, 'remembered')
  assert.equal(options().best?.target.x, 4.5)
  assert.equal(options().returnSupply, undefined)
  world.elapsedSeconds = 35
  assert.equal(options().best, undefined, 'la piste mobile a vieilli')
})

test('perdre de vue le gibier ne fait pas disparaître le coût du trajet ou l’échec récent de la chasse', () => {
  const { world, human } = pasture(true)
  const sight = perceive(world, human)
  const options = (energy: number) => provisionOptions({ ...sight, energy }).food
  assert.ok(options(100).best)
  assert.equal(options(3).best, undefined)
  assert.equal(options(3).huntReserve, undefined, 'aucune attente imposée pour une proie incertaine')
  const hunt = { id: 'deer-1', distance: 12, progressAt: 0, retryAt: 14 }
  const last = { need: 'food' as const, since: 0, hunt }
  assert.equal(provisionOptions({ ...sight }, last).food.best, undefined)
  const later = provisionOptions({ ...sight, time: 15 }, last)
  assert.equal(later.food.best?.evidence, 'remembered')
  assert.equal(later.food.best?.target.id, undefined, 'une piste seule ne permet pas la capture à distance')
})
