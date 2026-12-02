import { requestMeeting } from './courtshipFixture'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentDecision, AgentPerception } from '../src/engine/brain/AgentBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { worldCaves } from '../src/engine/caves'
import { climateAt, seasonAt } from '../src/engine/climate'
import { PHYSIOLOGY, TICK_SECONDS } from '../src/engine/constants'
import { generateWorld } from '../src/engine/mapGenerator'
import { biologicalAge, effectiveStrength, ILLUMINATION_YEARS } from '../src/engine/humanLife'
import { applyMaterialAction, depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { completedAgeMonths, completedAgeYears, elapsedAtWorldYear, hasReachedAge, SIMULATED_SECONDS_PER_YEAR, worldAgeYears, worldDayOfYear } from '../src/engine/time'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import type { WorldEvent } from '../src/types/simulation'

const yearsPerTick = TICK_SECONDS / SIMULATED_SECONDS_PER_YEAR

test('l’Illumination suspend le corps dès le don puis le vieillissement reprend au même âge', () => {
  const world = generateWorld(42091)
  world.humans.length = 1
  const human = world.humans[0]
  human.age = human.illuminatedAtAge = 41.5
  const end = human.age + ILLUMINATION_YEARS
  human.age = end - yearsPerTick
  assert.equal(biologicalAge(human), 41.5)
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  assert.ok(Math.abs(human.age - end) < 1e-12)
  assert.equal(biologicalAge(human), 41.5)
  const resumed = structuredClone(world)
  updatePhysiology(resumed, TICK_SECONDS, () => 0.5)
  assert.ok(Math.abs(biologicalAge(resumed.humans[0]) - (41.5 + yearsPerTick)) < 1e-12)
  human.age = PHYSIOLOGY.maxAge + ILLUMINATION_YEARS - yearsPerTick
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  assert.equal(world.humans.length, 0)
  assert.equal(human.age, 285)
  assert.equal(human.health, 0)
})

test('la maturité biologique gouverne la reproduction même après une révélation à la naissance', () => {
  const world = generateWorld(42091)
  world.humans.length = 2
  const [first, second] = world.humans
  first.age = ILLUMINATION_YEARS
  first.illuminatedAtAge = 0
  Object.assign(second, { x: first.x, y: first.y })
  requestMeeting(world, first, second)
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  resolveHumanBirths(world, () => 0.5, world.elapsedSeconds + TICK_SECONDS)
  assert.equal(world.humans.length, 2)
  first.age = ILLUMINATION_YEARS + PHYSIOLOGY.adultAge - yearsPerTick
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  world.elapsedSeconds += TICK_SECONDS
  requestMeeting(world, first, second)
  resolveHumanBirths(world, () => 0.5)
  const child = world.humans[2]
  assert.equal(child.age, 0)
  assert.equal(child.illuminatedAtAge, undefined)
  assert.equal(child.dna.strength, (first.dna.strength + second.dna.strength) / 2)
})

test('le même corps gagne puis perd de la force et l’Illumination permet de soulever une charge réelle', () => {
  const world = generateWorld(42091), human = world.humans[0]
  human.dna.strength = 0.5
  const stone = depositMaterial(world, 'stone', human, 3.5)
  assert.ok(stone)
  const take = () => applyMaterialAction(world, human, { gesture: 'take', targetId: stone.id })
  human.age = 5
  assert.equal(take(), undefined)
  human.age = 24
  assert.ok(take()?.success)
  assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: stone.id })?.success)
  human.age = 82
  assert.equal(take(), undefined)
  const before = effectiveStrength(human)
  human.illuminatedAtAge = 82
  assert.ok(take()?.success)
  assert.ok(effectiveStrength(human) > before)
  assert.equal(human.dna.strength, 0.5)
})

test('une journée complète à ×1 et ×50 produit le même monde, les mêmes événements et le même anniversaire', () => {
  const snapshot = generateWorld(42091)
  const person = snapshot.humans.find(candidate => candidate.id === 'human-2')!
  assert.equal(person.age, 25)
  const end = elapsedAtWorldYear(snapshot, 5)
  snapshot.elapsedSeconds = end - SECONDS_PER_DAY
  const daysPerYear = SIMULATED_SECONDS_PER_YEAR / SECONDS_PER_DAY
  assert.equal(SECONDS_PER_DAY, 120)
  assert.equal(daysPerYear, 365)
  // Reprise au début de la dernière journée de sa cinquième année dans l'archipel.
  person.age = 30 - 1 / daysPerYear
  person.hunger = person.thirst = 0
  // Le témoin passe son anniversaire sur un îlot à l’écart des loups.
  const cave = worldCaves(snapshot).find(site => site.id === 'northwest')!
  person.x = cave.x
  person.y = cave.y
  assert.equal(worldDayOfYear(snapshot.elapsedSeconds, snapshot.calendar), 365)

  function day(speed: 1 | 50) {
    const brain = new class extends NeuralLearningBrain {
      override decide(view: AgentPerception, random: () => number): AgentDecision {
        return view.id === person.id ? { type: 'sleep' } : super.decide(view, random)
      }
    }()
    const engine = new SimulationEngine(structuredClone(snapshot), brain)
    const events: WorldEvent[] = []
    engine.subscribeEvents(event => events.push(event))
    engine.setSpeed(speed)
    let ticks = 0
    // Les deux joueurs utilisent une cadence d'affichage identique.
    const realFrames = SECONDS_PER_DAY * 60 / speed
    for (let frame = 0; frame < realFrames; frame++) ticks += engine.advance(1 / 60)
    assert.equal(ticks, SECONDS_PER_DAY / TICK_SECONDS)
    const observed = engine.world.humans.find(candidate => candidate.id === person.id)
    assert.ok(observed && Math.abs(observed.age - 30) < 1e-8)
    assert.equal(completedAgeYears(observed.age), 30)
    assert.equal(completedAgeMonths(observed.age), 360)
    assert.equal(worldAgeYears(engine.world.elapsedSeconds, engine.world.calendar), 5)
    assert.equal(worldDayOfYear(engine.world.elapsedSeconds, engine.world.calendar), 1)
    assert.ok(events.length > 0)
    return { world: engine.world, events }
  }
  assert.deepEqual(day(1), day(50))
})

test('âges et saisons franchissent leur borne au même pas malgré les arrondis des sauvegardes', () => {
  for (const year of [1, 10_000]) {
    const boundary = year * SIMULATED_SECONDS_PER_YEAR
    const saved = boundary - 1e-8
    assert.equal(worldAgeYears(saved - TICK_SECONDS), year - 1)
    assert.equal(climateAt(1, saved - TICK_SECONDS).season, 'winter')
    assert.equal(worldAgeYears(saved), year)
    assert.equal(climateAt(1, saved).season, 'spring')
    assert.equal(seasonAt(saved), 'spring')
  }
  assert.equal(worldAgeYears(SIMULATED_SECONDS_PER_YEAR - TICK_SECONDS / 2), 0)
  assert.equal(completedAgeYears(25.999), 25)
  assert.equal(completedAgeMonths(25.999), 311)
  assert.equal(completedAgeMonths(1 / 12 - 1e-12), 1)
  assert.equal(hasReachedAge(0.499, 0.5), false)
  assert.equal(hasReachedAge(0.5 - 1e-12, 0.5), true)
})

test('la naissance à la fin de l’hiver porte la même date que le premier instant vécu par l’enfant', () => {
  const world = generateWorld(42091)
  const boundary = elapsedAtWorldYear(world, 1)
  world.elapsedSeconds = boundary - TICK_SECONDS
  world.animals = []
  world.humans.length = 2
  const [first, second] = world.humans
  Object.assign(second, { x: first.x, y: first.y })
  first.age = PHYSIOLOGY.adultAge
  requestMeeting(world, first, second)
  first.nextDecisionAt = second.nextDecisionAt = boundary + 10
  const engine = new SimulationEngine(world)
  engine.advance(TICK_SECONDS)
  const child = world.humans[2]
  assert.ok(child)
  const entry = world.journal?.find(record => record.newbornId === child.id)
  assert.equal(entry?.at, world.elapsedSeconds)
  assert.equal(worldAgeYears(entry.at), 1)
  assert.equal(seasonAt(entry.at), 'spring')
  assert.equal(child.age, 0)
  assert.equal(completedAgeYears(first.age), 18)
})

test('une morsure fatale précède le temps de vieillissement, et le journal conserve cet ordre', () => {
  const world = generateWorld(42091)
  const boundary = elapsedAtWorldYear(world, 1)
  world.elapsedSeconds = boundary - TICK_SECONDS
  world.humans.length = 2
  const [elder, bitten] = world.humans
  elder.age = PHYSIOLOGY.maxAge - yearsPerTick - 1e-12
  bitten.health = 0
  bitten.age = 25.999
  updatePhysiology(world, TICK_SECONDS, () => 0.5, undefined, [
    { humanId: bitten.id, predatorId: 'animal-15', damage: 1, fatal: true },
  ])
  const entries = world.journal?.filter(entry => entry.message.includes('succombé'))
  assert.deepEqual(entries?.map(entry => [entry.humanId, entry.at]), [[bitten.id, boundary - TICK_SECONDS], [elder.id, boundary]])
  assert.equal(elder.age, 85)
  assert.match(entries![0].message, /morsure.+25 ans/u)
  assert.match(entries![1].message, /vieillesse à 85 ans/u)
})

test('naissance et mort de vieillesse animales datent du terme du pas qui fait progresser leur âge', () => {
  const world = generateWorld(42091)
  world.humans = []
  const initial = world.animals.find(animal => animal.species === 'rabbit')!
  world.animals = ['animal-1', 'animal-2', 'animal-3'].map((id, i) => ({
    ...initial, id, age: i === 2 ? 6 - yearsPerTick : 1, x: initial.x, y: initial.y, breedingReserve: 1, reproductionCooldown: 0,
  }))
  const boundary = elapsedAtWorldYear(world, 1)
  world.elapsedSeconds = boundary - TICK_SECONDS
  const elder = world.animals[2]
  updateWildlife(world, TICK_SECONDS, () => 0.5)
  assert.equal(elder.health, 0)
  const death = world.familyArchive?.find(entry => entry.id === 'animal-3')?.death
  assert.equal(death?.cause, 'de vieillesse')
  const birth = world.journal?.find(entry => entry.newbornId)
  assert.ok(death && Math.abs(death.at - boundary) < 1e-7)
  assert.equal(birth?.at, boundary)
  assert.equal(world.animals.find(animal => animal.id === birth.newbornId)?.age, 0)
})

test('le louveteau peut commencer une poursuite adulte après le pas où il atteint deux ans', () => {
  const world = generateWorld(42091)
  const person = world.humans[0]
  world.humans = [person]
  world.animals = [{
    id: 'animal-12', species: 'wolf', kind: 'predator', x: person.x, y: person.y,
    age: 2 - yearsPerTick, hunger: 100,
  }]
  assert.equal(updateWildlife(world, TICK_SECONDS, () => 0).length, 0)
  assert.ok(hasReachedAge(world.animals[0].age!, 2))
  world.elapsedSeconds += TICK_SECONDS
  const next = updateWildlife(world, TICK_SECONDS, () => 0)
  assert.equal(next[0]?.humanId, person.id)
})
