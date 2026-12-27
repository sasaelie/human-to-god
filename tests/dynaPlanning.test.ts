import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { rehearse, finishJourney, situation, transitionLimit, validPlanning, type PlanningMemory } from '../src/engine/brain/dynaPlanning'
import { surveyCost, travelValue } from '../src/engine/brain/routeLearning'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'

function journey(fresh: boolean) {
  const pos = { x: 4.5, y: 7.5 }
  const human = createFounder('human-1', 'Ayla', pos, () => 1)
  Object.assign(human, { energy: 90, hunger: 0, thirst: 72, age: 25 })
  const width = 25
  const world: World = { width, height: width, seed: 91, elapsedSeconds: 0, randomState: 99,
    tiles: Array.from({ length: width ** 2 }, () => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
    islands: [{ id: 'main', name: 'Clairière', ...pos }], nextHumanId: 2, maxGeneration: 1,
    humans: [human], animals: [], resources: [], objects: [], weatherControl: 'dry', hydrologyVersion: 1 }
  const cell = 7 * width + 9
  if (fresh) world.tiles[cell].freshwater = 'spring'
  else world.tiles[cell] = { biome: 'shallow_water', elevation: -0.1, island: null }
  const brain: AgentBrain = {
    decide(view) {
      if (view.time < 2) return { type: 'move', reason: 'explore', direction: { x: 1, y: 0 }, waypoint: { x: view.x + 2, y: view.y } }
      if (view.time === 2) return { type: 'interact', targetId: 'water:' + (fresh ? 'fresh_water' : 'salt_water') + ':9:7' }
      return { type: 'idle' }
    },
    learn: previous => ({ ...previous }),
  }
  const engine = new SimulationEngine(world, brain)
  const before = perceive(world, human)
  engine.advance(0.55)
  assert.ok(human.planning?.pending)
  assert.equal(human.planning.rows.length, 0)
  const second = new SimulationEngine(structuredClone(world), brain, engine.clock)
  second.advance(1.5)
  engine.advance(1.5)
  assert.deepEqual(second.world, world)
  assert.equal(human.lastAction?.kind, 'contact')
  const rows = human.planning.rows
  assert.equal(rows.length, 3)
  assert.equal(rows[0].to, rows[1].from)
  assert.equal(rows[1].to, rows[2].from)
  assert.equal(rows[2].to, null)
  return { before, world, human, memory: human.planning }
}

test('le bénéfice ou le coût du dernier contact remonte sur deux tronçons réellement parcourus', () => {
  const a = journey(true), b = journey(false)
  const first = a.memory.rows[0], other = b.memory.rows[0]
  assert.equal(first.reward, other.reward)
  assert.ok(first.value > other.value && first.value > 0 && other.value < 0)
  assert.ok(a.human.thirst! < 72 && b.human.thirst! > 72)
  const point = { x: a.before.x + 3, y: a.before.y }
  const useful = { ...a.before, routeEstimates: finishJourney(a.human, a.before, a.world.width) }
  const harmful = { ...a.before, routeEstimates: finishJourney(b.human, a.before, b.world.width) }
  assert.ok(surveyCost(useful, point, 0, 1) < surveyCost(harmful, point, 0, 1))
  assert.equal(travelValue({ ...useful, thirst: 99 }, { x: 1, y: 0 }), 0)
  assert.notEqual(situation(a.before, 25), situation({ ...a.before, carrying: true }, 25))
  assert.notEqual(situation(a.before, 25), situation({ ...a.before, hunger: 96 }, 25))
  assert.ok(validPlanning(a.memory, 25, 25, a.world.elapsedSeconds))
  const copy = structuredClone(a.memory)
  copy.rows[0].reward = 99
  assert.ok(!validPlanning(copy, 25, 25, a.world.elapsedSeconds))
})

test('la planification réévalue un trajet ancien sans créer de souvenir ou de soulagement fictif', () => {
  const { world, human, memory } = journey(true)
  memory.rows[0].trials = 2
  const old = structuredClone(memory)
  const recent = structuredClone(memory)
  const facts = (model: PlanningMemory) => model.rows.map(({ value, ...observed }) => observed)
  const before = structuredClone(world)
  rehearse(old, 500, old.rows[2])
  rehearse(recent, 3, recent.rows[2])
  assert.ok(old.rows[0].value > recent.rows[0].value)
  assert.equal(old.rehearsals - memory.rehearsals, 2)
  assert.deepEqual(facts(old), facts(memory))
  assert.deepEqual(before, world)
  assert.equal(human.neuralMemory, undefined)
})

test('une nouvelle obstruction invalide la transition attendue, sans chemin imaginaire', () => {
  const { world, human, memory, before } = journey(true)
  const initial = memory.rows[0]
  assert.ok(initial.value > 0)
  memory.pending = { at: 4, from: initial.from, action: initial.action, energy: 80 }
  human.lastAction = { at: 4, state: 'blocked', kind: 'move', distance: 0,
    position: { x: before.x, y: before.y }, direction: { x: 1, y: 0 } }
  const estimates = finishJourney(human, { ...before, time: 5 }, world.width)
  assert.ok(estimates && estimates[0] < 0)
  assert.equal(memory.rows.at(-1)?.to, null)
  assert.equal(memory.rows.at(-1)?.trials, 2)
  assert.equal(memory.pending, undefined)
  assert.ok(validPlanning(memory, 25, 25, 5))
})

test('les anciennes transitions cèdent la place et une seule issue est retenue par situation et direction', () => {
  const { human, before } = journey(true)
  const memory = human.planning!
  const width = 110
  const settle = (n: number) => {
    const x = 1 + (n % 36) * 2, y = 1 + Math.floor(n / 36) * 2
    const from = situation({ ...before, x, y }, width)
    memory.pending = { at: n + 4, from, action: 0, energy: 70 }
    human.lastAction = { at: n + 4, state: 'arrived', kind: 'move', distance: 2,
      position: { x: x + 2, y }, direction: { x: 1, y: 0 } }
    finishJourney(human, { ...before, time: n + 5, x: x + 2, y, energy: 69 }, width)
    assert.equal(memory.pending, undefined)
  }
  for (let i = 0; i < transitionLimit + 6; i++) settle(i)
  assert.equal(memory.rows.length, transitionLimit)
  assert.equal(memory.rows[0].at, 10)
  const saved = JSON.parse(JSON.stringify(memory)) as unknown
  assert.ok(validPlanning(saved, width, width, 80))
  assert.ok(!validPlanning({ ...memory, rows: [memory.rows[0], ...memory.rows] }, width, width, 80))
  assert.ok(!validPlanning({ ...memory, pending: { at: 4, from: 0, action: 0, energy: 99 } }, width, width, 80))
  assert.ok(!validPlanning({ ...memory, cursor: transitionLimit }, width, width, 80))
})
