import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { projectHints, recordProject, reviewProject, validProjectMemory } from '../src/engine/brain/projectMemory'
import { pursuits } from '../src/engine/illumination/mind'
import { projectCase, type ProjectMemoryHint, type ProjectPair, type ProjectQuestion } from '../src/engine/illumination/projectObservation'
import type { StrategyPort } from '../src/engine/illumination/strategy'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { measureQuestion, maxQuestionBytes, type ResponseMessage } from '../src/lab/messages'
import { SmolPilot } from '../src/lab/pilot'

const options: ProjectPair = [
  { pursuit: 'workshop', action: 'move', seconds: 4.1 }, { pursuit: 'hut', action: 'move', seconds: 7.3 },
]
const basics: ProjectQuestion = { health: 90, energy: 83, hunger: 23, thirst: 34, thermal: -30,
  food: 'seen', water: 'remembered', options }

function setup() {
  const engine = new SimulationEngine(generateWorld(2403))
  const human = engine.world.humans[0]
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { engine, human, view: perceive(engine.world, human) }
}

test('100 000 arbitrages et révisions conservent huit décisions et une synthèse par projet, sans historique imbriqué', t => {
  const { human, view } = setup()
  const extra = { history: ['privé'], coordinates: [12, 14] }
  const offer = { ...options[0], ...extra }
  const pair: ProjectPair = [offer, options[1]]
  const { question } = projectCase(view, pair)
  assert.ok(!JSON.stringify(question).includes('privé'))
  const snapshots = new Set([100, 1_000, 10_000, 100_000])
  for (let i = 1; i <= 100_000; i++) {
    const time = i * 10
    const pursuit = pursuits[i % pursuits.length]
    const strategic = { local: options[0].pursuit, requestedAt: time - 1, ...extra }
    // Exercise bookkeeping directly. The worker does not need to run 100 000 inferences.
    const action = { type: 'craftImplement', kind: 'huntingStaff', targetId: 'wood' } as const
    human.lastAction = { at: time, kind: 'work', action: action.type, targetId: action.targetId,
      state: 'refused', reason: 'exhausted' }
    recordProject(human, { ...view, time }, action, { pursuit, strategic, thought: 'Essai.' })
    reviewProject(human, time, time + 3)
    if (!snapshots.has(i)) continue
    const memory = human.projectMemory!
    assert.ok(validProjectMemory(memory, time + 3))
    assert.equal(memory.episodes.length, 8)
    assert.equal(memory.episodes[0].at, time - 70)
    assert.equal(memory.lessons.length, 9)
    assert.equal(memory.lessons.reduce((sum, lesson) => sum + lesson.attempts, 0), i)
    const json = JSON.stringify(memory)
    assert.ok(!json.includes('privé'))
    const bytes = Buffer.byteLength(json)
    assert.ok(bytes < 8192)
    const memories = projectHints(human, options)
    assert.equal(memories.length, 2)
    const size = measureQuestion({ ...question, memories })
    assert.ok(size && size <= maxQuestionBytes)
    t.diagnostic(i + ' arbitrages · mémoire des projets ' + bytes + ' octets · question ' + size + ' octets')
  }
})

test('le plafond mesure les octets UTF-8 et exclut une troisième leçon ou une structure récursive', () => {
  const hint: ProjectMemoryHint = { pursuit: 'hut', last: 'progress', attempts: 1000, value: 0.3, reviewed: true }
  assert.equal(measureQuestion({ ...basics, memories: [hint, hint, hint] }), undefined)
  const future = { ...basics, notes: '' }
  const space = maxQuestionBytes - Buffer.byteLength(JSON.stringify(future))
  future.notes = 'a'.repeat(space)
  assert.equal(measureQuestion(future), maxQuestionBytes)
  future.notes = 'é'.repeat(space)
  assert.equal(measureQuestion(future), undefined)
  const cycle: ProjectQuestion & { previous?: ProjectQuestion } = { ...basics }
  cycle.previous = cycle
  assert.equal(measureQuestion(cycle), undefined)
})

test('un dépassement arrête le pilote avant envoi et le prochain démarrage ne conserve aucune mesure', t => {
  const { engine, human } = setup()
  let strategy: StrategyPort | undefined
  let receive: ((message: ResponseMessage) => void) | undefined
  let sent = 0, closed = 0
  engine.connectStrategy = (_id, port) => {
    strategy = port
    return () => { strategy = undefined }
  }
  const pilot = new SmolPilot(engine, next => {
    receive = next
    return { send: message => { if (message.type === 'evaluate') sent++ }, terminate: () => { closed++ } }
  })
  t.after(() => pilot.stop())
  const start = () => {
    pilot.start(human.id)
    receive?.({ type: 'ready' })
  }
  start()
  const ask = (question: ProjectQuestion) => strategy?.request({ id: human.id, at: 0, selected: 'hut', question }, () => undefined)
  const large = { ...basics, diagnostic: 'x'.repeat(160) }
  assert.ok(ask(large))
  receive?.({ type: 'scores', serial: 1, scores: [1, 0] })
  assert.ok(ask(basics))
  receive?.({ type: 'scores', serial: 2, scores: [0, 1] })
  assert.equal(pilot.snapshot().peakQuestionBytes, measureQuestion(large))
  const oversized = { ...large, diagnostic: 'x'.repeat(maxQuestionBytes) }
  assert.equal(ask(oversized), false)
  assert.equal(pilot.snapshot().error, 'question')
  assert.equal(sent, 2)
  assert.equal(closed, 1)
  assert.equal(strategy, undefined)
  assert.equal(human.projectMemory, undefined)
  start()
  assert.equal(pilot.snapshot().peakQuestionBytes, 0)
  assert.equal(pilot.snapshot().latest, undefined)
})
