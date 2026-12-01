import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { TICK_SECONDS, WILDLIFE } from '../src/engine/constants'
import { createFounder } from '../src/engine/mapGenerator'
import { BONES_DECAY_START, hasAvailableHide, updateRemains } from '../src/engine/remains'
import { applyDecision, learnFromBites, perceive } from '../src/engine/systems/interactionSystem'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { pickIllustration } from '../src/renderer/entityIllustration'
import type { Remains, World } from '../src/types/simulation'

const brain = new LocalLearningBrain()
const position = { x: 2.5, y: 1.5 }
const action = { type: 'takeHide', targetId: 'animal-3' } as const

function clearing() {
  const human = createFounder('human-1', 'Ayla', position, () => 0.5)
  const body: Remains = { species: 'deer', sourceId: action.targetId, decay: 0.45, ...position }
  const world: World = {
    width: 7, height: 3, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 2,
    tiles: Array.from({ length: 21 }, () => ({ biome: 'grass', island: 'main', elevation: 0.2 })),
    islands: [{ id: 'main', name: 'Clairière', ...position }], humans: [human], animals: [], resources: [], remains: [body],
  }
  return { world, human, body }
}

test('un humain expérimente le prélèvement, apprend du résultat et porte une seule peau', () => {
  const { world, human, body } = clearing()
  const initial = perceive(world, human)
  assert.deepEqual(initial.hideKnowledge, { value: 0, confidence: 0 })
  assert.equal(initial.hideSourceHere, body.sourceId)
  assert.notDeepEqual(brain.decide(initial, () => 0.99), action)
  const draws = [0, 0.55]
  assert.deepEqual(brain.decide(initial, () => draws.shift() ?? 0), action)
  const energy = human.energy
  applyDecision(world, human, action, brain, () => 0.99)
  assert.equal(human.hide, undefined)
  assert.ok(hasAvailableHide(body) && human.energy < energy)
  assert.ok(human.hideKnowledge && human.hideKnowledge.value < 0 && human.hideKnowledge.confidence > 0)
  applyDecision(world, human, action, brain, () => 0)
  assert.equal(human.hide, 'deer')
  assert.equal(body.hideTaken, true)
  assert.ok((human.hideKnowledge?.value ?? 0) < 0 && (human.hideKnowledge?.fluency ?? 0) > 0)
  assert.ok(human.logs.some(line => line.includes('peau de cerf')))
  const second = createFounder('human-2', 'Iris', position, () => 0.5)
  world.humans.push(second)
  transmitCulture(world, () => 0)
  assert.ok(second.hideKnowledge && second.hideKnowledge.confidence > 0)
  assert.ok(second.hideKnowledge.confidence < human.hideKnowledge!.confidence)
  assert.equal(second.hideKnowledge.value, human.hideKnowledge!.value)
  assert.ok(second.logs.some(line => line.includes('préparation des peaux')))
  assert.equal(perceive(world, second).hideSourceHere, undefined)
  applyDecision(world, second, action, brain, () => 0)
  assert.equal(second.hide, undefined)
  const next = { ...body, species: 'wolf' as const, sourceId: 'animal-4', hideTaken: false }
  world.remains!.push(next)
  const retry = { ...action, targetId: next.sourceId }
  applyDecision(world, human, retry, brain, () => 0)
  assert.equal(next.hideTaken, false)
  delete human.hide
  world.humans = [human]
  assert.notDeepEqual(brain.decide(perceive(world, human), () => 0.99), retry, 'le prélèvement seul ne démontre aucune protection')
})

test('la décomposition, la distance et les obstacles interdisent un prélèvement devenu impossible', () => {
  const { world, human, body } = clearing()
  const energy = human.energy
  body.species = 'human'
  assert.equal(perceive(world, human).hideSourceHere, undefined)
  applyDecision(world, human, action, brain, () => 0)
  body.species = 'wolf'
  body.decay = BONES_DECAY_START
  assert.equal(perceive(world, human).hideSourceHere, undefined)
  applyDecision(world, human, action, brain, () => 0)
  body.decay = 0
  body.x = 6.5
  assert.equal(perceive(world, human).hideSourceHere, undefined)
  applyDecision(world, human, action, brain, () => 0)
  human.x = 2.95
  body.x = 4.02
  world.tiles[world.width + 3].freshwater = 'lake'
  assert.equal(perceive(world, human).hideSourceHere, undefined)
  applyDecision(world, human, action, brain, () => 0)
  assert.equal(human.energy, energy)
  assert.equal(human.hideKnowledge, undefined)
  assert.equal(body.hideTaken, undefined)
  assert.equal(human.hide, undefined)
})

test('une attaque esquivée conserve la peau, le brassard puis la peau interceptent chacun une seule morsure', () => {
  const { world, human } = clearing()
  applyDecision(world, human, action, brain, () => 0)
  human.barkGuard = true
  world.animals.push({ kind: 'predator', species: 'wolf', id: 'loup', ...position })
  const firstConfidence = human.hideKnowledge!.confidence
  assert.deepEqual(updateWildlife(world, TICK_SECONDS, () => 0.999), [])
  assert.equal(human.hide, 'deer')
  const bark = updateWildlife(world, WILDLIFE.biteCooldown, () => 0)
  learnFromBites(world, bark, brain)
  assert.equal(human.barkGuard, undefined)
  assert.equal(human.hide, 'deer')
  assert.equal(human.hideKnowledge!.confidence, firstConfidence)
  const next = updateWildlife(world, WILDLIFE.biteCooldown, () => 0)
  learnFromBites(world, next, brain)
  assert.equal(next[0].hideIntercepted, true)
  assert.equal(human.health, 100)
  assert.equal(human.hide, undefined)
  assert.ok(human.hideKnowledge!.confidence > firstConfidence)
  const bite = updateWildlife(world, WILDLIFE.biteCooldown, () => 0)
  assert.equal(bite[0].damage, WILDLIFE.biteDamage)
})

test('les trois squelettes animaux restent à leur place et inspectables après la fin de la décomposition', () => {
  const { world, human } = clearing()
  world.humans = []
  world.remains = (['rabbit', 'deer', 'wolf', 'human'] as const).map((species, i) => ({
    species, sourceId: species, x: (i % 3) * 3 + 0.2, y: i === 3 ? 2.5 : 1, decay: 0.5,
  }))
  updateRemains(world, 5000, 10)
  assert.deepEqual(world.remains.map(body => [body.species, body.decay]), [['rabbit', 1], ['deer', 1], ['wolf', 1]])
  const snapshot = structuredClone(world.remains)
  updateRemains(world, 86_400, 40)
  assert.deepEqual(world.remains, snapshot)
  for (const body of world.remains) {
    assert.ok(!hasAvailableHide(body))
    assert.deepEqual(pickIllustration(world, body, 100), { remainsId: body.sourceId })
  }
  const body = world.remains[1]
  world.animals.push({ kind: 'prey', species: 'rabbit', id: 'vivant', x: body.x, y: body.y })
  assert.deepEqual(pickIllustration(world, body, 100), { animalId: 'vivant', entityId: 'vivant' })
  Object.assign(human, { x: body.x, y: body.y })
  world.humans.push(human)
  assert.deepEqual(pickIllustration(world, body, 100), { humanId: human.id, entityId: human.id })
})
