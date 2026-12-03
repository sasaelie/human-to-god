import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { createFounder } from '../src/engine/mapGenerator'
import { beginCourtship, canHaveChildHere, humanSex } from '../src/engine/humanCourtship'
import { chooseSocialLife } from '../src/engine/illumination/socialLife'
import { perceive } from '../src/engine/systems/interactionSystem'
import { revealFrench, speakToPeer } from '../src/engine/language'
import { isValidWorld } from '../src/storage/validateWorld'
import { CANOE_WOOD, CANOE_FIBER } from '../src/engine/illumination/canoes'

function clearing(): World {
  const x = 4.5, y = 5.5, width = 32, height = 16
  const man = createFounder('human-1', 'Ayo', { x, y }, () => 0.6)
  const woman = createFounder('human-2', 'Uma', { x: x + 1, y }, () => 0.6)
  man.dna.sociability = woman.dna.sociability = 1
  const world: World = { width, height, seed: 2, elapsedSeconds: 0, randomState: 44,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 })),
    islands: [{ id: 'main', name: 'Île', x, y }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 }, { id: 'southeast', name: 'Sud', x: width - 0.5, y: height - 0.5 }],
    humans: [man, woman], animals: [], resources: [], objects: [], nextHumanId: 3, maxGeneration: 1 }
  world.tiles[0].island = 'northwest'
  world.tiles[width * height - 1].island = 'southeast'
  return world
}

test('deux adultes décident chacun et deviennent réellement parents, sans transmettre le don au bébé', () => {
  const world = clearing(), [first, second] = world.humans
  const simulation = new SimulationEngine(world)
  assert.ok(simulation.usePower({ power: 'illuminate', humanId: first.id }).ok)
  simulation.advance(4)
  const baby = world.humans.find(h => h.parentIds?.includes(first.id))
  assert.ok(baby)
  assert.deepEqual(baby.parentIds, [first.id, second.id])
  assert.ok(baby.sex === 'male' || baby.sex === 'female')
  assert.equal(baby.illuminatedAtAge, undefined)
  assert.equal(first.reproductionCooldown > 0 && second.reproductionCooldown > 0, true)
  assert.ok(isValidWorld(structuredClone(world)))
})

test('la recherche d’un partenaire ignore les personnes invisibles et cesse en cas de privation', () => {
  const world = clearing(), [first, second] = world.humans
  const engine = new SimulationEngine(world)
  engine.usePower({ power: 'illuminate', humanId: first.id })
  second.x = 29
  const thought = chooseSocialLife(perceive(world, first))
  assert.equal(thought?.purpose, 'exploration')
  assert.equal(thought?.decision.type, 'move')
  assert.match(thought?.thought ?? '',/rencontrer une partenaire/)
  second.sex = 'male'
  assert.deepEqual(chooseSocialLife(perceive(world, first)), thought)
  first.thirst = 90
  assert.equal(chooseSocialLife(perceive(world, first)), undefined)
})

test('la compatibilité dépend du sexe, de la parenté des deux dernières générations et du choix réciproque', () => {
  const world = clearing(), [first, second] = world.humans
  first.illuminatedAtAge = first.age
  delete first.sex
  delete second.sex
  assert.equal(humanSex(first), 'male')
  assert.equal(humanSex(second), 'female')
  second.sex = 'male'
  assert.equal(perceive(world, first).courtship, undefined)
  second.sex = 'female'
  second.parentIds = ['human-7', 'human-8']
  world.familyArchive = [{ id: 'human-7', label: 'Ancêtre', species: 'human', generation: 2, parentIds: [first.id, 'human-3'] }]
  assert.equal(perceive(world, first).courtship, undefined)
  second.parentIds = null
  assert.equal(perceive(world, first).courtship?.targetId, second.id)
  for (let step = 0; step <= 3; step++) {
    world.elapsedSeconds = step
    beginCourtship(world, first, second.id)
    assert.equal(canHaveChildHere(world, first, second, step), false)
  }
  assert.equal(first.courtship, undefined)
  assert.equal(perceive(world, first).courtship, undefined)
  beginCourtship(world, second, first.id)
  assert.equal(perceive(world, first).courtship?.invited, true)
})

test('deux adultes sur une berge et dans une pirogue attendent le débarquement pour se rejoindre', () => {
  const world = clearing(), [first, pilot] = world.humans
  const cell = Math.floor(pilot.y) * world.width + Math.floor(pilot.x)
  world.tiles[cell].freshwater = 'river'
  world.canoes = [{ id: 'pirogue', builderId: pilot.id, pilotId: pilot.id, home: { x: first.x, y: first.y },
    x: pilot.x, y: pilot.y, wood: CANOE_WOOD, fiber: CANOE_FIBER, formed: 1, heading: 0 }]
  assert.equal(perceive(world, first).courtship, undefined)
  assert.equal(perceive(world, pilot).courtship, undefined)
  delete world.canoes[0].pilotId
  pilot.x = first.x
  assert.equal(perceive(world, first).courtship?.targetId, pilot.id)
})

test('la conversation transmet seulement un mot compris et un lieu effectivement mémorisé par le témoin', () => {
  const world = clearing(), [speaker, listener] = world.humans
  const engine = new SimulationEngine(world)
  engine.usePower({ power: 'illuminate', humanId: speaker.id })
  speaker.thirst = 34
  const view = perceive(world, speaker)
  const chosen = chooseSocialLife(view)
  assert.deepEqual(chosen?.decision, { type: 'speak', targetId: listener.id, concept: 'water' })
  assert.ok(speakToPeer(world, speaker, listener.id, 'water'))
  assert.ok(listener.logs.some(line => line.includes('sans en reconnaître le sens')))
  assert.equal(listener.language?.words.length, 0)
  assert.equal(speaker.spatialMemory.length, 0)
  assert.equal(speaker.thirst, 34)
  assert.equal(speakToPeer(world, speaker, listener.id, 'water'), false)
  world.elapsedSeconds = 12
  revealFrench(world, listener)
  listener.spatialMemory.push({ kind: 'water', x: 17.5, y: 4.5, strength: 0.9, timestamp: 2 })
  assert.ok(speakToPeer(world, speaker, listener.id, 'water'))
  assert.ok(speaker.logs.at(-1)?.includes('a répondu « eau » et indiqué un point d’eau de mémoire'))
  assert.ok(listener.logs.at(-1)?.includes('A répondu « eau »'))
  assert.deepEqual(speaker.spatialMemory.map(({ x, y, timestamp }) => ({ x, y, timestamp })), [{ x: 17.5, y: 4.5, timestamp: 2 }])
  assert.ok(speaker.spatialMemory[0].strength < 0.9)
  assert.equal(speaker.thirst, 34)
  world.elapsedSeconds = 25
  listener.x += 8
  assert.equal(speakToPeer(world, speaker, listener.id, 'water'), false)
})

test('le cerveau engage lui-même le dialogue et une voisine peut comprendre « eau » près de la source', () => {
  const world = clearing(), [speaker, listener] = world.humans
  world.tiles[Math.floor(speaker.y) * world.width + Math.floor(speaker.x)].freshwater = 'spring'
  speaker.thirst = 30
  const simulation = new SimulationEngine(world)
  simulation.usePower({ power: 'illuminate', humanId: speaker.id })
  simulation.advance(0.05)
  const heard = listener.language?.words.find(entry => entry.word === 'eau')
  assert.equal(heard?.source, 'heard')
  assert.equal(heard?.concept, 'water')
  assert.ok(heard.confidence < 1)
  assert.ok(speaker.logs.some(line => line.includes('a répondu « eau »')))
})
