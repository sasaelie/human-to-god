import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { createFounder } from '../src/engine/mapGenerator'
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
