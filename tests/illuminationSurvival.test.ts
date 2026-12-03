import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { chooseSurvival } from '../src/engine/illumination/survival'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { FreshwaterFeature } from '../src/types/simulation'

function viewpoint(source?: { x: number; freshwater: FreshwaterFeature }) {
  const world = generateWorld(42091)
  world.width = world.height = 18
  world.tiles = Array.from({ length: 18 * 18 }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 }))
  if (source) world.tiles[6 * world.width + source.x].freshwater = source.freshwater
  world.humans.length = 1
  world.animals = []
  world.objects = []
  world.remains = []
  world.resources = []
  const human = world.humans[0]
  Object.assign(human, { age: 30, x: 6.5, y: 6.5, energy: 100, health: 100, hunger: 0, thirst: 0, thermalLoad: 0 })
  human.dna.speed = 1
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { world, human }
}

test('une course aller-retour change la décision avant de partir, et une gorgée réellement prise libère le projet', () => {
  const { world, human } = viewpoint({ x: 6, freshwater: 'spring' })
  human.thirst = 24
  const view = perceive(world, human)
  assert.equal(chooseSurvival(view), undefined)
  const before = chooseSurvival(view, undefined, 44)
  assert.equal(before?.intent.need, 'water')
  assert.equal(before?.decision.type, 'interact')
  assert.equal(chooseSurvival({ ...view, thirst: 0 }, before?.intent, 44), undefined)
  assert.equal(human.thirst, 24)
})

test('après un détour un objectif encore inassouvi survit à la baisse du coût prévu', () => {
  const { world, human } = viewpoint({ x: 13, freshwater: 'spring' })
  human.thirst = 44
  const view = perceive(world, human)
  assert.equal(chooseSurvival(view), undefined)
  const departure = chooseSurvival(view, undefined, 38)
  assert.ok(departure && departure.decision.type === 'move')
  const resumed = chooseSurvival({ ...view, time: view.time + 4, thirst: 50 }, departure.intent)
  assert.equal(resumed?.intent.since, view.time)
  assert.deepEqual(resumed?.intent.destination, departure.intent.destination)
  assert.equal(resumed?.decision.type, 'move')
  assert.equal(chooseSurvival({ ...view, thirst: 10 }, resumed?.intent), undefined)
})

test('un souvenir vérifié vide ne devient jamais un repas et une baie mûre retrouvée redevient disponible', () => {
  const { world, human } = viewpoint()
  human.hunger = 85
  human.spatialMemory.push({ x: human.x, y: human.y, kind: 'food', strength: 1, timestamp: world.elapsedSeconds })
  const empty = chooseSurvival(perceive(world, human))
  assert.ok(empty && empty.intent.searching)
  assert.ok(empty.intent.rejected?.some(site => site.need === 'food' && site.x === human.x))
  assert.notEqual(empty.decision.type, 'interact')
  world.resources.push({ id: 'resource-751', x: human.x, y: human.y, kind: 'berry_safe', regrowthRemaining: 0 })
  const ripe = chooseSurvival(perceive(world, human), empty.intent)
  assert.deepEqual(ripe?.decision, { type: 'interact', targetId: 'resource-751' })
})

test('un même voyage demande davantage d’eau sous la chaleur ressentie', () => {
  const { world, human } = viewpoint()
  human.thirst = 32
  const mild = perceive(world, human)
  assert.equal(chooseSurvival(mild), undefined)
  const hot = chooseSurvival({ ...mild, thermalLoad: 60 })
  assert.ok(hot && hot.intent.need === 'water' && hot.intent.searching)
})

test('une proie qui conserve son avance cesse de monopoliser le temps du chasseur', () => {
  const { world, human } = viewpoint()
  human.hunger = 94
  const sight = perceive(world, human)
  const quarry = { id: 'moving-rabbit', kind: 'prey' as const, x: human.x + 5, y: human.y, inReach: false }
  const view = { ...sight, nearby: [quarry] }
  const starting = chooseSurvival(view)
  assert.ok(starting && starting.intent.hunt && starting.decision.type === 'move')
  const later = { ...view, time: view.time + 8 }
  const diverted = chooseSurvival(later, starting.intent)
  assert.ok(diverted?.intent.hunt?.retryAt && diverted.intent.searching)
  assert.match(diverted.reason, /chasse n’aboutit pas/)
  const availableBerry = { id: 'ripe-fruit', kind: 'berry_safe' as const, x: human.x, y: human.y, inReach: true }
  assert.deepEqual(chooseSurvival({ ...later, nearby: [quarry, availableBerry] }, diverted.intent)?.decision,
    { type: 'interact', targetId: 'ripe-fruit' })
})
