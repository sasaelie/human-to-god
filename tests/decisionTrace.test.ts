import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { traceLimit, traceResult, validDecisionTrail } from '../src/engine/brain/decisionTrace'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { isValidWorld } from '../src/storage/validateWorld'

test('la trace est un instrument passif, individuel et borné même après une illumination', () => {
  const a = generateWorld(73)
  const b = structuredClone(a)
  const shown = new SimulationEngine(a), hidden = new SimulationEngine(b, undefined, undefined, { trace: false })
  for (const engine of [shown, hidden]) {
    engine.usePower({ power: 'illuminate', humanId: a.humans[0].id })
    engine.advance(6.5)
  }
  assert.ok(isValidWorld(a))
  assert.equal(a.humans[0].decisionTrail?.length, traceLimit)
  for (const person of a.humans) delete person.decisionTrail
  assert.deepEqual(a, b)
})

test('le résultat est relié au geste physique avant et après sauvegarde, sans inventer une arrivée', () => {
  const brain: AgentBrain = {
    decide(view) {
      return view.time < 1 ? { type: 'move', reason: 'explore', direction: { x: 1, y: 0 } } : { type: 'eatStored' }
    }, learn: previous => ({ ...previous }),
  }
  const game = new SimulationEngine(generateWorld(18), brain)
  game.advance(0.35)
  const human = game.world.humans[0]
  assert.equal(human.decisionTrail?.[0].source, 'trial')
  assert.doesNotMatch(traceResult(human, human.decisionTrail![0]), /atteint/)
  const resumed = new SimulationEngine(structuredClone(game.world), brain, game.clock)
  game.advance(0.75)
  resumed.advance(0.75)
  assert.deepEqual(game.world, resumed.world)
  assert.match(human.decisionTrail![0].result!, /progressé|bloqué|avancé|chemin/)
  assert.match(human.decisionTrail![1].result!, /pas pu/)
  assert.ok(isValidWorld(game.world))
  human.decisionTrail![1].at = 100
  assert.ok(!isValidWorld(game.world))
})

test('une pause ne termine pas le repos, le bilan utilise uniquement le gain mesuré', () => {
  const world = generateWorld(15)
  const p = world.humans[0]
  p.energy = 20
  const game = new SimulationEngine(world, { decide: () => ({ type: 'sleep' }), learn: old => ({ ...old }) })
  game.advance(0.5)
  game.setSpeed(0)
  game.advance(20)
  assert.equal(p.decisionTrail?.[0].result, undefined)
  game.setSpeed(1)
  game.advance(0.6)
  assert.match(String(p.decisionTrail?.[0].result), /Repos · \+/)
  assert.ok(!validDecisionTrail([{ at: 0, source: 'trial', intent: 'x' }, { at: 1, source: 'trial', intent: 'y' }], 2))
  assert.ok(!validDecisionTrail([{ at: 0, source: 'inconnu', intent: 'x' }], 0))
})

test('la sauvegarde refuse les projets impossibles, les doublons et les bilans mal formés', () => {
  const event = { at: 1, source: 'seen', intent: 'Je compare deux projets.', choice: ['hut', 'canoe'] }
  assert.ok(validDecisionTrail([event], 1))
  for (const change of [{ choice: null }, { choice: ['hut', 'hut'] }, { choice: ['canoe'] }, { choice: ['canoe', 'absent'] },
    { interrupted: true }, { interrupted: 'oui' }, { at: '1' }, { relief: true }, { relief: Infinity }, { result: 14 }]) {
    assert.equal(validDecisionTrail([{ ...event, ...change }], 1), false)
  }
  assert.ok(!validDecisionTrail([[]], 1))
})
