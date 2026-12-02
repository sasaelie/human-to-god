import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { climateOf, SEASON_SECONDS } from '../src/engine/climate'
import { PHYSIOLOGY, TICK_SECONDS, WILDLIFE } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { decayStage } from '../src/engine/remains'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { isPredatorSpecies } from '../src/types/simulation'
import type { Animal, Human, World } from '../src/types/simulation'

const centre = { x: 0.5, y: 0.5 }
const idle: AgentBrain = { decide: () => ({ type: 'idle' }), learn: previous => ({ ...previous }) }

// One patch of land makes the last position of a moving animal observable even in a fire.
function island(): World {
  return {
    width: 1, height: 1, seed: 42, randomState: 42, elapsedSeconds: 0, weatherControl: 'dry',
    tiles: [{ biome: 'sand', elevation: 0.2, island: 'main' }],
    islands: [{ id: 'main', name: 'Plage', ...centre }], maxGeneration: 1, nextHumanId: 2,
    humans: [createFounder('human-1', 'Naïa', centre, () => 0.5)], animals: [], resources: [],
  }
}

function animal(id: string, species: Animal['species']): Animal {
  return isPredatorSpecies(species) ? { id, species, kind: 'predator', ...centre } : { id, species, kind: 'prey', ...centre }
}

function bodyOf(world: World, entity: Human | Animal) {
  const bodies = world.remains?.filter(body => body.sourceId === entity.id) ?? []
  assert.equal(bodies.length, 1, `Une seule dépouille pour ${entity.id}`)
  const body = bodies[0]
  assert.equal(body.species, entity.kind === 'human' ? 'human' : entity.species)
  if (entity.kind === 'human') assert.equal(body.name, entity.name)
  assert.deepEqual({ x: body.x, y: body.y }, { x: entity.x, y: entity.y })
  return body
}

for (const cause of ['vieillesse', 'faim', 'soif', 'baie toxique', 'baie toxique en panier', 'morsure'] as const) {
  test(`une mort par ${cause} laisse une seule dépouille humaine au lieu du décès`, () => {
    const world = island(), human = world.humans[0]
    let brain = idle
    if (cause === 'vieillesse') human.age = PHYSIOLOGY.maxAge - TICK_SECONDS * PHYSIOLOGY.yearsPerSecond / 2
    if (cause === 'faim') { human.hunger = 100; human.health = 0.01 }
    if (cause === 'soif') { human.thirst = 100; human.health = 0.01 }
    if (cause === 'baie toxique') {
      world.resources.push({ id: 'buisson', kind: 'berry_toxic', ...centre, regrowthRemaining: 0 })
      brain = { ...idle, decide: () => ({ type: 'interact', targetId: 'buisson' }) }
      human.health = 1
    }
    if (cause === 'baie toxique en panier') {
      human.basket = { berry: 'berry_toxic' }
      brain = { ...idle, decide: () => ({ type: 'eatStored' }) }
      human.health = 1
    }
    if (cause === 'morsure') {
      world.animals.push(animal('loup', 'wolf'))
      human.health = 1
    }
    const engine = new SimulationEngine(world, brain)
    for (let tick = 0; world.humans.length && tick < 10 / TICK_SECONDS; tick++) engine.advance(TICK_SECONDS)
    assert.equal(world.humans.length, 0)
    assert.equal(engine.getStats().population, 0)
    assert.equal(decayStage(bodyOf(world, human).decay), 'fresh')
    const death = world.familyArchive?.find(person => person.id === human.id)?.death
    assert.ok(death)
    const expected = cause.startsWith('baie') ? 'baie toxique' : cause
    assert.ok(death.cause.includes(expected), death.cause)
    assert.ok(death.logs.at(-1)?.includes(death.cause))
    assert.ok(world.journal?.some(entry => entry.humanId === human.id && entry.message.includes(death.cause)))
    engine.advance(1)
    assert.equal(world.remains?.length, 1)
  })
}

test('en pause, la foudre dépose immédiatement humains, lapins, cerfs et loups ; les plantes et le terrain ne laissent rien', () => {
  const world = island(), engine = new SimulationEngine(world)
  engine.setSpeed(0)
  world.animals.push(animal('animal-1', 'rabbit'), animal('animal-2', 'deer'), animal('animal-3', 'wolf'))
  world.resources.push({ id: 'resource-1', kind: 'berry_safe', ...centre, regrowthRemaining: 0 })
  const victims = [...world.humans, ...world.animals]
  for (const entity of victims) {
    const hit = { power: 'smite' as const, point: entity, targetId: entity.id, radius: 0 }
    assert.ok(engine.usePower(hit).ok)
    assert.equal(bodyOf(world, entity).decay, 0)
    assert.equal(engine.usePower(hit).ok, false)
  }
  assert.deepEqual([world.humans.length, world.animals.length], [0, 0])
  assert.ok(engine.usePower({ power: 'smite', point: centre, radius: 0, targetId: 'resource-1' }).ok)
  assert.ok(engine.usePower({ power: 'smite', point: centre, radius: 0, terrainOnly: true }).ok)
  assert.equal(world.remains?.length, victims.length)
  const frozen = structuredClone(world.remains)
  assert.equal(engine.advance(24 * 3600), 0)
  assert.deepEqual(world.remains, frozen)
})

test('le feu tue un humain et un cerf sur la même parcelle et conserve chaque dernier emplacement', () => {
  const world = island(), human = world.humans[0], deer = animal('animal-8', 'deer')
  world.tiles[0].biome = 'grass'
  human.health = deer.health = 0.1
  world.animals.push(deer)
  const engine = new SimulationEngine(world, idle)
  assert.ok(engine.usePower({ power: 'smite', point: centre, radius: 0, terrainOnly: true }).ok)
  assert.equal(world.remains?.length ?? 0, 0)
  engine.advance(3)
  assert.deepEqual([world.humans.length, world.animals.length], [0, 0])
  bodyOf(world, human)
  bodyOf(world, deer)
  for (const victim of [human, deer]) {
    assert.equal(world.familyArchive?.find(record => record.id === victim.id)?.death?.cause, 'aux brûlures de l’incendie')
  }
  assert.equal(world.remains?.length, 2)
})

test('deux loups visant le même lapin ne laissent qu’une dépouille et restent vivants', () => {
  const world = island(), rabbit = animal('animal-5', 'rabbit')
  world.humans = []
  rabbit.x = 0.8
  world.animals = [animal('animal-3', 'wolf'), animal('animal-4', 'wolf'), rabbit]
  const engine = new SimulationEngine(world, idle)
  engine.advance(TICK_SECONDS)
  assert.equal(engine.getStats().prey, 0)
  assert.equal(engine.getStats().predators, 2)
  assert.equal(decayStage(bodyOf(world, rabbit).decay), 'fresh')
  engine.advance(2)
  assert.equal(world.remains?.length, 1)
})

test('après la capture du dernier numéro d’une ancienne partie, une nouvelle proie garde une identité distincte du squelette permanent', () => {
  const world = island(), rabbit = animal('animal-57', 'rabbit')
  world.humans = []
  world.animals = [animal('animal-1', 'wolf'), rabbit]
  assert.equal(world.nextAnimalId, undefined)
  const engine = new SimulationEngine(world, idle)
  engine.advance(TICK_SECONDS)
  bodyOf(world, rabbit)
  for (let second = 0; bodyOf(world, rabbit).decay < 1 && second < 1000; second++) engine.advance(1)
  assert.equal(bodyOf(world, rabbit).decay, 1)
  assert.ok(engine.usePower({ power: 'spawn_prey', point: centre, radius: 0 }).ok)
  const newborn = world.animals.find(candidate => candidate.kind === 'prey')
  assert.ok(newborn && Number(newborn.id.slice('animal-'.length)) > 57)
})

test('une chasse ratée laisse la proie vivante ; une chasse réussie nourrit et récompense une seule fois', () => {
  const world = island(), hunter = world.humans[0], deer = animal('animal-9', 'deer')
  deer.y = 0.2
  world.animals.push(deer)
  hunter.hunger = 86
  const brain = new LocalLearningBrain(), action = { type: 'interact', targetId: deer.id } as const
  applyDecision(world, hunter, action, brain, () => 0.999)
  assert.deepEqual([hunter.hunger, world.animals.length, world.remains?.length ?? 0], [86, 1, 0])
  applyDecision(world, hunter, action, brain, () => 0)
  assert.deepEqual([hunter.hunger, world.animals.length], [86 - WILDLIFE.huntFood, 0])
  assert.equal(decayStage(bodyOf(world, deer).decay), 'fresh')
  assert.ok(hunter.knowledge.prey.value > 0)
  const learned = { ...hunter.knowledge.prey }
  assert.ok(!perceive(world, hunter).nearby.some(target => target.id === deer.id))
  applyDecision(world, hunter, action, brain, () => 0)
  assert.equal(hunter.hunger, 86 - WILDLIFE.huntFood)
  assert.deepEqual(hunter.knowledge.prey, learned)
  assert.equal(world.remains?.length, 1)
})

function struckIsland(at = 0): SimulationEngine {
  const world = island()
  world.elapsedSeconds = at
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'smite', point: centre, radius: 0, targetId: world.humans[0].id }).ok)
  return engine
}

test('la décomposition traverse les trois stades puis disparaît, à temps simulé identique en ×1 et ×10', () => {
  const live = struckIsland()
  const fast = new SimulationEngine(structuredClone(live.world))
  fast.setSpeed(10)
  const stages: ReturnType<typeof decayStage>[] = []
  let previous = -1
  for (let second = 0; second < 1000; second++) {
    const body = live.world.remains?.[0]
    if (!body) break
    assert.ok(body.decay >= 0 && body.decay < 1 && body.decay > previous)
    previous = body.decay
    const stage = decayStage(body.decay)
    if (stages.at(-1) !== stage) stages.push(stage)
    live.advance(1)
    fast.advance(0.1)
    assert.deepEqual(fast.world.remains, live.world.remains)
  }
  assert.deepEqual(stages, ['fresh', 'decaying', 'bones'])
  assert.equal(live.world.remains?.length ?? 0, 0)
  assert.equal(live.world.familyArchive?.find(person => person.species === 'human')?.death?.cause, 'sous la foudre')
  assert.equal(fast.world.randomState, live.world.randomState)
})

test('à durée et terrain égaux, le froid ralentit la décomposition', () => {
  const summer = struckIsland(1.5 * SEASON_SECONDS)
  const winter = struckIsland(3.5 * SEASON_SECONDS)
  assert.ok(climateOf(summer.world).temperature > climateOf(winter.world).temperature)
  summer.advance(1)
  winter.advance(1)
  const warm = summer.world.remains?.[0], cold = winter.world.remains?.[0]
  assert.ok(warm && cold && cold.decay > 0 && warm.decay > cold.decay)
})
