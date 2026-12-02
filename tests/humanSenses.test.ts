import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Human, World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { assessSensoryExperience, observeHearthEncounters, reviseHearthAfterBite } from '../src/engine/brain/sensoryLearning'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { moveHuman } from '../src/engine/systems/humanMovement'
import { depositMaterial } from '../src/engine/materials'
import { breatheCaveAir, caveSmokeAt, updateCaveSmoke } from '../src/engine/caveSmoke'
import { updateHearths } from '../src/engine/hearth'
import { recordAnimalStep } from '../src/engine/tracks'

const brain = new NeuralLearningBrain()
const exploit = () => 0.99
const winter = { season: 'winter', temperature: 0, weather: 'clear', windKph: 0 } as const
const choose = (world: World, human = world.humans[0]) => brain.decide(perceive(world, human), exploit)

function valley(): World {
  const spot = { x: 5.5, y: 3.5 }
  const human = createFounder('human-1', 'Ayla', spot, () => .6)
  human.dna.curiosity = 1
  human.hunger = 60
  return { width: 32, height: 12, seed: 1, elapsedSeconds: 4, randomState: 1,
    islands: [{ id: 'main', name: 'Colline', ...spot }], maxGeneration: 1, nextHumanId: 2,
    humans: [human], animals: [], resources: [], objects: [],
    tiles: Array.from({ length: 32 * 12 }, () => ({ biome: 'grass', island: 'main', elevation: .25 })) }
}

test('la poursuite d’empreintes mène parfois à une proie et une vieille piste vide réduit la confiance', () => {
  const world = valley(), human = world.humans[0]
  world.surfaceMoisture = 1
  const deer = { id: 'animal-1', kind: 'prey', species: 'deer', x: 4.5, y: human.y } as const
  recordAnimalStep(world, deer, { x: 5.5, y: human.y })
  assert.ok(world.tracks?.length)
  world.animals.push({ ...deer, x: human.x + 12.5 })
  const east = choose(world)
  assert.ok(east.type === 'move' && east.reason === 'followPrint' && east.direction.x > .8)
  applyDecision(world, human, east, brain, exploit)
  assert.ok(!Object.hasOwn(human.sensoryMemory ?? {}, 'tracks'))
  assert.ok(human.moveDirection)
  moveHuman(world, human, human.moveDirection, 1)
  world.elapsedSeconds++
  assessSensoryExperience(world, human)
  assert.ok((human.sensoryMemory?.tracks?.hoof?.sharp ?? 0) > 0)

  world.animals.length = 0
  world.elapsedSeconds += 30
  world.tracks = [{ ...world.tracks[0], x: human.x, at: world.elapsedSeconds - 20, strength: .24 }]
  const stale = choose(world)
  assert.ok(stale.type === 'move' && stale.reason === 'followPrint')
  applyDecision(world, human, stale, brain, exploit)
  for (let i = 0; i < 6; i++) {
    if (human.moveDirection) moveHuman(world, human, human.moveDirection, .5)
    world.elapsedSeconds++
    assessSensoryExperience(world, human)
  }
  assert.ok((human.sensoryMemory?.tracks?.hoof?.worn ?? 0) < 0)
  assert.ok((human.sensoryMemory?.tracks?.hoof?.sharp ?? 0) > 0)
  world.tracks = [{ ...world.tracks[0], x: human.x + .2, at: world.elapsedSeconds - 3 }]
  const freshObserver = structuredClone(world)
  const lessons = freshObserver.humans[0].sensoryMemory?.tracks?.hoof
  if (lessons) delete lessons.worn
  const anotherTrail = choose(freshObserver)
  assert.ok(anotherTrail.type === 'move' && anotherTrail.reason === 'followPrint')
  const afterFailure = choose(world)
  assert.ok(afterFailure.type !== 'move' || afterFailure.reason !== 'followPrint')
})

test('après avoir vu un loup hésiter, un humain retrouve ce foyer allumé, puis révise son avis après une morsure', () => {
  const world = valley(), human = world.humans[0]
  const cell = 3 * world.width + 7, fire = { x: 7.5, y: 3.5 }
  world.fires = [{ cell, intensity: 1, fuel: 1, hearth: true }]
  world.animals = [{ id: 'animal-1', kind: 'predator', species: 'wolf', x: 3.5, y: 3.5,
    fireEncounter: { ...fire, at: world.elapsedSeconds, source: 'hearth', cueId: 'hearth-' + cell,
      reaction: 'hesitate', towardHumanId: human.id } }]
  const control = structuredClone(world)
  observeHearthEncounters(world)
  assert.ok((human.sensoryMemory?.refuge?.trust ?? 0) > 0)
  world.elapsedSeconds += 20
  control.elapsedSeconds = world.elapsedSeconds
  world.animals[0].x = control.animals[0].x = 2.5
  human.x = control.humans[0].x = 4.5
  const refuge = choose(world)
  assert.ok(refuge.type === 'move' && refuge.reason === 'seekRefuge' && refuge.direction.x > 0)
  assert.notDeepEqual(choose(control), refuge)
  const extinguished = structuredClone(world)
  extinguished.fires = []
  assert.notDeepEqual(choose(extinguished), refuge)
  human.x = 6.5
  reviseHearthAfterBite(world, human)
  assert.ok((human.sensoryMemory?.refuge?.trust ?? 0) < 0)
  assert.notDeepEqual(choose(world), { type: 'idle', reason: 'guardHearth' })
})

test('éprouver la fumée après son dépôt puis respirer mieux ailleurs peut changer où un humain pose sa prochaine branche', () => {
  const world = valley(), human = world.humans[0]
  const back = { x: 6.5, y: 3.5 }, mouth = { x: 6.5, y: 7.5 }
  world.tiles[5 * world.width + 6] = { biome: 'rock', island: 'main', elevation: .65 }
  Object.assign(human, back)
  world.fires = [{ cell: 3 * world.width + 6, intensity: 1, hearth: true, fuel: 1 }]
  const branch = depositMaterial(world, 'branch', back, .4)!
  branch.location = { kind: 'carried', humanId: human.id }
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'drop', targetId: branch.id } }, brain, exploit)
  assert.ok(human.sensoryMemory?.breath?.fedAt)
  updateCaveSmoke(world, 4, winter)
  breatheCaveAir(world, human, 4)
  world.elapsedSeconds += 4
  assessSensoryExperience(world, human)
  assert.ok(human.sensoryMemory?.breath?.choking)
  const leave = choose(world)
  assert.ok(leave.type === 'move' && leave.reason === 'seekClearAir' && leave.direction.y > 0)
  const deepSmoke = caveSmokeAt(world, back.x, back.y)
  Object.assign(human, mouth)
  breatheCaveAir(world, human, 4)
  world.elapsedSeconds += 4
  assessSensoryExperience(world, human)
  assert.ok(human.sensoryMemory?.breath?.clearer)
  const fuel = depositMaterial(world, 'branch', human, .4)!
  fuel.location = { kind: 'carried', humanId: human.id }
  human.thermalLoad = -60
  world.fires = []
  delete world.caveSmoke
  for (let i = 0; i < 2; i++) depositMaterial(world, 'stone', mouth)!.parts[0].fireStone = true
  const plan = choose(world)
  assert.deepEqual(plan, { type: 'placeVentilatedWood', targetId: fuel.id })
  applyDecision(world, human, plan, brain, exploit)
  assert.equal(fuel.location.kind, 'ground')
  updateHearths(world, .25)
  assert.equal(world.fires[0]?.cell, 7 * world.width + 6)
  updateCaveSmoke(world, 4, winter)
  assert.ok(caveSmokeAt(world, mouth.x, mouth.y) < deepSmoke)
  const next = depositMaterial(world, 'branch', human, .4)!
  next.location = { kind: 'carried', humanId: human.id }
  assert.notEqual(choose(world).type, 'placeVentilatedWood')
})
