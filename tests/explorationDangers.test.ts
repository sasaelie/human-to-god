import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { shelteredHut } from '../src/engine/hutStructure'
import type { World } from '../src/types/simulation'

function makeShore() {
  const person = createFounder('human-1', 'Ayo', { x: 3.5, y: 0.5 }, () => 1)
  Object.assign(person, { age: 30, health: 90, hunger: 0, thirst: 0, energy: 100, thermalLoad: -81, wetness: 45 })
  const world: World = {
    width: 10, height: 1, elapsedSeconds: 0, randomState: 99, seed: 43, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, humans: [person], animals: [], resources: [], objects: [],
    tiles: Array.from({ length: 10 }, (_, x) => ({ biome: x === 4 ? 'grass' : 'shallow_water', island: 'main', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Rive', x: 4.5, y: 0.5 }], weatherControl: 'dry', hydrologyVersion: 1,
  }
  const game = new SimulationEngine(world)
  assert.ok(game.usePower({ power: 'illuminate', humanId: person.id }).ok)
  return { world, game, person }
}

test('un Illuminé rapide s’arrête sur la terre sèche, récupère puis la quitte pour une source vitale', () => {
  const { world, game, person } = makeShore()
  // This body can walk over two cells per decision; the only dry patch is one cell away.
  const patch = { x: 4.5, y: 0.5 }
  assert.deepEqual(perceive(world, person).anticipatedRelief?.waypoint, patch)
  let wetOnArrival = 0
  for (let second = 0; second < 5; second++) {
    game.advance(1)
    assert.equal(person.x, patch.x)
    assert.equal(person.y, patch.y)
    if (second === 0) wetOnArrival = person.wetness ?? 0
  }
  assert.ok((person.thermalLoad ?? -81) > -76 && (person.wetness ?? 100) < wetOnArrival)
  assert.ok(perceive(world, person).recoveringInPlace)

  // Staying dry pays off, but cannot take precedence over a reachable drink during dehydration.
  person.thirst = 98
  world.tiles[8] = { biome: 'grass', island: 'main', elevation: 0.3, freshwater: 'spring' }
  world.hydrologyVersion = 2
  for (let second = 0; second < 4 && person.thirst > 75; second++) game.advance(1)
  assert.ok(person.x > patch.x && person.thirst < 75)
  assert.ok(world.humans.includes(person))
})

test('une route engagée vers des baies visibles continue malgré un pas plus chaud derrière soi', () => {
  const { world, person } = makeShore()
  person.x = 5.5
  person.hunger = 61
  world.tiles[8].biome = 'grass'
  const berry = { id: 'resource-1', kind: 'berry_safe' as const, x: 8.5, y: 0.5, regrowthRemaining: 0 }
  world.resources.push(berry)
  person.illuminationMind = { survival: { need: 'food', since: world.elapsedSeconds,
    destination: { id: berry.id, x: berry.x, y: berry.y }, lastLevel: 60 } }
  const game = new SimulationEngine(world)
  assert.equal(perceive(world, person).anticipatedRelief?.waypoint?.x, 4.5)
  for (let second = 0; second < 6 && person.hunger >= 50; second++) {
    game.advance(1)
    assert.ok(person.x >= 5.5)
  }
  assert.ok(person.hunger < 50 && berry.regrowthRemaining > 0)
})

test('un Illuminé trempé et épuisé rejoint une cabane proche et y dort quand elle améliore vraiment le repos', () => {
  const { world, game, person } = makeShore()
  Object.assign(person, { energy: 0.1, hunger: 72, wetness: 100 })
  world.weatherControl = 'wet'
  world.tiles[3].freshwater = 'river'
  world.huts = [{ id: 'hut-4', x: 4.5, y: 0.5, builderId: person.id, coverKg: 1, frameKg: 4, residents: [] }]
  assert.ok(perceive(world, person).restSites?.some(site => site.x === 4.5 && site.healthSaved > 0))
  for (let second = 0; second < 4; second++) game.advance(1)
  assert.ok(shelteredHut(world, person, person.id))
  assert.equal(person.activity, 'sleeping')
  assert.ok(person.energy > 0.1 && (person.wetness ?? 100) < 100)
})

test('un Illuminé encore énergique quitte le froid pour un abri visible au-delà du premier pas', () => {
  const { world, game, person } = makeShore()
  world.tiles.forEach(tile => { tile.biome = 'grass' })
  world.weatherControl = 'wet'
  person.wetness = 100
  const hut = { id: 'hut-7', x: 7.5, y: 0.5, builderId: person.id, coverKg: 1, frameKg: 4, residents: [] }
  world.huts = [hut]
  const view = perceive(world, person)
  assert.equal(view.anticipatedRelief, undefined)
  assert.ok(view.restSites?.some(site => site.x === hut.x && site.healthSaved > 0))
  game.advance(3)
  assert.ok(shelteredHut(world, person, person.id))
  assert.ok(person.energy > 80)
  assert.ok((person.wetness ?? 100) < 100)
})
