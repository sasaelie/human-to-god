import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import type { AgentDecision } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { observeResourceSites, projectResourceSightings, revisitResource } from '../src/engine/brain/resourceSightings'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { isValidWorld } from '../src/storage/validateWorld'

function clearing() {
  const width = 48, height = 11
  const person = createFounder('human-1', 'Ari', { x: 25.5, y: 5.5 }, () => 0.6)
  Object.assign(person, { energy: 100, hunger: 0, thirst: 0 })
  const world: World = { width, height, elapsedSeconds: 30, seed: 31, randomState: 73, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Plaine', x: 25, y: 5 }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: width - 0.5, y: height - 0.5 }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [person], resources: [], objects: [], animals: [] }
  world.tiles[0].island = 'northwest'
  world.tiles[width * height - 1].island = 'southeast'
  const spring = { x: 30.5, y: 5.5 }
  world.tiles[5 * width + 30].freshwater = 'spring'
  return { world, person, spring }
}

class Stay extends LocalLearningBrain {
  override decide(): AgentDecision { return { type: 'idle' } }
}

test('une source seulement aperçue peut guider un retour hors de vue, puis une vraie boisson', () => {
  const { world, person, spring } = clearing()
  const observer = new SimulationEngine(world, new Stay())
  observer.advance(0.05)
  const sight = projectResourceSightings(person.locationSightings)?.find(site => site.kind === 'fresh_water')
  assert.ok(sight && sight.x === spring.x && sight.y === spring.y)
  assert.equal(person.waterKnowledge?.fresh_water.confidence ?? 0, 0)
  assert.equal(person.spatialMemory.some(memory => memory.kind === 'water'), false)
  // Carry this same observation outside sight before the need develops.
  person.x = 16.5
  person.thirst = 74
  const view = perceive(world, person)
  assert.ok(!view.nearby.some(subject => subject.kind === 'fresh_water'))
  const lead = revisitResource(view)
  assert.ok(lead?.type === 'move' && lead.reason === 'recall' && lead.recalledResource === 'fresh_water')
  assert.equal(revisitResource({ ...view, resourceSightings: [] }), undefined)
  const engine = new SimulationEngine(world)
  for (let i = 0; i < 80 && !person.waterKnowledge?.fresh_water.confidence; i++) engine.advance(0.25)
  assert.ok((person.waterKnowledge?.fresh_water.confidence ?? 0) > 0)
  assert.ok(person.thirst < 60 && Math.hypot(person.x - spring.x, person.y - spring.y) <= 2.01)
})

test('un fruit disparu est révisé seulement quand son lieu est revu, et un fruit mûr redevient un indice', () => {
  const { world, person } = clearing()
  const observer = new SimulationEngine(world, new Stay())
  const berry = { id: 'test-berry', kind: 'berry_toxic' as const, x: person.x + 1, y: person.y,
    regrowthRemaining: 0 }
  world.resources.push(berry)
  observer.advance(0.05)
  const originallySeen = projectResourceSightings(person.locationSightings)?.find(site => site.kind === berry.kind)
  assert.ok(originallySeen)
  assert.equal(person.knowledge.berry_toxic.confidence, 0)
  berry.regrowthRemaining = 90
  person.x -= 16
  observer.advance(1)
  assert.equal(projectResourceSightings(person.locationSightings)?.find(site => site.kind === berry.kind)?.checkedEmptyAt, undefined)
  person.x = berry.x - 1
  observer.advance(1)
  const empty = projectResourceSightings(person.locationSightings)?.find(site => site.kind === berry.kind)
  assert.ok(empty && empty.checkedEmptyAt !== undefined && empty.checkedEmptyAt > empty.seenAt)
  berry.regrowthRemaining = 0
  observer.advance(1)
  assert.equal(projectResourceSightings(person.locationSightings)?.find(site => site.kind === berry.kind)?.checkedEmptyAt, undefined)
  assert.equal(person.knowledge.berry_toxic.confidence, 0)
})

test('l’Illumination conserve les passages et points d’eau personnellement observés avant le don', () => {
  const { world, person, spring } = clearing()
  const engine = new SimulationEngine(world, new Stay())
  engine.advance(0.05)
  const terrain = structuredClone(person.exploration?.terrain)
  const visited = person.exploration?.visits.map(({ x, y }) => ({ x, y }))
  const sightings = structuredClone(person.locationSightings)
  assert.ok(terrain?.length && observeResourceSites(perceive(world, person))?.length)
  assert.ok(visited?.length && person.exploration)
  const destination = { x: person.x + 1, y: person.y }
  person.exploration.destination = { ...destination, progressAt: world.elapsedSeconds, remaining: 1 }
  assert.equal(engine.usePower({ power: 'illuminate', humanId: person.id }).ok, true)
  assert.deepEqual(person.illuminationMind?.survey, destination)
  assert.deepEqual(person.illuminationMind?.terrain, terrain)
  assert.deepEqual(person.illuminationMind?.visited, visited)
  assert.deepEqual(person.locationSightings, sightings)
  assert.ok(perceive(world, person).illuminationMind?.landmarks?.some(site => site.kind === 'water' && site.x === spring.x && site.y === spring.y))
  assert.equal(person.spatialMemory.some(site => site.kind === 'water'), false)
  assert.ok(isValidWorld(structuredClone(world)))
})

test('perdre de vue une berge bloquée ne transforme pas le passage en raccourci', () => {
  const { world, person, spring } = clearing()
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 28].biome = 'deep_water'
  const watcher = new SimulationEngine(world, new Stay())
  watcher.advance(0.05)
  const sight = projectResourceSightings(person.locationSightings)?.find(site => site.kind === 'fresh_water')
  assert.ok(sight?.directPathBlocked)
  person.x = 16.5
  person.thirst = 74
  const view = perceive(world, person)
  assert.ok(!view.nearby.some(site => site.kind === 'fresh_water'))
  // Isolate this water lead from any visible seawater.
  assert.equal(revisitResource({ ...view, resourceSightings: [sight] }), undefined)
  // Reaching the other bank and seeing the spring again revises the route evidence.
  person.x = spring.x - 1
  const updated = perceive(world, person).resourceSightings?.find(site => site.kind === 'fresh_water')
  assert.ok(updated && !updated.directPathBlocked && updated.checkedEmptyAt === undefined)
})

test('avoir froid sans abri accessible ne suspend pas la recherche d’eau vitale pour une baie lointaine', () => {
  const { world, person } = clearing()
  person.x = 8.5
  const view = perceive(world, person)
  const cold = { ...view, hunger: 70, thirst: 100, energy: 55, thermalLoad: -62, restKnowledge: { value: 1, confidence: 1 },
    resourceSightings: [{ kind: 'berry_safe' as const, seenAt: view.time, x: 27.5, y: 5.5 }],
    spatialMemory: [{ kind: 'food' as const, x: 27.5, y: 5.5, strength: 1, timestamp: view.time }] }
  assert.equal(revisitResource(cold), undefined)
  const decision = new LocalLearningBrain().decide(cold, () => 0.99)
  assert.ok(decision.type === 'move' && decision.reason === 'explore')
})
