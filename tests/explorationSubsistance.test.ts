import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { chooseSurvival, disprovedResource } from '../src/engine/illumination/survival'
import { RESOURCES } from '../src/engine/constants'
import { depositMaterial } from '../src/engine/materials'
import type { World } from '../src/types/simulation'

function plain() {
  const width = 31, height = 9
  const human = createFounder('human-1', 'Ayo', { x: 15.5, y: 4.5 }, () => 0.7)
  Object.assign(human, { energy: 100, hunger: 0, thirst: 0 })
  const world: World = { width, height, elapsedSeconds: 0, seed: 317, randomState: 65,
    maxGeneration: 1, nextHumanId: 2, calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1,
    weatherControl: 'dry', humans: [human], animals: [], resources: [], objects: [],
    islands: [{ id: 'main', x: 15.5, y: 4.5, name: 'Plaine' }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })) }
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { human, world, engine }
}

test('entre des baies et une source en directions opposées, deux besoins élevés conduisent à deux prises réelles', () => {
  const { world, human, engine } = plain()
  world.tiles[4 * world.width + 5].freshwater = 'spring'
  world.resources.push({ id: 'fruit', kind: 'berry_safe', x: 25.5, y: 4.5, regrowthRemaining: 0 })
  Object.assign(human, { hunger: 80, thirst: 70 })
  let first = 0, ate = false, drank = false
  const legs = new Set<string>()
  for (let second = 1; second <= 25 && !(ate && drank); second++) {
    const hunger = human.hunger, thirst = human.thirst ?? 0
    engine.advance(1)
    if (!first && human.illuminationMind?.survival) legs.add(human.illuminationMind.survival.need)
    ate ||= human.hunger < hunger - 25
    drank ||= (human.thirst ?? 100) < thirst - 30
    if (!first && (ate || drank)) first = second
  }
  assert.equal(legs.size, 1)
  assert.ok(first > 0 && first <= 8 && ate && drank)
})

test('un souvenir ancien démenti à vue reste écarté après interruption, puis peut être vérifié après la repousse', () => {
  const { world, human } = plain()
  Object.assign(human, { hunger: 95, thirst: 10 })
  const site = { x: 23.5, y: 4.5 }
  // Legacy saves may contain a reported food site with no illumination mind at all.
  delete human.illuminationMind
  human.spatialMemory = [{ ...site, kind: 'food', timestamp: 0, strength: 0.65 }]
  const first = chooseSurvival(perceive(world, human))
  assert.ok(first?.intent.searching && first.intent.rejected?.some(p => p.x === site.x))
  human.illuminationMind = { checkedSites: structuredClone(first.intent.rejected) }
  human.x = 2.5
  const unseen = perceive(world, human)
  assert.equal(disprovedResource(unseen, 'food', site), false)
  const drinking = chooseSurvival({ ...unseen, time: 4, hunger: 0, thirst: 97,
    nearby: [{ id: 'spring', kind: 'fresh_water', x: human.x, y: human.y, inReach: true }] })
  assert.equal(drinking?.intent.need, 'water')
  const again = chooseSurvival({ ...unseen, time: 5 }, drinking?.intent)
  assert.ok(again?.intent.searching)
  const later = chooseSurvival({ ...unseen, time: RESOURCES.regrowthSeconds + 1 })
  assert.deepEqual(later?.intent.destination, site)
  world.resources.push({ ...site, id: 'ripe-fruit', kind: 'berry_safe', regrowthRemaining: 0 })
  human.x = site.x
  assert.deepEqual(chooseSurvival(perceive(world, human), again?.intent)?.decision, { type: 'interact', targetId: 'ripe-fruit' })
})

test('une déshydratation devenue critique interrompt vraiment le trajet vers les baies', () => {
  const { world, human } = plain()
  world.resources.push({ id: 'repas', kind: 'berry_safe', x: human.x + 8, y: human.y, regrowthRemaining: 0 })
  world.tiles[4 * world.width + 15].freshwater = 'spring'
  Object.assign(human, { hunger: 89, thirst: 0 })
  const enRoute = chooseSurvival(perceive(world, human))
  assert.equal(enRoute?.intent.need, 'food')
  assert.equal(enRoute?.decision.type, 'move')
  human.thirst = 100
  const urgent = chooseSurvival(perceive(world, human), enRoute?.intent)
  assert.equal(urgent?.intent.need, 'water')
  assert.equal(urgent?.decision.type, 'interact')
})

test('la réserve de chasse inclut le trajet observé et un repas sûr peut interrompre ce repos', () => {
  const { world, human } = plain()
  Object.assign(human, { hunger: 95, energy: 2.2 })
  const sight = perceive(world, human)
  const quarry = { id: 'rabbit', kind: 'prey' as const, x: human.x + 7, y: human.y, inReach: false }
  const exhausted = { ...sight, nearby: [quarry] }
  const rest = chooseSurvival(exhausted)
  assert.equal(rest?.decision.type, 'sleep')
  assert.equal(chooseSurvival({ ...exhausted, time: 1, energy: 3, isSleeping: true }, rest?.intent)?.decision.type, 'sleep')
  assert.equal(chooseSurvival({ ...exhausted, time: 5, energy: 15, isSleeping: true }, rest?.intent)?.intent.hunt?.id, 'rabbit')
  const fruit = { ...quarry, id: 'berry', kind: 'berry_safe' as const, x: human.x, inReach: true }
  assert.deepEqual(chooseSurvival({ ...exhausted, nearby: [quarry, fruit] }, rest?.intent)?.decision, { type: 'interact', targetId: 'berry' })
})

test('un voyageur affamé rejoint et mange une portion de viande visible même sans foyer', () => {
  const { world, human, engine } = plain()
  human.hunger = 96
  const piece = depositMaterial(world, 'meat', { x: human.x + 7, y: human.y })
  assert.ok(piece)
  for (let step = 0; step < 15 && human.hunger > 80; step++) engine.advance(1)
  assert.ok(human.hunger < 80)
  assert.equal(world.objects?.includes(piece), false)
  assert.equal(world.fires?.length ?? 0, 0)
})
