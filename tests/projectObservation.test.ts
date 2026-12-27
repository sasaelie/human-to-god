import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { generateWorld } from '../src/engine/mapGenerator'
import { closeProjectCase, type MeasuredChoice } from '../src/engine/illumination/projectObservation'
import { consistent, questionText, rank } from '../src/lab/choice'

function island(chosen = true) {
  const engine = new SimulationEngine(generateWorld(2401))
  const id = engine.world.humans[0].id
  if (chosen) assert.ok(engine.usePower({ power: 'illuminate', humanId: id }).ok)
  return { engine, id }
}

test('la comparaison reçoit deux projets en concurrence et un geste constaté sans toucher au monde', () => {
  const { engine, id } = island()
  const original = new SimulationEngine(structuredClone(engine.world))
  const rows: MeasuredChoice[] = []
  const stop = engine.observeProjects(id, row => rows.push(row))
  engine.advance(0.5)
  assert.equal(rows.length, 0, 'le mouvement n’est pas encore établi')
  engine.advance(2.5)
  assert.ok(rows.length)
  const row = rows[0], q = row.question
  assert.equal(row.firstStep, 'progress')
  const trace = engine.world.humans[0].decisionTrail?.find(event => event.at === row.at)
  assert.ok(trace?.choice)
  assert.equal(trace.choice[0], row.selected)
  assert.deepEqual(new Set(trace.choice), new Set(q.options.map(item => item.pursuit)))
  assert.equal(row.id, id)
  assert.notEqual(q.options[0].pursuit, q.options[1].pursuit)
  assert.ok(q.options.some(o => o.pursuit === row.selected))
  assert.ok(!JSON.stringify(q).includes(id))
  assert.notEqual(questionText(q, true), questionText(q, false))
  assert.ok(!questionText(q, false).includes('selected'))
  assert.equal(closeProjectCase(row, { kind: 'contact', at: row.at + 1, action: 'interact', state: 'performed' }).firstStep, 'unconfirmed')
  q.health = 0
  q.options[0].pursuit = 'shelter'
  const n = rows.length
  stop()
  engine.advance(5)
  original.advance(8)
  assert.equal(n, rows.length)
  assert.deepEqual(engine.world, original.world)
})

test('le dispositif refuse un humain ordinaire, une interruption de survie et une erreur du pilote reste isolée', () => {
  const ordinary = island(false), emergency = island(), observer = island(), normal = island()
  let calls = 0
  for (const { engine, id } of [ordinary, emergency]) {
    engine.observeProjects(id, () => { calls++ })
    engine.world.humans[0].thirst = 99
    engine.advance(1.05)
  }
  assert.equal(calls, 0)
  observer.engine.observeProjects(observer.id, () => { calls++; throw new Error('test de panne') })
  normal.engine.advance(3)
  observer.engine.advance(3)
  assert.equal(calls, 1)
  assert.deepEqual(observer.engine.world, normal.engine.world)
})

test('un vote vide, non fini ou dépendant de l’ordre est écarté', () => {
  assert.equal(rank(1, NaN), null)
  assert.equal(rank(Infinity, 0), null)
  assert.equal(rank(-2, -2), null)
  assert.equal(consistent(rank(2, 1), rank(-4, 2)), 0)
  assert.equal(consistent(rank(-4, 2), rank(2, 1)), 1)
  assert.equal(consistent(0, 0), null)
  assert.equal(consistent(null, 0), null)
})
