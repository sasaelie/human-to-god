import { requestMeeting } from './courtshipFixture'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { decayMemories, logHuman, remember, transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { generateWorld } from '../src/engine/mapGenerator'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'
import { TICK_SECONDS } from '../src/engine/constants'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import type { SpatialMemory } from '../src/types/simulation'

function encounter() {
  const world = generateWorld(42091)
  world.humans.length = 2
  const [teacher, learner] = world.humans
  learner.x = teacher.x
  learner.y = teacher.y
  teacher.dna.sociability = 1
  learner.dna.sociability = 1
  return { world, teacher, learner }
}

test('un même lieu est renforcé et les douze souvenirs distinguent nourriture et danger', () => {
  const human = generateWorld(42091).humans[0]
  const site: SpatialMemory = { kind: 'food', x: 104, y: 72, timestamp: 0, strength: 0.4 }
  remember(human, site)
  remember(human, { ...site, x: 104.5, timestamp: 5, strength: 0.8 })
  assert.equal(human.spatialMemory.length, 1)
  assert.ok(human.spatialMemory[0].strength > site.strength)
  assert.equal(human.spatialMemory[0].timestamp, 5)

  remember(human, { ...site, kind: 'danger' })
  assert.deepEqual(new Set(human.spatialMemory.map(memory => memory.kind)), new Set(['food', 'danger']))
  for (let i = 0; i < 15; i++) {
    remember(human, {
      ...site, x: 115 + (i % 5) * 5, y: 75 + Math.floor(i / 5) * 5,
      timestamp: 10 + i, strength: 0.95,
    })
    assert.ok(human.spatialMemory.length <= 12)
  }
  assert.equal(human.spatialMemory.length, 12)
})

test('le temps affaiblit puis efface un lieu oublié', () => {
  const human = generateWorld(42091).humans[0]
  remember(human, { kind: 'danger', x: human.x, y: human.y, timestamp: 0, strength: 0.8 })
  decayMemories(human, 10)
  assert.equal(human.spatialMemory.length, 1)
  assert.ok(human.spatialMemory[0].strength > 0 && human.spatialMemory[0].strength < 0.8)
  decayMemories(human, 86400)
  assert.deepEqual(human.spatialMemory, [])
})

test('la transmission exige une rencontre et dépend de la sociabilité au même tirage', () => {
  for (const [distance, sociability, succeeds] of [
    [20, 1, false], [0, 0.1, false], [0, 1, true],
  ] as const) {
    const { world, teacher, learner } = encounter()
    learner.x += distance
    teacher.dna.sociability = sociability
    teacher.knowledge.predator = { value: -0.9, confidence: 1 }
    transmitCulture(world, () => 0.5)
    const insight = learner.knowledge.predator
    if (succeeds) {
      assert.ok(insight.value < 0 && insight.confidence > 0 && insight.confidence < 1)
      assert.notEqual(insight, teacher.knowledge.predator)
      assert.ok(learner.logs.some(line => line.includes(teacher.name) && /loup|prédateur/iu.test(line)))
      insight.confidence = 0.2
      assert.equal(teacher.knowledge.predator.confidence, 1)
    } else {
      assert.deepEqual(insight, { value: 0, confidence: 0 })
    }
  }
})

test('un témoignage atténué préserve le savoir personnel plus sûr', () => {
  const { world, teacher, learner } = encounter()
  teacher.knowledge.berry_safe = { value: 0.8, confidence: 1 }
  learner.knowledge.berry_safe = { value: 0.95, confidence: 0.99 }
  const personal = { ...learner.knowledge.berry_safe }
  transmitCulture(world, () => 0)
  assert.deepEqual(learner.knowledge.berry_safe, personal)
})

test('un humain peut raconter à un autre ce qu’il a appris du repos', () => {
  const { world, teacher, learner } = encounter()
  const result = new SimulationEngine(world).usePower({ power: 'teach', humanId: teacher.id, kind: 'rest' })
  assert.ok(result.ok)
  assert.equal(learner.restKnowledge, undefined)
  const energyBefore = learner.energy
  transmitCulture(world, () => 0)
  assert.deepEqual(learner.restKnowledge, { value: 1, confidence: 0.9 })
  assert.equal(learner.energy, energyBefore)
  assert.ok(learner.logs.some(line => line.includes(teacher.name) && line.includes('sommeil')))
})

test('un lieu partagé garde ses coordonnées avec une force atténuée et indépendante', () => {
  const { world, teacher, learner } = encounter()
  remember(teacher, { kind: 'food', x: teacher.x, y: teacher.y + 1, timestamp: 0, strength: 1 })
  transmitCulture(world, () => 0)
  assert.equal(learner.spatialMemory.length, 1)
  const source = teacher.spatialMemory[0]
  const copy = learner.spatialMemory[0]
  assert.notEqual(copy, source)
  assert.deepEqual([copy.kind, copy.x, copy.y], [source.kind, source.x, source.y])
  assert.ok(copy.strength > 0 && copy.strength < source.strength)
  copy.strength = 0.1
  assert.equal(source.strength, 1)
})

test('le journal conserve les dix dernières entrées', () => {
  const human = generateWorld(42091).humans[0]
  const notes = Array.from({ length: 14 }, (_, i) => `A exploré la clairière du jour ${i + 1}.`)
  for (const note of notes) logHuman(human, note)
  assert.equal(human.logs.length, 10)
  assert.deepEqual(new Set(human.logs), new Set(notes.slice(-10)))
})

test('deux parents savants donnent naissance à un enfant ignorant', () => {
  const { world, teacher, learner } = encounter()
  for (const parent of [teacher, learner]) {
    parent.knowledge.predator = { value: -1, confidence: 1 }
    parent.restKnowledge = { value: 0.9, confidence: 1 }
    remember(parent, { kind: 'danger', x: parent.x, y: parent.y, timestamp: 0, strength: 1 })
    logHuman(parent, 'A aperçu un loup.')
  }
  requestMeeting(world, teacher, learner)
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  resolveHumanBirths(world, () => 0.5, world.elapsedSeconds + TICK_SECONDS)
  const child = world.humans.find(human => human.parentIds?.includes(teacher.id))
  assert.ok(child)
  assert.ok(child.parentIds?.includes(learner.id))
  for (const entry of Object.values(child.knowledge)) {
    assert.deepEqual(entry, { value: 0, confidence: 0 })
  }
  assert.equal(child.restKnowledge?.confidence ?? 0, 0)
  assert.deepEqual(child.spatialMemory, [])
  assert.deepEqual(child.logs, [])
})
