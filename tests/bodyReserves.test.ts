import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Human, World } from '../src/types/simulation'
import { climateOf, type WeatherConditions } from '../src/engine/climate'
import { DECISION_SECONDS, PHYSIOLOGY, TICK_SECONDS, WILDLIFE } from '../src/engine/constants'
import { observeRestSites } from '../src/engine/exposure'
import { effectiveSpeed, effectiveStrength } from '../src/engine/humanLife'
import { provisionOptions } from '../src/engine/illumination/knownProvisions'
import { createFounder } from '../src/engine/mapGenerator'
import { perceive } from '../src/engine/systems/interactionSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'

const temperate: WeatherConditions = { season: 'spring', weather: 'clear', temperature: 18 }
const fixedDraw = () => 1
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`)

function shore() {
  const person = createFounder('human-1', 'Ayo', { x: 3.5, y: 0.5 }, fixedDraw)
  const world: World = {
    width: 14, height: 1, elapsedSeconds: 0, randomState: 99, seed: 43, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, humans: [person], animals: [], resources: [], objects: [],
    tiles: Array.from({ length: 14 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Rive', x: 4.5, y: 0.5 }], weatherControl: 'wet', hydrologyVersion: 1,
  }
  return { world, person }
}

test('blessure, privation de nourriture et déshydratation limitent chacune la force et la marche, sans modifier l’ADN', () => {
  const { world, person } = shore()
  for (const illuminatedAtAge of [undefined, person.age]) {
    person.illuminatedAtAge = illuminatedAtAge
    const healthy = structuredClone(person)
    for (const condition of [{ hunger: 98 }, { thirst: 98 }, { health: 32 }]) {
      Object.assign(person, healthy, condition)
      const speed = effectiveSpeed(person)
      assert.ok(speed > 0 && speed < effectiveSpeed(healthy))
      assert.ok(effectiveStrength(person) > 0 && effectiveStrength(person) < effectiveStrength(healthy))
      const predicted = perceive(world, person).travelSpeed
      assert.ok(predicted)
      near(predicted, PHYSIOLOGY.walkSpeed * speed)
      person.activity = 'acting'
      person.moveDirection = { x: 1, y: 0 }
      updatePhysiology(world, TICK_SECONDS, fixedDraw, temperate)
      near(person.x - healthy.x, predicted * TICK_SECONDS)
      assert.deepEqual(person.dna, healthy.dna)
      delete person.moveDirection
      delete person.activity
      Object.assign(person, healthy)
    }
  }
})

test('le sommeil d’un corps épuisé reste utile mais récupère moins en cas de privation, blessure ou irritation', () => {
  function recover(state: Partial<Human>) {
    const { world, person } = shore()
    Object.assign(person, { activity: 'sleeping', energy: 0 }, state)
    updatePhysiology(world, 1, fixedDraw, temperate)
    return person.energy
  }
  const normal = recover({})
  near(normal, PHYSIOLOGY.sleepEnergyPerSecond)
  for (const state of [{ hunger: 98 }, { thirst: 98 }, { health: 32 }, { smokeLoad: 0.4 }]) {
    const limited = recover(state)
    assert.ok(limited > 0 && limited < normal)
  }
  const combined = recover({ hunger: 98, thirst: 98, health: 32, smokeLoad: 0.4 })
  assert.ok(combined > 0 && combined < recover({ hunger: 98 }))
})

test('la comparaison des lieux de repos prévoit le gain physique avec les réserves présentes sans reposer le corps à distance', () => {
  const { world, person } = shore()
  Object.assign(person, { energy: 0, hunger: 98, health: 32, wetness: 100, thermalLoad: -73, smokeLoad: 0.4 })
  const roof = { x: 5.5, y: 0.5 }
  world.huts = [{ ...roof, id: 'hut-1', builderId: person.id, coverKg: 1, frameKg: 4, residents: [] }]
  const before = structuredClone(person)
  const site = observeRestSites(world, person, [])?.restSites?.find(place => place.x === roof.x)
  assert.ok(site)
  assert.deepEqual(person, before)
  const interval = 15 * DECISION_SECONDS
  function sleep(x: number) {
    const copy = structuredClone(world), body = copy.humans[0]
    body.x = x
    body.activity = 'sleeping'
    updatePhysiology(copy, interval, fixedDraw, climateOf(copy))
    return body.energy
  }
  const sheltered = sleep(roof.x)
  near(site.sleepRate * interval, sheltered)
  near(site.energyGain, sheltered - sleep(person.x))
})

test('poursuivre une proie déjà choisie demande encore de quoi marcher et tenter la capture', () => {
  const { world, person } = shore()
  Object.assign(person, { hunger: 80, illuminatedAtAge: person.age, energy: WILDLIFE.huntAttemptEnergy })
  const quarry = { id: 'prey-1', kind: 'prey' as const, x: person.x + 5, y: person.y, inReach: false }
  const view = { ...perceive(world, person), nearby: [quarry] }
  const prior = { need: 'food' as const, since: view.time, destination: quarry,
    hunt: { id: quarry.id, distance: 6, progressAt: view.time } }
  const continued = provisionOptions(view, prior).food
  assert.equal(continued.best, undefined)
  assert.ok(continued.huntReserve && continued.huntReserve > person.energy)
  assert.equal(continued.huntReserve, provisionOptions(view).food.huntReserve)
  const reached = { ...quarry, x: person.x, inReach: true }
  assert.equal(provisionOptions({ ...view, nearby: [reached] }, prior).food.best?.decision.type, 'interact')
})
