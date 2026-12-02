import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { WeatherConditions } from '../src/engine/climate'
import { MAX_TRACKS, nearbyTracks, recordAnimalStep, validTracks, weatherTracks } from '../src/engine/tracks'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import type { Animal, World } from '../src/types/simulation'

const calm: WeatherConditions = { season: 'winter', weather: 'clear', temperature: -2, windKph: 0 }

function plain(): World {
  const width = MAX_TRACKS + 6
  return { seed: 1, randomState: 1, elapsedSeconds: 12, width, height: 3, maxGeneration: 1, nextHumanId: 1,
    tiles: Array.from({ length: width * 3 }, () => ({ island: 'main', biome: 'grass', elevation: 0.1 })),
    islands: [{ id: 'main', name: 'Prairie', x: 2, y: 1 }], humans: [], resources: [],
    animals: [{ id: 'animal-1', kind: 'prey', species: 'deer', x: 2.98, y: 1.5,
      motion: { heading: 0, wanderRemaining: 1, biteCooldown: 0 } }],
    groundClimate: { snowCm: Array(6).fill(3), soilMoisture: Array(6).fill(0.1) } }
}

test('les pas réels en terrain meuble laissent une direction lisible après le départ de leur auteur', () => {
  const world = plain(), deer = world.animals[0]
  updateWildlife(world, 0.4, () => 0.5, undefined, calm)
  const mark = world.tracks?.at(-1)
  assert.ok(mark)
  assert.deepEqual([mark.x, mark.y, mark.surface, mark.heading], [deer.x, deer.y, 'snow', 0])
  world.animals.length = 0
  const trail = nearbyTracks(world, { x: 2.5, y: 1.5 })
  assert.deepEqual(trail, [mark])
  trail[0].strength = 0
  assert.ok(mark.strength > 0)
  assert.deepEqual(nearbyTracks(world, { x: 10, y: 1.5 }), [])
  assert.equal(nearbyTracks(world, { x: 2, y: 1.5 })[0].species, 'deer')
})

test('la sécheresse ne marque pas, la boue garde le dernier pas, la pluie le dégrade', () => {
  const world = plain(), deer = world.animals[0], to = { x: 3.2, y: 1.5 }
  world.groundClimate!.snowCm.fill(0)
  recordAnimalStep(world, deer, to)
  assert.equal(world.tracks, undefined)
  world.groundClimate!.soilMoisture.fill(0.85)
  recordAnimalStep(world, deer, to)
  const first = nearbyTracks(world, to)[0]
  assert.equal(first.surface, 'mud')
  const fox: Animal = { kind: 'predator', species: 'fox', id: 'animal-2', x: 4.1, y: 1.5 }
  world.elapsedSeconds++
  recordAnimalStep(world, fox, to)
  const replaced = nearbyTracks(world, to)
  assert.equal(replaced.length, 1)
  assert.equal(replaced[0].heading, Math.PI)
  assert.equal(replaced[0].species, 'fox')
  const wet = structuredClone(world)
  weatherTracks(world, calm, 4)
  weatherTracks(wet, { ...calm, weather: 'rain' }, 4)
  assert.ok(nearbyTracks(world, to)[0].strength > nearbyTracks(wet, to)[0].strength)
  weatherTracks(wet, { ...calm, weather: 'rain' }, 20)
  assert.deepEqual(nearbyTracks(wet, to), [])
  assert.equal(world.animals.length, 1)
})

test('la fonte efface les pas dans la neige et la reprise conserve le rythme de leur usure', () => {
  const world = plain(), deer = world.animals[0], to = { x: 3.2, y: 1.5 }
  world.elapsedSeconds += 0.22
  recordAnimalStep(world, deer, to)
  const resumed = structuredClone(world)
  const strength = nearbyTracks(world, to)[0].strength
  weatherTracks(world, calm, 0)
  assert.equal(nearbyTracks(world, to)[0].strength, strength)
  for (const copy of [world, resumed]) {
    const snow = { ...calm, weather: 'snow' as const }
    for (let i = 0; i < 10; i++) {
      weatherTracks(copy, snow, 0.05)
      copy.elapsedSeconds += 0.05
    }
  }
  assert.deepEqual(world.tracks, resumed.tracks)
  assert.ok(nearbyTracks(world, to)[0].strength < strength)
  resumed.groundClimate!.snowCm.fill(0)
  weatherTracks(resumed, calm, 0.5)
  assert.equal(resumed.tracks, undefined)
})

test('le nombre d’empreintes est borné, sans doublons de case ni dates futures dans les sauvegardes', () => {
  const world = plain(), deer = world.animals[0]
  for (let x = 1; x <= MAX_TRACKS + 1; x++) {
    deer.x = x - 0.2
    recordAnimalStep(world, deer, { x: x + 0.2, y: 1.5 })
  }
  const marks = world.tracks
  assert.ok(marks)
  assert.equal(marks.length, MAX_TRACKS)
  assert.ok(marks[0].x > 2)
  assert.ok(validTracks(marks, world.width, world.height, world.elapsedSeconds))
  const latest = marks[marks.length - 1]
  assert.equal(validTracks([latest, latest], world.width, world.height, world.elapsedSeconds), false)
  assert.equal(validTracks([{ ...latest, at: world.elapsedSeconds + 1 }], world.width, world.height, world.elapsedSeconds), false)
  assert.ok(validTracks(undefined, world.width, world.height, world.elapsedSeconds))
})
