import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { considerPrayer, frenchWords, normalizeWord, personalWordLimit, understandsWord, wordbookLimit } from '../src/engine/language'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision } from '../src/engine/systems/interactionSystem'
import { drawRevelationHalo } from '../src/renderer/entityIllustration'
import { isValidWorld } from '../src/storage/validateWorld'
import type { Human, World } from '../src/types/simulation'

const still: AgentBrain = { decide: () => ({ type: 'idle' }), learn: prior => ({ ...prior }) }
function village(): World {
  const people = ['Ayo', 'Ena', 'Joa'].map((name, i) => createFounder('human-' + (i + 1), name, { x: 4.5 + i, y: 4.5 }, () => 0.5))
  for (const person of people) person.dna.sociability = 1
  return {
    width: 14, height: 12, seed: 11, elapsedSeconds: 0, randomState: 1,
    tiles: Array.from({ length: 14 * 12 }, (_, i) => ({ biome: 'grass',
      island: i === 0 ? 'northwest' : i === 167 ? 'southeast' : 'main', elevation: 0.4 })),
    islands: [{ id: 'main', name: 'Clairière', x: 7, y: 6 }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: 13.5, y: 11.5 }], humans: people, animals: [], resources: [],
    nextHumanId: 4, maxGeneration: 1,
  }
}
function eat(world: World, human: Human) {
  human.hunger = 70
  const shrub = { id: 'fruit-' + world.resources.length, kind: 'berry_safe' as const, regrowthRemaining: 0, x: human.x, y: human.y }
  world.resources.push(shrub)
  applyDecision(world, human, { type: 'interact', targetId: shrub.id }, still, () => 0.4)
}

test('des essais indépendants font naître des variantes et l’audition associe le mot à une scène locale', () => {
  const world = village(), [first, listener, distant] = world.humans
  Object.assign(distant, { x: 12.5, y: 8.5 })
  eat(world, first)
  eat(world, distant)
  const word = first.language!.words[0]
  assert.equal(word.concept, 'food')
  assert.equal(word.source, 'invented')
  assert.notEqual(distant.language!.words[0].word, word.word)
  assert.equal(listener.language, undefined)
  assert.ok(first.logs.some(line => line.includes(word.word) && line.includes('en mangeant')))
  listener.activity = 'sleeping'
  transmitCulture(world, () => 0.5)
  assert.equal(listener.language, undefined)
  listener.activity = 'idle'
  // The learner missed the first demonstration.
  world.elapsedSeconds = 10
  transmitCulture(world, () => 0.5)
  assert.equal(listener.language, undefined)
  world.elapsedSeconds += 5
  eat(world, first)
  world.elapsedSeconds++
  transmitCulture(world, () => 0.5)
  const heard = listener.language as Human['language']
  assert.ok(heard)
  assert.ok(heard.words.some(entry => entry.word === word.word && entry.source === 'heard' && entry.confidence < word.confidence))
  assert.equal(understandsWord(world, word.concept, word.word), false)
  const engine = new SimulationEngine(world, still)
  assert.equal(engine.usePower({ power: 'interpret_word', humanId: first.id, word: word.word, concept: 'pain' }).ok, false)
  assert.equal(understandsWord(world, word.concept, word.word), false)
  assert.ok(engine.usePower({ power: 'interpret_word', humanId: first.id, word: word.word, concept: 'food' }).ok)
  assert.ok(understandsWord(world, heard.words[0].concept, heard.words[0].word))
})

test('la prière naît du besoin, de la conviction et des mots vécus, puis une réponse reconnue la clôt', () => {
  const world = village(), [pupil] = world.humans
  world.humans = [pupil]
  const engine = new SimulationEngine(world, still)
  const before = structuredClone(pupil)
  engine.setSpeed(0)
  assert.ok(engine.usePower({ power: 'teach_word', humanId: pupil.id, concept: 'rest', word: 'Dó-ma' }).ok)
  assert.equal(pupil.language?.words[0].word, 'dó-ma')
  assert.ok(engine.usePower({ power: 'teach_word', humanId: pupil.id, concept: 'water' }).ok)
  assert.deepEqual(pupil.knowledge, before.knowledge)
  assert.deepEqual(pupil.restKnowledge, before.restKnowledge)
  assert.equal(pupil.neuralMemory, undefined)
  assert.equal(pupil.belief, undefined)
  considerPrayer(world, pupil)
  assert.equal(pupil.language?.prayer, undefined)
  eat(world, pupil)
  assert.ok(engine.usePower({ power: 'teach', humanId: pupil.id, kind: 'predator' }).ok)
  const belief = structuredClone(pupil.belief)
  Object.assign(pupil, { hunger: 15, thirst: 15, health: 100, energy: 90 })
  considerPrayer(world, pupil)
  assert.equal(pupil.language?.prayer, undefined)
  pupil.hunger = 90
  engine.setSpeed(1)
  for (let i = 0; i < 80 && !pupil.language?.prayer; i++) engine.advance(1)
  const prayer = (pupil.language as Human['language'])?.prayer
  assert.ok(prayer && prayer.concept === 'food')
  assert.equal(prayer.understood, false)
  assert.ok(world.journal?.some(line => line.prayer && line.humanId === pupil.id && line.message.includes(prayer.word)))
  const right = { power: 'answer_prayer', humanId: pupil.id, prayerAt: prayer.at, word: 'dó-ma' } as const
  assert.equal(engine.usePower({ ...right, prayerAt: prayer.at + 1 }).ok, false)
  assert.equal(engine.usePower({ ...right, word: 'oublié' }).ok, false)
  const hunger = pupil.hunger, energy = pupil.energy
  assert.ok(engine.usePower(right).ok)
  assert.equal(prayer.reply, 'dó-ma')
  assert.equal(engine.usePower(right).ok, false)
  assert.deepEqual([pupil.hunger, pupil.energy, pupil.belief], [hunger, energy, belief])
  assert.ok(isValidWorld(structuredClone(world)))
})

test('enseigner un mot déclenche le halo direct sans créer de croyance ni marquer les auditeurs', () => {
  const world = village(), [first, listener] = world.humans
  const engine = new SimulationEngine(world, still)
  const result = engine.usePower({ power: 'teach_word', humanId: first.id, concept: 'person' })
  assert.deepEqual(result.event, { kind: 'teaching', humanId: first.id, from: { x: first.x, y: first.y } })
  transmitCulture(world, () => 0)
  assert.equal(first.belief, undefined)
  assert.equal(listener.belief, undefined)
  assert.ok(listener.language?.words.some(word => word.word === 'personne'))
  assert.equal(listener.language?.taughtByPlayer, undefined)
  first.language!.words = []
  const marked: number[] = []
  const ink = { beginPath() {}, ellipse(x: number) { marked.push(x) }, stroke() {}, strokeStyle: '', lineWidth: 0 }
  for (const person of structuredClone(world.humans)) drawRevelationHalo(ink, person, 1, 1)
  assert.deepEqual(marked, [first.x])
})

test('les dictionnaires, réponses et sauvegardes rejettent les formes invalides', () => {
  const world = village(), [pupil] = world.humans
  const engine = new SimulationEngine(world)
  assert.equal(normalizeWord(" L'EAU "), 'l’eau')
  for (const word of ['eau salée', '<img>', 'a'.repeat(21), '']) {
    assert.equal(engine.usePower({ power: 'teach_word', humanId: pupil.id, concept: 'water', word }).ok, false)
  }
  assert.equal(pupil.language, undefined)
  for (const letter of 'abcdefghijklmnop') {
    assert.ok(engine.usePower({ power: 'teach_word', humanId: pupil.id, concept: 'water', word: 'ra' + letter }).ok)
  }
  const speech = pupil.language as Human['language']
  assert.ok(speech)
  assert.equal(speech.words.length, personalWordLimit)
  const known = speech.words[0]
  assert.equal(engine.usePower({ power: 'teach_word', humanId: pupil.id, concept: 'rest', word: known.word }).ok, false)
  assert.ok(isValidWorld(world))
  const damaged = structuredClone(world)
  damaged.humans[0].language!.words[0].word = '<br>'
  assert.equal(isValidWorld(damaged), false)
  damaged.humans[0].language = { words: [], prayer: { at: 90, word: 'eau', concept: 'water', understood: true } }
  assert.equal(isValidWorld(damaged), false)
  assert.ok(isValidWorld(village()))
})

test('les cinq mots français forment une seule leçon atomique, même pour un vocabulaire personnel plein', () => {
  const world = village(), [pupil] = world.humans
  const engine = new SimulationEngine(world, still)
  engine.setSpeed(0)
  const humanId = pupil.id
  assert.ok(engine.usePower({ power: 'teach_word', humanId, concept: 'pain', word: 'douleur' }).ok)
  for (const letter of 'abcdefghijk') engine.usePower({ power: 'teach_word', humanId, concept: 'person', word: 'ro' + letter })
  const before = world.journal!.length
  let halos = 0
  engine.subscribeEvents(event => { if (event.kind === 'teaching') halos++ })
  assert.ok(engine.usePower({ power: 'teach_french', humanId }).ok)
  assert.equal(halos, 1)
  assert.equal(world.journal!.length, before + 1)
  assert.equal(pupil.language?.words.length, personalWordLimit)
  for (const word of Object.values(frenchWords)) {
    assert.ok(pupil.language?.words.some(known => known.word === word && known.confidence === 1))
    assert.ok(pupil.logs.at(-1)?.includes(word))
  }
  assert.equal(pupil.belief, undefined)

  const conflicted = village(), other = new SimulationEngine(conflicted, still)
  assert.ok(other.usePower({ power: 'teach_word', humanId, concept: 'rest', word: 'personne' }).ok)
  const snapshot = structuredClone(conflicted)
  assert.equal(other.usePower({ power: 'teach_french', humanId }).ok, false)
  assert.deepEqual(conflicted, snapshot)
  const crowded = village(), last = new SimulationEngine(crowded, still)
  crowded.wordbook = Array.from({ length: wordbookLimit - 2 }, (_, i) => ({
    word: 'ka' + String.fromCharCode(97 + Math.floor(i / 26), 97 + i % 26), concept: 'water',
  }))
  const full = structuredClone(crowded)
  assert.equal(last.usePower({ power: 'teach_french', humanId }).ok, false)
  assert.deepEqual(crowded, full)
})
