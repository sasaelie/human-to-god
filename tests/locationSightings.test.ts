import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentDecision } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { availableLocationSighting, MAX_LOCATION_SIGHTINGS, observeLocationSites, type LocationObservation } from '../src/engine/brain/resourceSightings'
import { RESOURCES } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import type { Animal, World } from '../src/types/simulation'

function clearing(): World {
  const width = 48, height = 11
  const person = createFounder('human-1', 'Ari', { x: 25.5, y: 5.5 }, () => 0.6)
  return { width, height, elapsedSeconds: 30, seed: 31, randomState: 73, nextHumanId: 2, maxGeneration: 1,
    hydrologyVersion: 1, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Plaine', x: 25, y: 5 }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [person], resources: [], objects: [], animals: [] }
}

test('une identité est déplacée seulement quand le nouvel emplacement est aperçu ou son absence vérifiée', () => {
  const world = clearing(), [person] = world.humans
  const deer: Animal = { id: 'animal-1', kind: 'prey', species: 'deer', health: 100, x: 29.5, y: 5.5 }
  world.animals.push(deer)
  person.locationSightings = [...perceive(world, person).locationSightings ?? []]
  const original = person.locationSightings.find(site => site.id === deer.id)
  assert.ok(original)
  world.elapsedSeconds++
  deer.x = 45.5
  let state = perceive(world, person).locationSightings
  assert.deepEqual(state?.find(site => site.id === deer.id), original)
  person.x = 29.5
  state = perceive(world, person).locationSightings
  const empty = state?.find(site => site.id === deer.id)
  assert.equal(empty?.checkedEmptyAt, world.elapsedSeconds)
  assert.ok(empty && !availableLocationSighting(empty, world.elapsedSeconds + 1))
  assert.equal(empty.x, original.x)
  person.locationSightings = [...state ?? []]
  world.elapsedSeconds++
  person.x = 39.5
  state = perceive(world, person).locationSightings
  const newSite = state?.filter(site => site.id === deer.id)
  assert.equal(newSite?.length, 1)
  assert.equal(newSite[0].x, 45.5)
  assert.equal(newSite[0].seenAt, world.elapsedSeconds)
  assert.equal(newSite[0].checkedEmptyAt, undefined)
  person.locationSightings = [...state ?? []]
  person.x = 2.5
  world.elapsedSeconds += SECONDS_PER_DAY
  assert.ok(!perceive(world, person).locationSightings?.some(site => site.id === deer.id))
})

test('un assemblage conserve les identités de ses pièces et l’atlas retire aussitôt sa disponibilité au sol lors de la prise', () => {
  const world = clearing(), [person] = world.humans
  const pole = depositMaterial(world, 'branch', person, 0.25)
  const fiber = depositMaterial(world, 'fiber', person, 0.1)
  assert.ok(pole && fiber)
  pole.parts.push(fiber.parts[0])
  world.objects!.splice(world.objects!.indexOf(fiber), 1)
  const assembled = pole
  class TakeAndDrop extends LocalLearningBrain {
    override decide(): AgentDecision {
      return { type: 'manipulate', action: { gesture: assembled.location.kind === 'ground' ? 'take' : 'drop', targetId: assembled.id } }
    }
  }
  const engine = new SimulationEngine(world, new TakeAndDrop())
  const seen = perceive(world, person).visibleResources?.filter(site => site.family === 'material' && site.objectId === pole.id)
  assert.equal(seen?.length, 2)
  assert.ok(seen.every(site => site.form === 'composite' && site.inReach))
  engine.advance(0.05)
  assert.equal(pole.location.kind, 'carried')
  const ids = new Set(pole.parts.map(part => part.id))
  const held = person.locationSightings?.filter(site => site.id && ids.has(site.id))
  assert.equal(held?.length, 2)
  assert.ok(held.every(site => site.stock === 'carried' && site.handledAt === 30 && site.checkedEmptyAt === undefined &&
    !availableLocationSighting(site, 30) && !('objectId' in site) && !('gestures' in site) && !('contact' in site)))
  engine.advance(1)
  assert.equal(pole.location.kind, 'ground')
  const dropped = person.locationSightings?.filter(site => site.id && ids.has(site.id))
  assert.ok(dropped?.length === 2 && dropped.every(site => site.stock === 'present' && site.handledAt === 31 &&
    availableLocationSighting(site, 31)))
})

test('une source épuisée existe encore et devient une piste de contrôle après une pause, une pièce absente reste écartée', () => {
  const world = clearing(), [person] = world.humans
  const view = perceive(world, person)
  const resources: LocationObservation[] = [
    { family: 'food', kind: 'berry_safe', x: person.x + 1, y: person.y, id: 'fruit', stock: 'present' },
    { family: 'material', kind: 'stone', x: person.x - 1, y: person.y, id: 'stone', stock: 'present' },
  ]
  const known = observeLocationSites({ ...view, visibleResources: resources })
  const observed = observeLocationSites({ ...view, time: view.time + 1, visibleResources: [{ ...resources[0], stock: 'depleted' }] }, known)
  const fruit = observed?.find(site => site.id === 'fruit')
  const stone = observed?.find(site => site.id === 'stone')
  assert.ok(fruit && stone)
  assert.equal(fruit.stock, 'depleted')
  assert.equal(fruit.seenAt, view.time + 1)
  assert.equal(fruit.lastPresentAt, view.time)
  assert.equal(fruit.checkedEmptyAt, undefined)
  assert.equal(stone.checkedEmptyAt, view.time + 1)
  assert.equal(availableLocationSighting(fruit, fruit.seenAt + RESOURCES.regrowthSeconds - 1), false)
  assert.equal(availableLocationSighting(fruit, fruit.seenAt + RESOURCES.regrowthSeconds), true)
  assert.equal(availableLocationSighting(stone, fruit.seenAt + RESOURCES.regrowthSeconds), false)
})

test('la borne garde d’autres familles et d’autres types même lorsqu’un seul stock domine toutes les observations', () => {
  const world = clearing(), [person] = world.humans
  const view = perceive(world, person)
  const visibleResources: LocationObservation[] = Array.from({ length: 60 }, (_, i) =>
    ({ family: 'material', kind: 'fiber', id: 'fibres-' + i, x: 10.5 + (i % 20), y: 1.5 + Math.floor(i / 20) }))
  visibleResources.push({ family: 'material', kind: 'stone', id: 'stone', x: 26.5, y: 5.5 },
    { family: 'material', kind: 'branch', id: 'branch', x: 27.5, y: 5.5 },
    { family: 'material', kind: 'stone', tool: 'stoneAxe', form: 'tool', id: 'axe', x: 28.5, y: 5.5 },
    { family: 'water', kind: 'fresh_water', x: 25.5, y: 4.5 },
    { family: 'animal', kind: 'wolf', id: 'wolf', x: 24.5, y: 5.5 },
    { family: 'animal', kind: 'rabbit', id: 'rabbit', x: 24.5, y: 5.5 })
  const atlas = observeLocationSites({ ...view, visibleResources })
  assert.equal(atlas?.length, MAX_LOCATION_SIGHTINGS)
  const ids = new Set(atlas.map(site => site.id))
  for (const id of ['stone', 'branch', 'axe', 'wolf', 'rabbit']) assert.ok(ids.has(id))
  assert.ok(atlas.some(site => site.family === 'water'))
})

test('la foule reste visible pour les interactions, tandis que sa mémoire garde un nombre borné d’identités révisables', () => {
  const world = clearing(), [person] = world.humans
  for (let i = 0; i < 40; i++) {
    world.humans.push(createFounder('human-' + (i + 2), 'Voisin', { x: 25.5 + i / 10, y: 6.5 }, () => 0.6))
  }
  const remembered = world.humans.at(-1)!
  person.locationSightings = [{ family: 'human', kind: 'human', id: remembered.id, x: 30, y: 6.5, seenAt: 20 }]
  const view = perceive(world, person)
  assert.equal(view.nearby.filter(site => site.kind === 'human').length, 40)
  assert.ok(view.visibleResources?.some(site => site.family === 'human' && site.id === remembered.id && site.x === remembered.x))
  assert.ok((view.locationSightings?.filter(site => site.family === 'human').length ?? Infinity) <= 4)
})
