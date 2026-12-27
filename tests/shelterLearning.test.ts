import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { createFounder } from '../src/engine/mapGenerator'
import { assessShelterTrial, shelterChoice } from '../src/engine/brain/shelterLearning'
import type { MaterialAction } from '../src/types/materials'
import { depositMaterial, materialShelterAt } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { Human, World } from '../src/types/simulation'

function camp(seed: number, x = 0): World {
  const pos = { x: x + 0.5, y: 0.5 }
  const human = createFounder('human-1', 'Ayo', pos, () => 0.5)
  Object.assign(human, { energy: 92, hunger: 0, thirst: 0 })
  human.dna.curiosity = 1
  const world: World = { width: x + 1, height: 1, seed, randomState: seed, elapsedSeconds: 2,
    humans: [human], islands: [{ id: 'main', name: 'Essai', ...pos }], resources: [], animals: [],
    nextHumanId: 2, maxGeneration: 1, weatherControl: 'wet', objects: [],
    tiles: Array.from({length: x + 1}, () => ({biome: 'grass', island: 'main', elevation: 0.4})) }
  depositMaterial(world, 'branch', pos, 0.60)
  depositMaterial(world, 'hide', pos, 1.4)
  return world
}

function runTrial(world: World, seconds: number): void {
  const game = new SimulationEngine(world)
  for (let second = 0; second < seconds && world.humans.length && !world.humans[0].shelterLesson; second++) game.advance(1)
}

test('sous la pluie, une séquence découverte par expérimentation peut être répétée sur un site inédit', t => {
  let discoveries = 0, rebuilt = 0, controls = 0
  for (let seed = 1; seed <= 20; seed++) {
    const first = camp(seed)
    // The raw pieces start on the ground. The native policy chooses each step, including collection.
    runTrial(first, 65)
    const lesson = first.humans[0]?.shelterLesson
    if (!lesson) continue
    discoveries++
    assert.ok(lesson.relief > 0 && lesson.confidence > 0)
    // Two unfamiliar sites, same weather, raw materials on the ground, same other personal memories.
    for (const experienced of [false, true]) {
      const transfer = camp(seed, 9)
      transfer.elapsedSeconds = first.elapsedSeconds
      transfer.randomState = seed
      const learner: Human = { ...structuredClone(first.humans[0]), x: 9.5, y: 0.5, energy: 92, hunger: 0, thirst: 0 }
      delete learner.shelterTrial
      if (!experienced) delete learner.shelterLesson
      transfer.humans = [learner]
      const simulation = new SimulationEngine(transfer)
      let built = false
      for (let t = 0; t < 14 && !built && transfer.humans.length; t++) {
        simulation.advance(1)
        built = transfer.objects!.some(object => object.location.kind === 'ground' && object.parts.length > 1 &&
          materialShelterAt(transfer, object.location.x, object.location.y) > 0.3)
      }
      if (built) {
        if (experienced) rebuilt++
        else controls++
      }
    }
  }
  t.diagnostic(`Sur 20 mondes, ${discoveries} découvertes. Reconstructions sur terrain neuf : ${rebuilt} avec mémoire, ${controls} sans cette mémoire.`)
  assert.ok(discoveries >= 2 && rebuilt >= 2 && rebuilt > controls, `découvertes ${discoveries}/20, reconstructions ${rebuilt} contre ${controls}`)
})

test('la révélation permet de construire avec les matières disponibles dès la première pluie', () => {
  const world = camp(36)
  const human = world.humans[0], brain = new NeuralLearningBrain()
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
  const gestures: string[] = []
  for (let i = 0; i < 4; i++) {
    const decision = brain.decide(perceive(world, human), () => 0.99)
    if (decision.type === 'manipulate') gestures.push(decision.action.gesture)
    applyDecision(world, human, decision, brain, () => 0.99)
  }
  assert.deepEqual(gestures, ['take', 'take', 'join', 'drop'])
  assert.ok(materialShelterAt(world, human.x, human.y) > 0.3)
  assert.equal(human.shelterLesson, undefined, 'la connaissance révélée précède ici tout ressenti personnel')
})

test('un toit déjà posé ne redevient pas une cible par arrondi, une amélioration mesurable reste possible', () => {
  const world = camp(36), human = world.humans[0]
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
  const view = perceive(world, human)
  assert.ok(view.shelter && view.neuralContext)
  const expected = view.shelter.expectedRelief
  const context = view.neuralContext
  const underCover = (canopyCover: number) => shelterChoice({ ...view, neuralContext: { ...context, canopyCover } })
  assert.equal(underCover(expected - Number.EPSILON), undefined)
  assert.equal(underCover(expected - 0.03)?.action.gesture, 'take')
})

test('un simple assemblage au sec ne donne aucune connaissance de sa protection contre la pluie', () => {
  const world = camp(9), human = world.humans[0], brain = new NeuralLearningBrain()
  world.weatherControl = 'dry'
  for (const item of world.objects!) item.location = {kind: 'carried', humanId: human.id}
  const [a, b] = world.objects!
  applyDecision(world, human, {type: 'manipulate', action: { gesture: 'join', targetId: a.id, otherId: b.id }}, brain, () => 0.99)
  applyDecision(world, human, {type: 'manipulate', action: { gesture: 'drop', targetId: a.id }}, brain, () => 0.99)
  new SimulationEngine(world).advance(2)
  assert.equal(human.shelterLesson, undefined)
})


function gesture(world: World, action: MaterialAction) {
  applyDecision(world, world.humans[0], { type: 'manipulate', action }, new NeuralLearningBrain(), () => 0.99)
}

test('la protection d’un assemblage enrichi et sa reconstruction dépendent de toutes les pièces utilisées', () => {
  const world = camp(36)
  const human = world.humans[0]
  const [stick, hide] = world.objects!
  const fibre = depositMaterial(world, 'fiber', human, 0.09)!
  gesture(world, { gesture: 'take', targetId: stick.id })
  gesture(world, { gesture: 'take', targetId: fibre.id })
  gesture(world, { gesture: 'join', targetId: stick.id, otherId: fibre.id })
  gesture(world, { gesture: 'take', targetId: hide.id })
  gesture(world, { gesture: 'join', targetId: stick.id, otherId: hide.id })
  gesture(world, { gesture: 'drop', targetId: stick.id })
  world.elapsedSeconds += 0.5
  assessShelterTrial(world, human)
  const lesson = human.shelterLesson
  assert.ok(lesson)
  assert.deepEqual(lesson.materials, ['branch', 'fiber', 'hide'])
  assert.ok(Math.abs(lesson.relief - materialShelterAt(world, human.x, human.y)) < 1e-8)
  assert.ok(human.logs.at(-1)?.includes('peau'))

  const next = camp(36, 9), learner = next.humans[0]
  next.elapsedSeconds = world.elapsedSeconds
  learner.shelterLesson = structuredClone(lesson)
  depositMaterial(next, 'fiber', learner, 0.09)
  for (let turn = 0; turn < 6; turn++) {
    const choice = shelterChoice(perceive(next, learner))
    assert.ok(choice, `geste de reconstruction ${turn + 1}`)
    gesture(next, choice.action)
  }
  assert.equal(next.objects!.length, 1)
  assert.deepEqual(next.objects![0].parts.map(part => part.kind).sort(), ['branch', 'fiber', 'hide'])
  assert.ok(Math.abs(lesson.relief - materialShelterAt(next, learner.x, learner.y)) < 1e-8)
})

test('un autre toit masque l’essai ; une protection réellement plus faible réduit la priorité de reconstruction', () => {
  const world = camp(36), human = world.humans[0]
  const placePair = (world: World, stickId: string, hideId: string) => {
    gesture(world, { gesture: 'take', targetId: stickId })
    gesture(world, { gesture: 'take', targetId: hideId })
    gesture(world, { gesture: 'join', targetId: stickId, otherId: hideId })
    gesture(world, { gesture: 'drop', targetId: stickId })
    world.elapsedSeconds += 0.4
    assessShelterTrial(world, world.humans[0])
  }
  const scoreOnNewSite = (world: World) => {
    const next = camp(36, 9)
    next.elapsedSeconds = world.elapsedSeconds
    next.humans[0].shelterLesson = structuredClone(world.humans[0].shelterLesson)
    return shelterChoice(perceive(next, next.humans[0]))?.score ?? 0
  }
  const [stick, hide] = world.objects!
  placePair(world, stick.id, hide.id)
  const lesson = structuredClone(human.shelterLesson)
  assert.ok(lesson)
  const before = scoreOnNewSite(world)
  const secondStick = depositMaterial(world, 'branch', human, 0.6)!
  const secondHide = depositMaterial(world, 'hide', human, 1.4)!
  placePair(world, secondStick.id, secondHide.id)
  assert.deepEqual(human.shelterLesson, lesson)
  // Place the next two pieces on fully exposed ground, with less surface and less support.
  const exposed = camp(36, 9)
  exposed.elapsedSeconds = world.elapsedSeconds
  exposed.humans[0].shelterLesson = structuredClone(lesson)
  const [smallStick, smallHide] = exposed.objects!
  smallStick.parts[0].mass = 0.1
  smallHide.parts[0].mass = 0.08
  placePair(exposed, smallStick.id, smallHide.id)
  assert.ok(exposed.humans[0].shelterLesson!.relief < lesson.relief)
  assert.ok(scoreOnNewSite(exposed) < before)
})
