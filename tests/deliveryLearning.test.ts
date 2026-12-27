import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain, AgentPerception } from '../src/engine/brain/AgentBrain'
import { confirmedDelivery, deliveryTarget } from '../src/engine/brain/deliveries'
import { deliveryEstimates, finishJourney, validPlanning } from '../src/engine/brain/dynaPlanning'
import { chooseHut } from '../src/engine/illumination/huts'
import { terrainCell } from '../src/engine/illumination/explorationMemory'
import { routeTo } from '../src/engine/illumination/routes'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

const width = 18, start = { x: 6.5, y: 7.5 }, site = { x: 10.5, y: 7.5 }
const delivery = deliveryTarget('hut', site)

function attempt(accepted = true, consolidation = true) {
  const human = createFounder('human-1', 'Ayo', start, () => 1)
  Object.assign(human, { energy: 60, age: 30, hunger: 0, thirst: 0, health: 100, illuminatedAtAge: 30 })
  const world: World = { width, height: width, seed: 8, elapsedSeconds: 0, randomState: 99,
    islands: [{ ...start, id: 'main', name: 'Les deux rives' }], humans: [human], resources: [], animals: [],
    nextHumanId: 2, maxGeneration: 1, weatherControl: 'dry', objects: [], hydrologyVersion: 1,
    huts: [{ ...site, frameKg: 0.45, coverKg: 0, residents: [], builderId: human.id, id: 'hut-136' }],
    tiles: Array.from({ length: width ** 2 }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })) }
  world.tiles[7 * width + 7].freshwater = 'lake'
  const wood = depositMaterial(world, 'branch', human)!
  wood.location = { kind: 'carried', humanId: human.id }
  const before = perceive(world, human)
  // Fix only the experience. The subsequent path choice is the real building planner's.
  const steps = [{ x: 0, y: 1 }, { x: 2, y: 0 }, { x: 2, y: 0 }, { x: 0, y: -1 }]
  const brain: AgentBrain = {
    decide(view) {
      const by = steps[view.time]
      if (by) return { type: 'move', reason: 'approach', direction: by, delivery,
        waypoint: { x: view.x + by.x, y: view.y + by.y } }
      if (view.time === 4) return { type: 'buildHut', site, objectId: accepted ? wood.id : 'missing' }
      return { type: 'sleep' }
    },
    learn: previous => ({ ...previous }),
  }
  const engine = new SimulationEngine(world, brain, undefined, { consolidation })
  engine.advance(4.05)
  const memory = human.planning!
  assert.ok(validPlanning(memory, width, width, 4.05))
  const checkpoint = structuredClone(world)
  const restored = new SimulationEngine(checkpoint, brain, engine.clock, { consolidation })
  const prior = deliveryEstimates(human, before, width)
  engine.advance(4.05)
  restored.advance(4.05)
  assert.deepEqual(restored.world, world)
  const next = { ...before, deliveryEstimates: deliveryEstimates(human, before, width) }
  return { before, prior, next, human, world, memory }
}

function heading(view: AgentPerception) {
  const step = chooseHut(view)?.decision
  assert.ok(step?.type === 'move')
  assert.deepEqual(step.delivery, delivery)
  return step.direction.y
}

test('quatre tronçons, une livraison puis du sommeil peuvent faire préférer l’autre rive pour la cabane', () => {
  const actual = attempt(), awakeOnly = attempt(true, false), refused = attempt(false)
  const { before, prior, human, world, next, memory } = actual
  assert.equal(heading(before), -1)
  assert.equal(heading({ ...before, deliveryEstimates: prior }), -1)
  assert.equal(heading(awakeOnly.next), -1)
  assert.equal(heading(refused.next), -1)
  assert.equal(heading(next), 1)
  assert.equal(human.consolidation?.routes, 2)
  assert.equal(memory.resumeIndex, undefined)
  assert.equal(awakeOnly.memory.resumeIndex, 2)
  assert.equal(human.energy, awakeOnly.human.energy)
  assert.equal(human.health, awakeOnly.human.health)
  assert.equal(world.huts?.[0].frameKg, 0.9)
  assert.deepEqual(world.huts, awakeOnly.world.huts)
  assert.equal(refused.world.huts?.[0].frameKg, 0.45)
  assert.ok(!refused.memory.rows.some(row => row.reward > 0))
  assert.equal(memory.rows.filter(row => row.reward > 0).length, 1)
  assert.deepEqual(memory.rows.map(({ at, reward, trials }) => ({ at, reward, trials })),
    awakeOnly.memory.rows.map(({ at, reward, trials }) => ({ at, reward, trials })))
  assert.equal(finishJourney(human, before, width), undefined, 'la livraison ne guide pas la recherche de nourriture')
})

test('le souvenir de livraison dépend du but et de la case, sans ignorer la soif ou un passage fermé', () => {
  const { next, memory, human } = attempt()
  const baseline = routeTo(next, site, 0.76)
  const preferred = routeTo(next, site, 0.76, delivery)
  assert.ok(baseline && preferred && baseline.direction.y < 0 && preferred.direction.y > 0)
  assert.equal(preferred.seconds, baseline.seconds)
  assert.equal(preferred.distance, baseline.distance)
  for (const other of [deliveryTarget('canoe', site), deliveryTarget('hearth', site), { ...delivery, x: 9 }]) {
    assert.deepEqual(routeTo(next, site, 0.76, other), baseline)
  }
  assert.deepEqual(routeTo({ ...next, thirst: 100 }, site, 0.76, delivery), baseline)
  assert.deepEqual(routeTo({ ...next, carrying: false }, site, 0.76, delivery), baseline)
  const nav = structuredClone(next.navigation!)
  nav.cells[(8 - nav.top) * nav.size + 6 - nav.left] = terrainCell.water
  assert.equal(heading({ ...next, navigation: nav }), -1)
  const detached = deliveryEstimates(human, next, width)!
  detached[0].x = -1
  assert.equal(memory.rows[0].delivery?.x, delivery.x)
  assert.ok(validPlanning(memory, width, width, 8.1))
  assert.ok(!validPlanning({ ...memory, resumeIndex: 99 }, width, width, 8.1))
  assert.ok(!validPlanning({ ...memory, resumeIndex: 0 }, width, width, 8.1))
  const corrupt = structuredClone(memory)
  corrupt.rows[0].delivery!.y = width
  assert.ok(!validPlanning(corrupt, width, width, 8.1))
  corrupt.rows[0].delivery!.y = delivery.y
  delete corrupt.rows.at(-1)!.delivery
  assert.ok(!validPlanning(corrupt, width, width, 8.1))
})

test('une livraison exige le bon objet et le bon instant pour le foyer comme pour la pirogue', () => {
  const person = createFounder('human-1', 'Ayo', start, () => 1)
  person.lastAction = { at: 2, kind: 'work', action: 'setHearthPiece', state: 'performed',
    targetId: 'flint', effect: 'hearthStone', massKg: 0.25 }
  const placement = { type: 'setHearthPiece', cell: 136, targetId: 'flint' } as const
  assert.deepEqual(confirmedDelivery(person, placement, 2, width), deliveryTarget('hearth', site))
  assert.equal(confirmedDelivery(person, placement, 3, width), undefined)
  assert.equal(confirmedDelivery(person, { ...placement, targetId: 'other' }, 2, width), undefined)
  person.lastAction = { at: 3, kind: 'work', action: 'canoe', state: 'performed', targetId: 'wood', effect: 'hullWood', massKg: 0.45 }
  const part = { type: 'canoe', verb: 'supply', bank: site, objectId: 'wood' } as const
  assert.deepEqual(confirmedDelivery(person, part, 3, width), deliveryTarget('canoe', site))
  person.lastAction.massKg = 0
  assert.equal(confirmedDelivery(person, part, 3, width), undefined)
})
