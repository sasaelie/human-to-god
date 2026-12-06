import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { describeThought } from '../src/engine/brain/describeThought'
import { recordLocationSightings } from '../src/engine/brain/resourceSightings'
import { TICK_SECONDS } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial, materialReach } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

const start = { x: 7.5, y: 7.5 }
const material = { x: 10.5, y: 8.5 }
const exploit = () => 0.99

function clearing() {
  const person = createFounder('human-1', 'Ayla', start, () => 0.5)
  Object.assign(person, { hunger: 0, thirst: 0, energy: 100 })
  Object.assign(person.dna, { curiosity: 1, speed: 1 })
  const width = 20
  const world: World = { width, height: width, seed: 1, randomState: 99, elapsedSeconds: 0, maxGeneration: 1,
    nextHumanId: 2, humans: [person], resources: [], animals: [], objects: [], weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Clairière', ...start }],
    tiles: Array.from({ length: width ** 2 }, () => ({ island: 'main', biome: 'grass', elevation: 0.3 })) }
  return { world, person }
}

test('un même motif mène au geste local sur un minéral au sol et une peau encore attachée', () => {
  for (const kind of ['mineral', 'hide'] as const) {
    const { world, person } = clearing()
    const piece = kind === 'mineral' ? depositMaterial(world, kind, material) : undefined
    if (kind === 'mineral') assert.ok(piece)
    if (kind === 'hide') world.remains = [{ ...material, sourceId: 'animal-1', species: 'deer', decay: 0 }]
    const brain = new NeuralLearningBrain()
    const first = perceive(world, person)
    const sight = first.visibleResources?.find(site => site.family === 'material' && site.kind === kind)
    assert.ok(sight && !sight.inReach)
    assert.equal(first.materialOptions?.some(action => action.material === kind), false)
    const follows = brain.decide(first, exploit)
    assert.ok(follows.type === 'move' && follows.reason === 'examineMaterial' && follows.materialSite?.kind === kind)
    assert.match(describeThought(first, follows), /examiner/u)
    assert.equal(person.materialKnowledge, undefined)
    const engine = new SimulationEngine(world)
    for (let tick = 0; tick < 240 && !world.humans[0].materialKnowledge?.length; tick++) engine.advance(TICK_SECONDS)
    const practice = world.humans[0].materialKnowledge?.find(entry => entry.material === kind && entry.source === 'experience')
    assert.equal(practice?.gesture, kind === 'mineral' ? 'take' : 'detach')
    assert.ok(Math.hypot(person.x - material.x, person.y - material.y) <= materialReach)
    assert.ok(world.objects?.some(object => object.parts.some(part => part.kind === kind) &&
      object.location.kind === 'carried' && object.location.humanId === person.id))
    if (kind === 'hide') assert.equal(world.remains?.[0].hideTaken, true)
    assert.equal(person.hide, undefined, 'prélever ne révèle pas comment employer la matière')
  }
})

test('une position mémorisée ne permet aucun geste si l’objet a été déplacé', () => {
  const { world, person } = clearing()
  const formerSite = { x: 10, y: 7.5 }
  const piece = depositMaterial(world, 'clay', formerSite)
  assert.ok(piece)
  const engine = new SimulationEngine(world)
  engine.advance(TICK_SECONDS)
  assert.ok(person.locationSightings?.some(place => place.family === 'material' && place.kind === 'clay'))
  world.objects = []
  const brain = new NeuralLearningBrain()
  const revisit = brain.decide(perceive(world, person), exploit)
  assert.ok(revisit.type === 'move' && revisit.reason === 'examineMaterial' && revisit.materialSite?.recalled)
  applyDecision(world, person, revisit, brain, exploit)
  for (let tick = 0; tick < 120; tick++) engine.advance(TICK_SECONDS)
  assert.equal(person.materialKnowledge?.some(entry => entry.material === 'clay'), undefined)
  assert.equal(world.objects.length, 0)
  assert.ok(person.locationSightings?.some(place => place.family === 'material' && place.id === piece.parts[0].id &&
    place.checkedEmptyAt !== undefined))
  const view = perceive(world, person)
  const thought = brain.decide(view, exploit)
  assert.ok(thought.type !== 'move' || thought.reason !== 'examineMaterial' || thought.materialSite?.kind !== 'clay')
})

test('le déplacement d’examen et le geste refusent une matière derrière un chenal fermé', () => {
  const { world, person } = clearing()
  const piece = depositMaterial(world, 'bone', material)
  assert.ok(piece)
  const brain = new NeuralLearningBrain()
  const first = brain.decide(perceive(world, person), exploit)
  assert.ok(first.type === 'move' && first.reason === 'examineMaterial')
  world.tiles = world.tiles.map((tile, cell) => cell % world.width === 8 ? { biome: 'deep_water', elevation: -1, island: null } : tile)
  applyDecision(world, person, first, brain, exploit)
  assert.equal(person.moveDirection, undefined)
  applyDecision(world, person, { type: 'manipulate', action: { gesture: 'take', targetId: piece.id } }, brain, exploit)
  assert.equal(piece.location.kind, 'ground')
  assert.equal(person.materialKnowledge, undefined)
  const view = perceive(world, person)
  assert.ok(view.visibleResources?.some(site => site.id === piece.parts[0].id && site.directPathBlocked))
  const decision = brain.decide(view, exploit)
  assert.ok(decision.type !== 'move' || decision.reason !== 'examineMaterial')
})

test('une matière visible à dix cases peut orienter un premier déplacement local', () => {
  const { world, person } = clearing()
  Object.assign(person.dna, { curiosity: 0.5, speed: 0.6 })
  const piece = depositMaterial(world, 'branch', { x: 17.5, y: 7.5 })
  assert.ok(piece)
  const brain = new NeuralLearningBrain(), view = perceive(world, person)
  const first = brain.decide(view, exploit)
  assert.ok(first.type === 'move' && first.reason === 'examineMaterial' && first.waypoint)
  assert.ok(first.waypoint.x > start.x && Math.hypot(first.waypoint.x - start.x, first.waypoint.y - start.y) <= 4)
  applyDecision(world, person, first, brain, exploit)
  assert.equal(person.lastAction?.kind, 'move')
  assert.ok(person.moveWaypoint && person.moveWaypoint.x === first.waypoint.x)
  assert.equal(piece.location.kind, 'ground')
  assert.equal(person.materialKnowledge, undefined)
})

test('une prise récente n’entraîne pas une dépose immédiate suivie d’une reprise du même objet', () => {
  const { world, person } = clearing()
  const piece = depositMaterial(world, 'stone', start)
  assert.ok(piece)
  const brain = new NeuralLearningBrain()
  const before = perceive(world, person)
  applyDecision(world, person, { type: 'manipulate', action: { gesture: 'take', targetId: piece.id } }, brain, exploit)
  recordLocationSightings(person, before)
  const decision = brain.decide(perceive(world, person), () => 0)
  assert.ok(decision.type !== 'manipulate' || decision.action.gesture !== 'drop')
  world.elapsedSeconds = 1
  const carried = perceive(world, person)
  applyDecision(world, person, { type: 'manipulate', action: { gesture: 'drop', targetId: piece.id } }, brain, exploit)
  recordLocationSightings(person, carried)
  const after = brain.decide(perceive(world, person), () => 0)
  assert.ok(after.type !== 'manipulate' || after.action.gesture !== 'take')
  world.elapsedSeconds = 4
  delete person.lastAction
  const seenAgain = perceive(world, person)
  assert.ok(seenAgain.locationSightings?.some(place => place.id === piece.parts[0].id && place.handledAt === 1))
  const reconsidered = brain.decide(seenAgain, exploit)
  assert.ok(reconsidered.type !== 'manipulate' || reconsidered.action.gesture !== 'take')
})
