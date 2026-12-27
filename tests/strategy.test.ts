import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { generateWorld } from '../src/engine/mapGenerator'
import { preferredProject, type ProjectScores, type StrategyPort, type StrategyResult } from '../src/engine/illumination/strategy'
import type { ProjectCase } from '../src/engine/illumination/projectObservation'
import { isValidWorld } from '../src/storage/validateWorld'

function setup(t: TestContext, seed = 2403, mode: StrategyPort['mode'] = 'control') {
  const game = new SimulationEngine(generateWorld(seed, 'landscape'))
  const human = game.world.humans[0]
  assert.ok(game.usePower({ power: 'illuminate', humanId: human.id }).ok)
  game.setSpeed(0)
  const initial = structuredClone(game.world)
  const rows: ProjectCase[] = [], results: StrategyResult[] = []
  const answer: Parameters<StrategyPort['request']>[1][] = []
  const port: StrategyPort = { mode, request(row, reply) { rows.push(row); answer.push(reply); return true },
    resolve(result) { results.push(result) } }
  const stop = game.connectStrategy(human.id, port)
  t.after(stop)
  game.prepareStrategy()
  return { game, human, initial, rows, results, answer, port, stop }
}

test('le projet préparé en pause choisit un geste différent, avec le même monde et le même hasard', t => {
  const { game, human, initial, rows, results, answer } = setup(t)
  const local = new SimulationEngine(structuredClone(initial))
  assert.equal(rows[0].selected, 'workshop')
  assert.deepEqual(rows[0].question.options.map(o => o.pursuit), ['hut', 'workshop'])
  assert.equal(answer[0]([0.89, 0.56]), 'hut')
  assert.equal(answer[0]([0, 1]), undefined)
  assert.deepEqual(game.world, initial)
  assert.deepEqual(results, [])
  game.setSpeed(1)
  game.advance(1)
  local.advance(1)
  assert.deepEqual(results, [{ at: 0, proposed: 'hut', local: 'workshop', status: 'applied' }])
  assert.equal(human.projectMemory?.episodes[0].source, 'smol')
  assert.equal(human.projectMemory?.episodes[0].pursuit, 'hut')
  assert.equal(local.world.humans[0].projectMemory?.episodes[0].pursuit, 'workshop')
  assert.notEqual(human.x, local.world.humans[0].x)
  assert.deepEqual(human.decisionTrail?.[0].choice, ['hut', 'workshop'])
  assert.ok(isValidWorld(game.world))
  game.advance(2)
  assert.equal(human.lastAction?.kind, 'manipulate')
  game.advance(0.05)
  const action = game.world.humans[0].lastAction
  assert.ok(action?.kind === 'move' && action.state !== 'refused' || action?.kind === 'work' && action.action === 'buildHut')
  assert.equal(human.illuminationMind?.occupation?.focus, 'hut', 'la fibre prélevée pour la cabane ne part pas vers une pirogue')
  const fiber = game.world.objects?.find(o => o.location.kind === 'carried' && o.location.humanId === human.id && o.parts[0]?.kind === 'fiber')
  assert.ok(fiber)
  game.advance(4)
  const delivery = game.world.humans[0].lastAction
  assert.ok(delivery?.kind === 'work' && delivery.action === 'buildHut' && delivery.state === 'performed')
  assert.equal(delivery.targetId, fiber.id)
  assert.equal(game.world.huts?.find(hut => hut.builderId === human.id)?.coverKg, fiber.parts[0].mass)
  game.advance(2)
  assert.equal(human.projectMemory?.episodes[0].first, 'progress')
  assert.equal(human.projectMemory?.episodes[0].result, 'progress')
  assert.ok(isValidWorld(game.world))
})

test('après un changement de besoin la survie reprend la main, même si les notes sont déjà arrivées', t => {
  const { game, human, answer, results } = setup(t)
  answer[0]([1, 0])
  human.thirst = 100
  const local = new SimulationEngine(structuredClone(game.world))
  game.setSpeed(1)
  game.advance(1)
  local.advance(1)
  assert.equal(results[0].status, 'declined')
  assert.deepEqual(game.world, local.world)
  assert.ok(!human.projectMemory?.episodes.some(e => e.source === 'smol'))
})

test('changement de projet pendant le calcul, arrêt et reprise ne permettent pas d’injecter une réponse tardive', t => {
  const { game, human, initial, answer, results, stop, port } = setup(t, 2401)
  assert.throws(() => game.connectStrategy(human.id, port))
  game.setSpeed(1)
  game.advance(2)
  assert.equal(results[0].status, 'declined')
  assert.equal(answer[0]([1, 0]), undefined)
  const local = new SimulationEngine(initial)
  local.advance(2)
  assert.deepEqual(game.world, local.world)
  stop()
  assert.throws(() => game.connectStrategy(game.world.humans[1].id, port))
  const next = setup(t)
  next.answer[0]([1, 0])
  const restored = new SimulationEngine(structuredClone(next.game.world), undefined, next.game.clock)
  next.stop()
  for (const simulation of [restored, next.game]) {
    simulation.setSpeed(1)
    simulation.advance(2)
  }
  assert.deepEqual(restored.world, next.game.world)
  assert.ok(restored.world.humans[0].projectMemory?.episodes.every(e => e.source === 'local'))
})

test('l’avis est individuel et l’observation passive même avec accès à une copie des souvenirs', t => {
  const { game, human, initial, rows, results, answer } = setup(t, 2403, 'observe')
  const local = new SimulationEngine(initial)
  assert.equal(answer[0]([1, 0]), 'hut')
  assert.equal(results[0].status, 'observed')
  rows[0].question.options[0].pursuit = 'shelter'
  game.setSpeed(1)
  game.advance(18)
  local.advance(18)
  assert.deepEqual(game.world, local.world)
  assert.ok(human.projectMemory?.episodes.every(e => e.source === 'local'))
})

test('le retour d’expérience départage deux notes proches, une réponse douteuse ne produit aucun geste', t => {
  const { rows } = setup(t)
  const q = rows[0].question
  for (const scores of [[null, 1], [1, null], [NaN, 0], [1, 2], [0.6, 0.601]] as ProjectScores[]) {
    assert.equal(preferredProject(q, scores), undefined)
  }
  const memories = [{ pursuit: 'hut', attempts: 2, value: -0.5, last: 'setback', reviewed: false }] as const
  assert.equal(preferredProject(q, [0.54, 0.5]), 'hut')
  assert.equal(preferredProject({ ...q, memories }, [0.54, 0.5]), 'workshop')
  assert.equal(preferredProject({ ...q, memories, options: [q.options[1], q.options[0]] }, [0.5, 0.54]), 'workshop')
})
