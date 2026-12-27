import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { CANOE_FIBER, CANOE_WOOD, chooseCanoe, resourcePassages, updateCanoes } from '../src/engine/illumination/canoes'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

function channel() {
  const width = 21, height = 13, home = { x: 6.5, y: 6.5 }
  const person = createFounder('human-1', 'Ayo', home, () => 0.8)
  const boat = { ...home, home, id: 'pirogue', builderId: person.id, formed: 1, wood: CANOE_WOOD, fiber: CANOE_FIBER, heading: 0 }
  const world: World = {
    width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 2, maxGeneration: 1,
    humans: [person], animals: [], resources: [], objects: [], canoes: [boat],
    islands: [{ id: 'main', name: 'Départ', ...home }, { id: 'northwest', name: 'Arrivée', x: 12.5, y: 6.5 }],
    tiles: Array.from({ length: width * height }, (_, i) => {
      const x = i % width
      return x >= 7 && x <= 11 ? { biome: 'deep_water', elevation: -0.4, island: null } :
        { biome: 'grass', elevation: 0.1, island: x < 7 ? 'main' : 'northwest' }
    }),
  }
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: person.id }).ok)
  const brain = new LocalLearningBrain()
  const view = () => perceive(world, person)
  const embark = () => applyDecision(world, person, { type: 'canoe', verb: 'embark', boatId: boat.id }, brain, () => 0.5)
  return { world, person, brain, view, embark }
}

test('dette de sommeil en mer, débarquement avant le repos sans reprendre une exploration', () => {
  const { world, person, brain, view, embark } = channel()
  embark()
  const outbound = brain.decide(view(), () => 0.5)
  assert.ok(outbound.type === 'canoe' && outbound.verb === 'paddle')
  person.sleepDebt = 75
  const landing = chooseCanoe(view())
  assert.ok(landing?.decision.type === 'canoe' && landing.decision.verb === 'land')
  assert.deepEqual(brain.decide(view(), () => 0.5), landing.decision)
  assert.match(landing.thought, /sommeil.*débarque/)
  applyDecision(world, person, landing.decision, brain, () => 0.5)
  assert.equal(view().canoe?.aboard, false)
  assert.equal(brain.decide(view(), () => 0.5).type, 'sleep')
})

test('une détresse en exploration fait revenir vers la berge accessible la plus proche', () => {
  for (const sign of [{ health: 25 }, { thermalLoad: -90 }, { thermalLoad: 80 }, { smokeLoad: 0.2 }, { sleepDebt: 90 }]) {
    const { world, person, brain, view, embark } = channel()
    Object.assign(person, sign)
    assert.equal(chooseCanoe(view()), undefined)
    Object.assign(person, { health: 100, thermalLoad: 0, smokeLoad: 0, sleepDebt: 0 })
    embark()
    const explore = chooseCanoe(view())?.decision
    assert.ok(explore?.type === 'canoe' && explore.verb === 'paddle')
    applyDecision(world, person, explore, brain, () => 0.5)
    updateCanoes(world, 1)
    Object.assign(person, sign)
    const rescue = chooseCanoe(view())
    assert.ok(rescue?.decision.type === 'canoe' && rescue.decision.verb === 'paddle' && rescue.decision.returning)
    assert.match(rescue.thought, /berge/)
    applyDecision(world, person, rescue.decision, brain, () => 0.5)
    updateCanoes(world, 1)
    const next = chooseCanoe(view())?.decision
    assert.ok(next?.type === 'canoe' && next.verb === 'land')
  }
})

test('le besoin de sommeil ne détourne pas une traversée vitale vers la source encore accessible', () => {
  const { world, person, brain, view } = channel()
  world.tiles[6 * world.width + 12].freshwater = 'spring'
  person.thirst = 100
  person.sleepDebt = 95
  const departure = brain.decide(view(), () => 0.5)
  assert.ok(departure.type === 'canoe' && departure.verb === 'embark' && departure.destinationBank !== undefined)
  applyDecision(world, person, departure, brain, () => 0.5)
  const crossing = chooseCanoe(view())
  assert.ok(crossing?.decision.type === 'canoe' && crossing.decision.verb === 'paddle' && !crossing.decision.returning)
  assert.match(crossing.thought, /ressource/)
  new SimulationEngine(world).advance(8)
  assert.ok(person.x >= 12 && person.thirst < 75)
})

test('le froid et la déshydratation cumulés peuvent rendre une traversée mortelle avant et après le départ', () => {
  const { world, person, brain, view } = channel()
  world.tiles[6 * world.width + 12].freshwater = 'spring'
  person.health = 6
  person.thirst = 100
  const eligible = resourcePassages(view(), 'water')[0]
  assert.ok(eligible)
  person.thermalLoad = -100
  assert.deepEqual(resourcePassages(view(), 'water'), [])
  person.thermalLoad = 0
  applyDecision(world, person, eligible.decision, brain, () => 0.5)
  person.thermalLoad = -100
  const rescue = chooseCanoe(view())
  assert.ok(rescue?.decision.type === 'canoe' && rescue.decision.verb === 'land')
  assert.match(rescue.thought, /froid.*débarque/)
})
