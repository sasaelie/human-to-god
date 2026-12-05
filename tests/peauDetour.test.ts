import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { SECONDS_PER_YEAR } from '../src/engine/worldUnits'
import type { World } from '../src/types/simulation'

function banks(kind: 'remains' | 'ground', passage = true, reveal = true) {
  const x = 3.5, y = 4.5, width = 12, height = 10
  const human = createFounder('human-1', 'Ayla', { x, y }, () => 0.5)
  Object.assign(human, { hunger: 0, thirst: 0, energy: 100, thermalLoad: -70 })
  const world: World = { width, height, humans: [human], animals: [], resources: [], objects: [], remains: [],
    seed: 8, randomState: 8, elapsedSeconds: 0.875 * SECONDS_PER_YEAR, weatherControl: 'dry',
    nextHumanId: 2, maxGeneration: 1, islands: [{ id: 'main', name: 'Prairie', x, y }],
    tiles: Array.from({ length: width * height }, (_, i) => ({
      island: 'main', biome: 'grass', elevation: 0.15,
      ...(i % width === 4 && (!passage || Math.floor(i / width) < 7) && { freshwater: 'lake' as const }),
    })) }
  const position = { x: 5.5, y }
  const body = { ...position, species: 'deer' as const, sourceId: 'animal-1', decay: 0, hideTaken: false }
  let id = body.sourceId
  if (kind === 'remains') world.remains!.push(body)
  else {
    const hide = depositMaterial(world, 'hide', position, 1, body.sourceId)!
    hide.parts[0].species = 'deer'
    id = hide.id
  }
  const engine = new SimulationEngine(world)
  if (reveal) assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { world, human, id, body, engine }
}

for (const kind of ['remains', 'ground'] as const) {
  test(`l’Illuminée contourne le lac, porte la peau ${kind === 'remains' ? 'de la dépouille' : 'tombée au sol'} et ressent son effet`, () => {
    const { world, human, body, id, engine } = banks(kind)
    const start = perceive(world, human)
    assert.equal(start.visibleHide?.id, id)
    assert.equal(start.visibleHide?.directPathBlocked, true)
    assert.equal(start.visibleHide?.inReach, false)
    assert.equal(start.hideSourceHere, undefined)
    const brain = new NeuralLearningBrain()
    const choice = brain.decide(start, () => 0.5)
    assert.ok(choice.type === 'move' && choice.reason === 'seekHide' && choice.targetId === id)
    assert.ok(choice.waypoint && choice.direction.x <= 0, 'le premier pas du détour ne pointe pas vers la peau')
    assert.equal(start.hideWarmth, undefined)
    let crossedAtPassage = false
    for (let tick = 0; tick < 500 && !human.wornTrial?.learned; tick++) {
      engine.advance(0.05)
      assert.ok(world.humans.includes(human))
      assert.notEqual(world.tiles[Math.floor(human.y) * world.width + Math.floor(human.x)].freshwater, 'lake')
      if (Math.floor(human.x) === 4 && Math.floor(human.y) >= 7) crossedAtPassage = true
    }
    assert.ok(crossedAtPassage)
    assert.equal(human.hide, 'deer')
    const owned = world.objects!.filter(piece => piece.parts.some(part => part.sourceId === body.sourceId) &&
      piece.location.kind === 'carried' && piece.location.worn)
    assert.equal(owned.length, 1)
    if (kind === 'remains') assert.equal(body.hideTaken, true)
    else assert.equal(owned[0].id, id)
    assert.ok(human.wornTrial?.learned && (human.hideWarmth?.value ?? 0) > 0)
    assert.ok(human.thermalLoad! > human.wornTrial.initialLoad)
  })
}

test('la vue ne donne ni accès à un îlot isolé ni connaissance de la chaleur à un novice', () => {
  for (const reveal of [false, true]) {
    const { world, human, id, body } = banks('remains', false, reveal)
    const view = perceive(world, human)
    assert.equal(view.visibleHide?.id, id)
    assert.equal(view.visibleHide?.directPathBlocked, true)
    const brain = new NeuralLearningBrain()
    const choice = brain.decide(view, () => 0.5)
    assert.ok(choice.type !== 'move' || choice.reason !== 'seekHide')
    applyDecision(world, human, { type: 'takeHide', targetId: id }, brain, () => 0)
    assert.equal(body.hideTaken, false)
    assert.equal(human.hide, undefined)
    assert.equal(human.hideWarmth, undefined)
    world.tiles[4 * world.width + 4] = { island: 'main', biome: 'rock', elevation: 0.9 }
    assert.equal(perceive(world, human).visibleHide, undefined)
  }
})

test('les mains pleines laissent voir la peau, mais empêchent de la prendre ou de partir la chercher', () => {
  for (const kind of ['remains', 'ground'] as const) {
    const { world, human, id, body } = banks(kind)
    const brain = new NeuralLearningBrain()
    const before = brain.decide(perceive(world, human), () => 0.5)
    assert.ok(before.type === 'move' && before.reason === 'seekHide')
    const held = [0, 1].map(() => {
      const stone = depositMaterial(world, 'stone', human, 0.25)!
      applyDecision(world, human, { type: 'manipulate', action: { gesture: 'take', targetId: stone.id } }, brain, () => 0)
      return stone
    })
    const across = perceive(world, human)
    assert.ok(across.visibleHide?.id === id && across.visibleHide.carryBlocked && !across.visibleHide.inReach)
    const blocked = brain.decide(across, () => 0.5)
    assert.ok(blocked.type !== 'move' || blocked.reason !== 'seekHide')
    applyDecision(world, human, before, brain, () => 0.5)
    assert.equal(human.moveDirection, undefined)

    human.x = body.x
    const here = perceive(world, human)
    assert.ok(here.visibleHide?.inReach && here.visibleHide.carryBlocked)
    assert.equal(here.hideSourceHere, undefined)
    if (kind === 'remains') applyDecision(world, human, { type: 'takeHide', targetId: id }, brain, () => 0)
    else applyDecision(world, human, { type: 'manipulate', action: { gesture: 'take', targetId: id } }, brain, () => 0)
    assert.ok(!body.hideTaken && !human.hide)
    assert.equal(world.objects!.filter(piece => piece.location.kind === 'carried').length, 2)
    applyDecision(world, human, { type: 'manipulate', action: { gesture: 'drop', targetId: held[0].id } }, brain, () => 0)
    const released = perceive(world, human).visibleHide
    assert.ok(released?.inReach && !released.carryBlocked)
  }
})

test('une peau impossible à rejoindre ne cache pas la peau accessible sur la même rive', () => {
  const { world, human, id } = banks('remains', false)
  const other = depositMaterial(world, 'hide', { x: 1.5, y: 1.5 }, 0.5)!
  other.parts[0].species = 'rabbit'
  const view = perceive(world, human)
  assert.ok(view.visibleHides?.some(source => source.id === id && source.directPathBlocked))
  const choice = new NeuralLearningBrain().decide(view, () => 0.5)
  assert.ok(choice.type === 'move' && choice.reason === 'seekHide' && choice.targetId === other.id)
})
