import { requestMeeting } from './courtshipFixture'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { climateAt, HEAT_ALERT_C, SEASON_SECONDS } from '../src/engine/climate'
import { PHYSIOLOGY, TICK_SECONDS } from '../src/engine/constants'
import { journalNewborn, recordIslandEvent } from '../src/engine/islandJournal'
import { generateWorld } from '../src/engine/mapGenerator'
import { isValidWorld } from '../src/storage/validateWorld'
import { applyDecision } from '../src/engine/systems/interactionSystem'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'

test('le premier franchissement d’une forte chaleur est journalisé une fois pendant l’épisode', () => {
  const world = generateWorld(91)
  // Find a real upward crossing on the journal's half-second sampling grid, then play only that episode.
  let previous = climateAt(world.seed, SEASON_SECONDS - 0.5).temperature
  let crossing: number | undefined
  for (let at = SEASON_SECONDS; at < 2 * SEASON_SECONDS; at += 0.5) {
    const temperature = climateAt(world.seed, at).temperature
    if (previous < HEAT_ALERT_C && temperature >= HEAT_ALERT_C) { crossing = at; break }
    previous = temperature
  }
  assert.ok(crossing !== undefined)
  world.elapsedSeconds = crossing - 0.5
  const engine = new SimulationEngine(world)
  engine.advance(1.5)
  assert.equal(world.journal?.filter(entry => entry.category === 'nature' && entry.message.startsWith('Forte chaleur')).length, 1)
})

test('le journal se crée sur une ancienne partie, borne son historique et utilise le temps simulé', () => {
  const world = generateWorld(32)
  delete world.journal
  for (let i = 0; i < 145; i++) {
    world.elapsedSeconds = i * 0.5
    recordIslandEvent(world, 'nature', `Observation ${i}.`)
  }
  const journal = world.journal ?? []
  assert.equal(journal.length, 120)
  assert.deepEqual(journal[0], { at: 12.5, category: 'nature', message: 'Observation 25.' })
  assert.deepEqual(journal.at(-1), { at: 72, category: 'nature', message: 'Observation 144.' })
})

test('une baie toxique laisse une trace sans écouteur ni doublon entre deux blessures rapprochées', () => {
  const world = generateWorld(124)
  const human = world.humans[0]
  const berry = world.resources.find(plant => plant.kind === 'berry_toxic')
  assert.ok(berry)
  human.x = berry.x
  human.y = berry.y
  const brain = new LocalLearningBrain()
  const taste = () => applyDecision(world, human, { type: 'interact', targetId: berry.id }, brain, () => 0)
  taste()
  recordIslandEvent(world, 'divine', 'La pluie a été appelée.')
  world.elapsedSeconds += 2
  berry.regrowthRemaining = 0
  taste()
  const injuries = world.journal?.filter(entry => entry.humanId === human.id && /baie pourpre.*30/u.test(entry.message))
  assert.equal(injuries?.length, 1)
  assert.equal(injuries[0].category, 'human')
  assert.ok(injuries[0].message.startsWith(human.name))
  human.name = 'Autre nom'
  assert.ok(!injuries[0].message.includes(human.name))
})

test('la transmission privilégie la technique la mieux étayée et laisse chaque objet à son propriétaire', () => {
  const world = generateWorld(42091)
  world.humans.length = 2
  const [donor, recipient] = world.humans
  recipient.x = donor.x
  recipient.y = donor.y
  donor.craftKnowledge = { value: 0.8, confidence: 0.8 }
  donor.basket = { berry: 'berry_safe' }
  donor.guardKnowledge = { value: 0.7, confidence: 1 }
  donor.barkGuard = true
  donor.dna.sociability = 1
  transmitCulture(world, () => 0)
  const guardNote = world.journal?.at(-1)
  assert.equal(guardNote?.humanId, recipient.id)
  assert.ok(guardNote.message.includes(recipient.name) && guardNote.message.includes(donor.name) && guardNote.message.includes('écorce'))
  assert.deepEqual(recipient.guardKnowledge, { value: 0.7, confidence: 0.9 })
  assert.notEqual(recipient.guardKnowledge, donor.guardKnowledge)
  assert.equal(recipient.craftKnowledge?.confidence ?? 0, 0)
  assert.ok(!recipient.barkGuard)
  assert.equal(donor.barkGuard, true)
  world.elapsedSeconds += 6
  transmitCulture(world, () => 0)
  const note = world.journal?.at(-1)
  assert.equal(note?.humanId, recipient.id)
  assert.ok(note.message.includes(recipient.name) && note.message.includes(donor.name) && note.message.includes('vannerie'))
  assert.deepEqual(recipient.craftKnowledge, { value: 0.8, confidence: 0.8 * 0.9 })
  assert.notEqual(recipient.craftKnowledge, donor.craftKnowledge)
  assert.equal(recipient.basket, undefined)
})

test('les naissances et les décès conservent le nom et l’identité de la personne concernée', () => {
  const world = generateWorld(42091)
  world.humans.length = 2
  const [first, second] = world.humans
  second.x = first.x
  second.y = first.y
  requestMeeting(world, first, second)
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  resolveHumanBirths(world, () => 0.5, world.elapsedSeconds + TICK_SECONDS)
  const child = world.humans[2]
  assert.ok(child)
  const birth = world.journal?.at(-1)
  assert.equal(birth?.humanId, child.id)
  assert.equal(birth.newbornId, child.id)
  assert.ok([child.name, first.name, second.name].every(name => birth.message.includes(name)))
  first.age = PHYSIOLOGY.maxAge
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  const death = world.journal?.at(-1)
  assert.equal(death?.humanId, first.id)
  assert.ok(death.message.includes(first.name) && death.message.includes('vieillesse'))
  assert.equal(world.humans.some(human => human.id === death.humanId), false)
})

test('les anciennes naissances restent consultables après reprise, sans confondre les décès et les naissances', () => {
  const message = 'Lapin n°2 et Lapin n°8 ont eu un petit, Lapin n°21 (génération 2).'
  assert.equal(journalNewborn({ at: 2, category: 'nature', message }), 'animal-21')
  assert.equal(journalNewborn({ at: 2, category: 'divine', message }), undefined)
  assert.equal(journalNewborn({ at: 3, category: 'human', humanId: 'human-4',
    message: 'Ayo et Kael ont eu un enfant, Enó (génération 2).' }), 'human-4')
  assert.equal(journalNewborn({ at: 4, category: 'human', humanId: 'human-4',
    message: 'Enó a succombé.' }), undefined)
})

test('la mort archive les décisions prises en conservant la cause physique et les anciennes archives', () => {
  const world = generateWorld(412)
  const engine = new SimulationEngine(world)
  const human = world.humans[0]
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  const history = ['Je rejoins la rivière.', 'Je contourne le loup.']
  human.illuminationMind = { ...human.illuminationMind, thought: history.at(-1), history }
  assert.ok(engine.usePower({ power: 'smite', point: human, targetId: human.id, radius: 1 }).ok)
  const death = world.familyArchive?.find(person => person.id === human.id)?.death
  assert.ok(death)
  assert.equal(death.cause, 'sous la foudre')
  assert.deepEqual(death.decisions, history)
  history.length = 0
  assert.equal(death.decisions?.length, 2)
  assert.equal(isValidWorld(world), true)
  assert.equal(Reflect.set(death, 'decisions', []), false)
  assert.equal(Reflect.set(death.decisions!, '0', 'Décision modifiée.'), false)
  const imported = structuredClone(world)
  const importedDeath = imported.familyArchive?.find(person => person.id === human.id)?.death
  assert.ok(importedDeath)
  assert.equal(Reflect.set(importedDeath, 'decisions', Array<string>(7).fill('Décision.')), true)
  assert.equal(isValidWorld(imported), false)
  assert.equal(Reflect.deleteProperty(importedDeath, 'decisions'), true)
  assert.equal(isValidWorld(imported), true)
})
