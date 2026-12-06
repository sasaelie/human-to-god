import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { requestMeeting } from './courtshipFixture'
import type { Animal, World } from '../src/types/simulation'
import { PHYSIOLOGY } from '../src/engine/constants'
import { beginFireStep, finishFireStep } from '../src/engine/fireSystem'
import { updateHearths } from '../src/engine/hearth'
import { depositMaterial } from '../src/engine/materials'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'

const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`)

function clearing(x: number): World {
  const width = 8, height = 7
  const human = createFounder('human-1', 'Ayla', { x, y: 3.5 }, () => 0.5)
  return { width, height, tiles: Array.from({ length: width * height }, () => ({ island: 'main', biome: 'grass', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Clairière', x: 3.5, y: 3.5 }], seed: 1, elapsedSeconds: 0, randomState: 1,
    nextHumanId: 2, maxGeneration: 1, humans: [human], animals: [], resources: [], objects: [], weatherControl: 'dry' }
}
function hearth(world: World, fuel = 1): void {
  world.fires = [{ cell: 3 * world.width + 3, fuel, intensity: 1, hearth: true }]
}
function animalAt(world: World, x: number): Animal {
  const animal: Animal = { kind: 'prey', species: 'deer', id: 'animal-1', x, y: 3.5, age: 2 }
  world.animals.push(animal)
  return animal
}

test('la marche normale subit la brûlure dès le pas qui entre dans le feu, uniquement pendant la traversée réelle', () => {
  const world = clearing(2.98), person = world.humans[0]
  hearth(world)
  const brain = { decide: () => ({ type: 'move', direction: { x: 1, y: 0 }, reason: 'explore' } as const), learn: () => ({ value: 0, confidence: 0 }) }
  const engine = new SimulationEngine(world, brain)
  engine.advance(0.05)
  assert.ok(person.x > 3 && person.x < 4)
  close(100 - person.health, 0.05 * 12 * (person.x - 3) / (person.x - 2.98))
  assert.ok(person.spatialMemory.some(memory => memory.kind === 'danger' && memory.x >= 3))
})

test('le temps réellement au feu détermine la même lésion chez les deux espèces, même sous la voûte, et situe exactement le décès', () => {
  const world = clearing(2.5), person = world.humans[0], deer = animalAt(world, 2.5)
  world.tiles[3 * world.width + 4].biome = 'rock'
  hearth(world)
  const step = beginFireStep(world, 1, () => 0.9)
  assert.ok(step)
  person.x = deer.x = 5.5
  finishFireStep(world, step)
  close(person.health, 96)
  close(deer.health ?? 100, 96)
  assert.ok(deer.fireInjury && deer.fireInjury.spot && deer.fireInjury.spot.x > 3 && deer.fireInjury.spot.x < 4)
  world.elapsedSeconds = 1
  person.x = deer.x = 2.5
  person.health = deer.health = 1
  const fatal = beginFireStep(world, 1, () => 0.9)
  assert.ok(fatal)
  person.x = deer.x = 5.5
  finishFireStep(world, fatal)
  assert.equal(world.humans.length + world.animals.length, 0)
  assert.equal(world.remains?.length, 2)
  for (const body of world.remains ?? []) close(body.x, 3.25)
  const death = world.familyArchive?.find(record => record.id === person.id)?.death
  assert.ok(death)
  assert.match(death.cause, /brûlures du feu de camp/u)
  close(death.at, 1.25)
})

test('le dernier instant de combustion ne blesse ni une arrivée tardive ni un trajet effleurant seulement un coin', () => {
  const world = clearing(2.5), person = world.humans[0]
  hearth(world, 0.00006)
  const step = beginFireStep(world, 1, () => 0.9)
  assert.ok(step)
  assert.equal(world.fires?.length, 0)
  person.x = 4.5
  finishFireStep(world, step)
  close(person.health, 100)
  person.x = 2.5
  person.y = 3.5
  hearth(world)
  const corner = beginFireStep(world, 1, () => 0.9)
  assert.ok(corner)
  person.x = 3.5
  person.y = 2.5
  finishFireStep(world, corner)
  close(person.health, 100)
})

test('le contact avec une branche ardente se limite à sa pointe, épargne le porteur et s’arrête quand le dernier combustible est épuisé', () => {
  const world = clearing(3.5), human = world.humans[0], deer = animalAt(world, 3.5)
  const wood = depositMaterial(world, 'branch', human, 0.45)
  assert.ok(wood)
  wood.parts[0].lit = true
  wood.location = { kind: 'carried', humanId: human.id }
  const tick = (seconds: number) => {
    const tips = updateHearths(world, seconds)
    const step = beginFireStep(world, seconds, () => 0.9, tips)
    if (step) finishFireStep(world, step)
    world.elapsedSeconds += seconds
  }
  tick(1)
  close(human.health, 100)
  close(deer.health ?? 100, 92.8)
  deer.x += 0.3
  tick(1)
  close(deer.health ?? 100, 92.8)
  wood.location = { kind: 'ground', x: 3.5, y: 3.5 }
  hearth(world)
  tick(1)
  close(human.health, 88)
  world.fires = []
  wood.parts[0].mass = 0.01225
  tick(1)
  close(human.health, 88 - 0.72)
  assert.equal(wood.parts[0].lit, undefined)
  tick(1)
  close(human.health, 88 - 0.72)
})

test('un cerf qui sort spontanément de la case en feu ne reçoit que la dose précédant sa fuite', () => {
  const world = clearing(1.5)
  world.humans = []
  const deer = animalAt(world, 3.01)
  hearth(world)
  new SimulationEngine(world).advance(0.05)
  assert.ok(deer.x < 3)
  close(100 - (deer.health ?? 100), 0.05 * 12 * (3.01 - 3) / (3.01 - deer.x))
  assert.ok(deer.fireInjury?.spot && deer.fireInjury.spot.x >= 3)
})

test('après une foudre chargée, éteindre la végétation supprime uniquement les brûlures ultérieures', () => {
  const ignite = () => {
    const world = clearing(3.5), person = world.humans[0]
    const engine = new SimulationEngine(world, { decide: () => ({ type: 'idle' }), learn: prior => ({ ...prior }) })
    engine.setSpeed(0)
    assert.ok(engine.usePower({ power: 'smite', point: person, terrainOnly: true, radius: 0, charge: 0.6 }).ok)
    assert.ok(person.health < 100 && person.health > 1)
    assert.ok(world.fires?.some(fire => fire.cell === 3 * world.width + 3))
    return { world, person, engine, afterStrike: person.health }
  }
  const lit = ignite(), out = ignite()
  assert.ok(out.engine.usePower({ power: 'spawn_spring', point: out.person, radius: 0 }).ok)
  close(lit.afterStrike, out.afterStrike)
  for (const { engine } of [lit, out]) { engine.setSpeed(1); engine.advance(0.05) }
  close(out.person.health, out.afterStrike)
  assert.ok(lit.person.health < lit.afterStrike)
})

test('un dormeur blessé ne crédite aucune guérison pendant un contact réel, même si sa torche s’éteint dans le pas', () => {
  function sleep(lit: boolean) {
    const world = clearing(3.5), human = world.humans[0]
    world.elapsedSeconds = 10
    Object.assign(human, { health: 50, hunger: 10, thirst: 10 })
    const branch = depositMaterial(world, 'branch', human, 0.012025)
    assert.ok(branch)
    if (lit) branch.parts[0].lit = true
    const engine = new SimulationEngine(world, { decide: () => ({ type: 'sleep' }), learn: prior => ({ ...prior }) })
    engine.advance(0.05)
    return { human, branch }
  }
  const burn = sleep(true), safe = sleep(false)
  close(burn.human.health, 50 - 0.01 * 0.6 * 12)
  assert.equal(burn.branch.parts[0].lit, undefined)
  assert.equal(burn.human.restingHealthGained ?? 0, 0)
  assert.ok(safe.human.health > 50 && (safe.human.restingHealthGained ?? 0) > 0)
})

test('la mort de faim précède une flamme rejointe trop tard ; être déjà dans les flammes inverse cet ordre', () => {
  const timeToStarve = 0.007
  const health = timeToStarve * PHYSIOLOGY.starvationDamagePerSecond
  function cross(x: number) {
    const world = clearing(x), human = world.humans[0]
    Object.assign(human, { health, hunger: 100, thirst: 0 })
    hearth(world)
    const brain = { decide: () => ({ type: 'move', direction: { x: 1, y: 0 }, reason: 'explore' } as const), learn: () => ({ value: 0, confidence: 0 }) }
    new SimulationEngine(world, brain).advance(0.05)
    assert.equal(world.humans.length, 0)
    const death = world.familyArchive?.find(record => record.id === human.id)?.death
    assert.ok(death)
    return { death, body: world.remains?.[0] }
  }
  const late = cross(2.95)
  assert.equal(late.death.cause, 'de faim')
  close(late.death.at, timeToStarve)
  assert.ok(late.body && late.body.x > 2.95 && late.body.x < 3)
  const immediate = cross(3.5)
  assert.match(immediate.death.cause, /brûlures du feu de camp/u)
  close(immediate.death.at, health / (12 + PHYSIOLOGY.starvationDamagePerSecond))
})

test('un foyer éloigné conserve la démarche des deux partenaires et le même instant de naissance', () => {
  function meet(lit: boolean) {
    const world = clearing(1.5), first = world.humans[0]
    const second = createFounder('human-2', 'Uma', { x: 5.5, y: 3.5 }, () => 0.5)
    world.humans.push(second)
    world.nextHumanId = 3
    if (lit) world.fires = [{ cell: 7, fuel: 1, intensity: 1, hearth: true }]
    requestMeeting(world, first, second)
    first.nextDecisionAt = second.nextDecisionAt = 3
    const engine = new SimulationEngine(world)
    engine.advance(0.05)
    assert.ok(first.x > 1.5 && second.x < 5.5)
    const firstStep = [first.x, second.x]
    while (world.humans.length === 2 && world.elapsedSeconds < 2) engine.advance(0.05)
    assert.deepEqual(world.humans[2]?.parentIds, [first.id, second.id])
    return { firstStep, birth: world.elapsedSeconds }
  }
  assert.deepEqual(meet(true), meet(false))
})
