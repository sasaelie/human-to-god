import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain, AgentDecision } from '../src/engine/brain/AgentBrain'
import { projectHints, recordProject, settleProject, validProjectMemory } from '../src/engine/brain/projectMemory'
import { settleSleep } from '../src/engine/brain/sleepLearning'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import type { ProjectPair } from '../src/engine/illumination/projectObservation'
import { rememberTerrain } from '../src/engine/illumination/explorationMemory'
import { generateWorld } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { isValidWorld } from '../src/storage/validateWorld'

const pair: ProjectPair = [{ pursuit: 'workshop', action: 'move' }, { pursuit: 'survey', action: 'move' }]
const move = { type: 'move', reason: 'explore', direction: { x: 1, y: 0 } } as const
const alternative: ProjectPair = [{ pursuit: 'workshop', action: 'craftImplement' }, { pursuit: 'hut', action: 'buildHut' }]

function setup() {
  const world = generateWorld(2401)
  const person = world.humans[0]
  new SimulationEngine(world).usePower({ power: 'illuminate', humanId: person.id })
  const wood = depositMaterial(world, 'branch', person)!
  wood.location = { kind: 'carried', humanId: person.id }
  const craft = { type: 'craftImplement', kind: 'huntingStaff', targetId: wood.id } as const
  return { world, person, craft, wood }
}

test('la mémoire distingue le premier déplacement, le véritable outil et une action refusée au même instant', () => {
  for (const available of [true, false]) {
    const { world, person, wood, craft } = setup()
    const brain: AgentBrain = {
      learn: previous => ({ ...previous }),
      decide(view, _random, report) {
        if (view.id !== person.id) return { type: 'idle' }
        if (view.time === 0) {
          report?.({ pursuit: 'workshop', comparison: pair, thought: 'Je recherche du bois.' })
          return { ...move, direction: view.walkableDirections[0] ?? move.direction }
        }
        if (view.time === 1) {
          report?.({ pursuit: 'workshop', thought: 'Je façonne un outil.' })
          return available ? craft : { ...craft, targetId: 'absent' }
        }
        return { type: 'idle' }
      },
    }
    const engine = new SimulationEngine(world, brain)
    engine.advance(0.5)
    assert.ok(isValidWorld(world))
    assert.equal(person.projectMemory?.lessons.length, 0)
    const copy = new SimulationEngine(structuredClone(world), brain, engine.clock)
    for (const game of [engine, copy]) game.advance(1.05)
    assert.deepEqual(copy.world, world)
    const memory = person.projectMemory!
    assert.equal(memory.episodes.length, 1)
    assert.equal(memory.episodes[0].first, 'progress')
    assert.equal(memory.episodes[0].result, available ? 'completed' : 'setback')
    assert.equal(memory.lessons.length, 1)
    assert.equal(memory.lessons[0].attempts, 1)
    assert.equal(memory.lessons[0].value > 0, available)
    assert.equal(wood.implement?.kind, available ? 'huntingStaff' : undefined)
    assert.ok(isValidWorld(world))
  }
})

test('interrompre une marche pour fuir une attaque ne punit ni ne récompense le chantier', () => {
  const { world, person } = setup()
  const view = perceive(world, person)
  person.lastAction = { at: 0, kind: 'move', state: 'walking', direction: move.direction, position: person, distance: 0 }
  recordProject(person, view, move, { pursuit: 'workshop', comparison: pair, thought: 'Je marche.' })
  person.lastAction.distance = 1
  person.health -= 25
  settleProject(person, 1)
  recordProject(person, { ...view, time: 1 }, { type: 'idle' }, { interrupted: true, thought: 'Je me protège.' })
  const memory = person.projectMemory!
  assert.equal(memory.episodes[0].first, 'progress')
  assert.equal(memory.episodes[0].result, 'interrupted')
  assert.equal(memory.lessons[0].value, 0)
  assert.ok(validProjectMemory(memory, 1))
})

test('la marche en prospection ne compte comme découverte que si le terrain observé change', () => {
  for (const discovered of [true, false]) {
    const { world, person } = setup()
    const view = perceive(world, person)
    const chart = rememberTerrain(view)!
    person.lastAction = { at: 0, kind: 'move', state: 'walking', direction: move.direction, position: person, distance: 0 }
    recordProject(person, view, move, { pursuit: 'survey', comparison: [pair[1], pair[0]], thought: 'Je prospecte.' })
    person.lastAction.distance = 0.5
    const navigation = { ...view.navigation!, left: view.navigation!.left + Number(discovered) }
    const next = { ...view, navigation, time: 1, illuminationMind: { terrain: chart } }
    settleProject(person, 1, next)
    recordProject(person, next, { type: 'idle' })
    assert.equal(person.projectMemory?.lessons[0].last, discovered ? 'progress' : 'interrupted')
    assert.equal(person.projectMemory!.lessons[0].value > 0, discovered)
  }
})

test('seul le sommeil effectif revoit le choix personnel du modèle et aucun essai fictif ne s’ajoute', () => {
  const { world, person, craft } = setup()
  const view = perceive(world, person), brain = new NeuralLearningBrain()
  applyDecision(world, person, craft, brain, () => 0.5)
  recordProject(person, view, craft, { pursuit: 'workshop', comparison: alternative, thought: 'Je prends la branche.',
    strategic: { local: 'hut', requestedAt: 0 } })
  const memory = person.projectMemory!
  const lesson = memory.lessons[0], episode = memory.episodes[0]
  assert.equal(episode.source, 'smol')
  assert.equal(episode.local, 'hut')
  assert.equal(lesson.last, 'completed')
  assert.equal(lesson.value, 0.4)
  const hints = projectHints(person, pair)
  assert.equal(hints.length, 1)
  hints[0].value = -1
  assert.deepEqual(projectHints(world.humans[1], pair), [])
  assert.deepEqual(projectHints(person, [pair[1], alternative[1]]), [])
  person.activity = 'sleeping'
  person.restStartEnergy = person.energy
  const rest = (from: number, to: number) => {
    for (let i = from; i < to; i++) settleSleep(person, i, i + 1, brain, true)
  }
  rest(1, 3)
  assert.equal(lesson.value, 0.4)
  person.health -= 1
  rest(3, 6)
  assert.equal(lesson.reviewed, false)
  rest(6, 8)
  assert.equal(episode.reviewedAt, 7)
  assert.equal(lesson.value, 0.52)
  assert.equal(projectHints(person, pair)[0].reviewed, true)
  person.activity = 'idle'
  rest(8, 9)
  person.activity = 'sleeping'
  rest(9, 25)
  assert.equal(lesson.value, 0.52)
  assert.equal(lesson.attempts, 1)
  assert.equal(episode.at, 0)
  assert.ok(validProjectMemory(memory, 25))
  assert.ok(!validProjectMemory({ ...memory, lessons: [lesson, lesson] }, 25))
  assert.ok(!validProjectMemory({ ...memory, lessons: [{ ...lesson, value: NaN }] }, 25))
  assert.ok(!validProjectMemory({ ...memory, episodes: [{ ...episode, reviewedAt: 99 }] }, 25))
})

test('un résultat sans rapport avec le geste reste inconnu et les bilans sont bornés et individuels', () => {
  const { world, person, craft } = setup()
  const view = perceive(world, person)
  for (let i = 0; i < 16; i++) {
    person.lastAction = { at: i, kind: 'work', action: 'craftImplement', targetId: 'autre', state: 'performed', effect: 'equipped' }
    recordProject(person, { ...view, time: i }, craft, { pursuit: 'workshop', comparison: alternative, thought: 'Mon outil.' })
  }
  const memory = person.projectMemory!
  assert.equal(memory.episodes.length, 8)
  assert.equal(memory.episodes[0].at, 8)
  assert.equal(memory.lessons[0].value, 0)
  assert.equal(memory.lessons[0].last, 'unconfirmed')
  assert.equal(memory.lessons[0].attempts, 16)
  assert.ok(validProjectMemory(memory, 15))
  assert.ok(!validProjectMemory({ ...memory, episodes: memory.episodes.concat(memory.episodes[0]) }, 15))
  const other = world.humans[1]
  const decision: AgentDecision = { type: 'idle' }
  recordProject(other, view, decision, { pursuit: 'workshop', comparison: alternative, thought: 'Une autre personne.' })
  assert.equal(other.projectMemory, undefined)
})
