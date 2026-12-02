import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { climateAt, climateOf, seasonAt, SEASON_SECONDS } from '../src/engine/climate'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import { windDirectionAt } from '../src/engine/wind'
import { nearbyDrinkSites } from '../src/engine/hydrology'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'
import { traversableFraction } from '../src/engine/terrainMovement'
import type { Tile, WaterKind } from '../src/types/simulation'

test('les mêmes reliefs portent les mêmes eaux intérieures, le lac bloque les traversées', () => {
  for (const [seed, layout] of [[42091, 'portrait'], [33, 'landscape'], [4, 'portrait']] as const) {
    const world = generateWorld(seed, layout)
    const water = world.tiles.map(tile => tile.freshwater)
    assert.deepEqual(water, generateWorld(seed, layout).tiles.map(tile => tile.freshwater))
    for (const feature of ['lake', 'river', 'spring'] as const) assert.ok(water.includes(feature), feature)
    const lake = water.indexOf('lake')
    const point = { x: lake % world.width + 0.5, y: Math.floor(lake / world.width) + 0.5 }
    assert.equal(traversableFraction(world, point, point), 0)
    for (const entity of [...world.humans, ...world.animals, ...world.resources]) {
      assert.notEqual(water[Math.floor(entity.y) * world.width + Math.floor(entity.x)], 'lake')
    }
  }
})

test('le calendrier donne quatre saisons, de la pluie et de la neige au froid, y compris à la reprise', () => {
  const seasons = ['spring', 'summer', 'autumn', 'winter']
  for (let season = 0; season < 8; season++) {
    assert.equal(climateAt(42, (season + 0.5) * SEASON_SECONDS).season, seasons[season % 4])
  }
  const seen = new Set<string>()
  for (let seconds = 0; seconds < SEASON_SECONDS * 20; seconds += SECONDS_PER_DAY / 2) {
    const current = climateAt(42, seconds)
    seen.add(current.weather)
    if (current.weather === 'snow') assert.ok(current.temperature <= 1)
    assert.deepEqual(current, climateAt(42, seconds))
  }
  assert.deepEqual([...seen].sort(), ['clear', 'rain', 'snow'])
})

test('la migration conserve la saison, le front et la direction du vent au moment de la sauvegarde', () => {
  const at = 118.75 // Two years and three-eighths on the former 50-second calendar.
  const calendar = { version: 2, legacyUntil: at } as const
  const world = { seed: 42, elapsedSeconds: at, calendar }
  assert.equal(seasonAt(43.75, calendar), 'winter')
  assert.deepEqual(climateOf(world), {
    season: 'summer', weather: 'rain', temperature: 26.3, windKph: 16, relativeHumidity: 83,
  })
  const wind = windDirectionAt(world.seed, at, calendar)
  assert.ok(Math.abs(wind.x - 0.7579955533828896) < 1e-10)
  assert.ok(Math.abs(wind.y + 0.6522597190167173) < 1e-10)
  const autumn = at + SEASON_SECONDS / 2
  assert.equal(seasonAt(autumn - 0.05, calendar), 'summer')
  assert.equal(seasonAt(autumn, calendar), 'autumn')
  assert.equal(climateAt(42, at + 3 * SECONDS_PER_DAY, calendar).season, 'summer')
  assert.deepEqual(climateOf(structuredClone(world), autumn), climateAt(42, autumn, calendar))
})

function waterTrial() {
  const world = generateWorld(42)
  world.width = world.height = 15
  world.tiles = Array.from({ length: 225 }, (): Tile => ({ biome: 'grass', elevation: 0.25, island: 'main' }))
  world.humans.length = 1
  world.resources = []
  world.animals = []
  const human = world.humans[0]
  Object.assign(human, { x: 7.5, y: 7.5, hunger: 0, thirst: 70, energy: 100 })
  world.tiles[7 * 15 + 8].freshwater = 'lake'
  world.tiles[7 * 15 + 6] = { biome: 'shallow_water', elevation: -0.1, island: null }
  return { world, human }
}

test('la mort causée par une gorgée d’eau salée est distinguée de la soif naturelle', () => {
  const { world, human } = waterTrial()
  human.health = 1
  human.thirst = 100
  const salt = perceive(world, human).nearby.find(site => site.kind === 'salt_water')
  assert.ok(salt?.inReach)
  applyDecision(world, human, { type: 'interact', targetId: salt.id }, new LocalLearningBrain(), () => 0)
  updatePhysiology(world, 0.05, () => 0.5)
  const death = world.familyArchive?.find(record => record.id === human.id)?.death
  assert.match(death?.cause ?? '', /eau salée/u)
})

test('deux essais sur la berge modifient la soif, le souvenir et le prochain choix du cerveau', () => {
  const { world, human } = waterTrial()
  const brain = new LocalLearningBrain()
  const targets = perceive(world, human).nearby
  function sample(kind: WaterKind) {
    const target = targets.find(site => site.kind === kind)
    assert.ok(target?.inReach, kind)
    applyDecision(world, human, { type: 'interact', targetId: target.id }, brain, () => 0.99)
    return target
  }
  for (const kind of ['fresh_water', 'salt_water'] as const) {
    assert.equal(human.waterKnowledge?.[kind].confidence ?? 0, 0)
  }
  sample('salt_water')
  assert.ok((human.thirst ?? 0) > 70)
  assert.ok((human.waterKnowledge?.salt_water.value ?? 0) < 0)
  human.thirst = 70
  const fresh = sample('fresh_water')
  assert.ok(human.thirst < 70)
  assert.ok((human.waterKnowledge?.fresh_water.value ?? 0) > 0)
  assert.ok(human.spatialMemory.some(memory => memory.kind === 'water'))
  human.thirst = 85
  assert.deepEqual(brain.decide(perceive(world, human), () => 0.99), { type: 'interact', targetId: fresh.id })
  assert.equal(human.hunger, 0)
  assert.deepEqual(new SimulationEngine(world).getStats().waterHolders, { fresh_water: 1, salt_water: 1 })
  human.x = 2.5
  applyDecision(world, human, { type: 'interact', targetId: fresh.id }, brain, () => 0.99)
  assert.equal(human.thirst, 85, 'un ancien choix ne permet pas de boire à distance')
})

test('la déshydratation atteint la santé et la chaleur accélère la perte d’eau', () => {
  const cool = waterTrial()
  const warm = structuredClone(cool.world)
  cool.world.elapsedSeconds = 3.5 * SEASON_SECONDS
  warm.elapsedSeconds = 1.5 * SEASON_SECONDS
  const draw = () => 0.5
  updatePhysiology(cool.world, 1, draw)
  updatePhysiology(warm, 1, draw)
  assert.ok((warm.humans[0].thirst ?? 0) > (cool.human.thirst ?? 0))
  cool.human.thirst = 100
  cool.human.hunger = 0
  updatePhysiology(cool.world, 10, draw)
  assert.ok(cool.human.health < 100)
})

test('un témoin transmet un lieu où boire et son savoir sur la mer à un autre humain', () => {
  const { world, human } = waterTrial()
  const student = structuredClone(human)
  student.id = 'human-2'
  student.name = 'Naïa'
  world.humans.push(student)
  human.dna.sociability = 1
  const brain = new LocalLearningBrain()
  for (const site of perceive(world, human).nearby) {
    if (site.kind === 'salt_water' || site.kind === 'fresh_water') {
      applyDecision(world, human, { type: 'interact', targetId: site.id }, brain, () => 0)
    }
  }
  for (let meeting = 0; meeting < 5; meeting++) {
    world.elapsedSeconds += 100
    transmitCulture(world, () => 0)
  }
  assert.ok(student.spatialMemory.some(memory => memory.kind === 'water'))
  const opinion = student.waterKnowledge?.salt_water
  assert.ok(opinion && opinion.value < 0 && opinion.confidence > 0)
  assert.ok(opinion.confidence < (human.waterKnowledge?.salt_water.confidence ?? 0))
})

test('les fronts salins superposés conservent le même point visible en cas d’égalité et le perdent au retrait', () => {
  const { world, human } = waterTrial()
  world.tiles = world.tiles.map(() => ({ biome: 'grass', elevation: 0.1, island: 'main' }))
  const left = 7 * world.width + 6, right = left + 2
  const wave = { x: 7.5, y: 7.5, charge: 1, startedAt: 0, step: 1, visited: [left, right] }
  world.tsunamis = [{ ...wave, front: [right, left] }, { ...wave, front: [left] }]
  const nearest = () => nearbyDrinkSites(world, human, 2)
  assert.deepEqual(nearest(), [{ kind: 'salt_water', x: 8.5, y: 7.5 }])
  world.tsunamis[0].front = [left]
  assert.deepEqual(nearest(), [{ kind: 'salt_water', x: 6.5, y: 7.5 }])
  delete world.tsunamis
  assert.deepEqual(nearest(), [])
})
