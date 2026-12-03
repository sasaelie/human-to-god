import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { PerceivedEntity } from '../src/engine/brain/AgentBrain'
import { applyCollectiveDecision } from '../src/engine/collective'
import { chooseProtection, kinship, reportedWolf, threatPressure } from '../src/engine/illumination/protection'
import type { KnownRoute } from '../src/engine/illumination/routes'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { Tile, World } from '../src/types/simulation'

function clearing(): World {
  const parent = createFounder('parent', 'Kael', { x: 8.5, y: 8.5 }, () => 0.6)
  const child = createFounder('child', 'Ayla', { x: 12.5, y: 8.5 }, () => 0.6)
  Object.assign(parent, { energy: 90, health: 100, thirst: 20, hunger: 20, age: 38, illuminatedAtAge: 38 })
  child.parentIds = [parent.id, 'other-parent']
  return {
    width: 25, height: 20, seed: 1, randomState: 1, elapsedSeconds: 4, humans: [parent, child], resources: [], nextHumanId: 3,
    animals: [{ id: 'wolf', kind: 'predator', species: 'wolf', x: 13.5, y: 8.5 }],
    tiles: Array.from({ length: 500 }, (): Tile => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
    islands: [{ id: 'main', name: 'Clairière', x: 10, y: 10 }], maxGeneration: 2,
  }
}

const escape: KnownRoute = {
  direction: { x: -1, y: 0 }, waypoint: { x: 7.5, y: 8.5 }, destination: { x: 2.5, y: 8.5 },
  distance: 6, seconds: 4, complete: true,
}

test('la prudence dépend de l’espèce, du sens de déplacement et de la barrière vue', () => {
  const world = clearing(), view = perceive(world, world.humans[0])
  const wolf: PerceivedEntity = { id: 'w', species: 'wolf', kind: 'predator', x: 13.5, y: 8.5, inReach: false }
  assert.ok(threatPressure(view, { ...wolf, motionHeading: Math.PI }) > 0.3)
  assert.equal(threatPressure(view, { ...wolf, motionHeading: 0 }), 0)
  assert.equal(threatPressure(view, { ...wolf, species: 'fox', motionHeading: Math.PI }), 0)
  const across = { ...wolf, directPathBlocked: true as const }
  assert.ok(threatPressure(view, across) < 0.10)
  assert.ok(threatPressure(view, across, world.humans[1]) > 0.9)
})

test('un parent illuminé peut prévenir son enfant avant une morsure, même endormi', () => {
  const world = clearing(), [parent, child] = world.humans
  child.activity = 'sleeping'
  child.nextDecisionAt = world.elapsedSeconds + 1
  assert.equal(kinship(parent, child), 'child')
  assert.equal(kinship(child, parent), 'parent')
  const view = perceive(world, parent)
  const choice = chooseProtection(view, escape)
  assert.ok(choice?.decision.type === 'warnPeer')
  assert.equal(choice.decision.targetId, child.id)
  assert.equal(choice.decision.predatorId, world.animals[0].id)
  assert.ok(choice.reason.includes(child.name))
  applyCollectiveDecision(world, parent, choice.decision)
  assert.equal(child.cooperation?.warning?.fromId, parent.id)
  assert.equal(child.nextDecisionAt, world.elapsedSeconds)
  assert.ok(child.spatialMemory.some(memory => memory.kind === 'danger'))
  assert.equal(parent.cooperation?.sighting, undefined)
  assert.equal(child.knowledge.predator.confidence, 0)
  assert.equal(parent.logs.some(line => line.includes('morsure')), false)
})

test('un appel périmé, hors de portée ou issu d’un témoin ignorant ne fabrique pas d’alerte', () => {
  const world = clearing(), [parent, child] = world.humans
  const caller = { type: 'warnPeer', targetId: child.id, predatorId: 'wolf' } as const
  delete parent.illuminatedAtAge
  applyCollectiveDecision(world, parent, caller)
  assert.equal(child.cooperation, undefined)
  parent.illuminatedAtAge = parent.age
  child.x += 6
  applyCollectiveDecision(world, parent, caller)
  assert.equal(child.cooperation, undefined)
  child.x -= 6
  world.animals[0].x += 10
  applyCollectiveDecision(world, parent, caller)
  assert.equal(child.cooperation, undefined)
})

test('avec une issue et des forces il propose une action commune; blessé il choisit le repli', () => {
  const world = clearing(), [parent, child] = world.humans
  parent.cooperation = { nextCallAt: 20 }
  const offer = chooseProtection(perceive(world, parent), escape)
  assert.equal(offer?.decision.type, 'rally')
  assert.equal(offer?.peerId, child.id)
  assert.notEqual(chooseProtection(perceive(world, parent))?.decision.type, 'rally')
  parent.health = 14
  const retreat = chooseProtection(perceive(world, parent), escape)
  assert.ok(retreat?.decision.type === 'move' && retreat.decision.reason === 'avoid')
  assert.deepEqual(retreat.decision.waypoint, escape.waypoint)
  world.animals = []
  assert.equal(chooseProtection(perceive(world, parent), escape), undefined)
})

test('un signal récent peut provoquer un repli sans inventer un loup à portée ou une attaque', () => {
  const world = clearing(), [parent] = world.humans
  parent.cooperation = { warning: { predatorId: 'wolf', fromId: 'child', at: world.elapsedSeconds, x: 11.5, y: 8.5, strength: 0.75 } }
  world.animals = []
  const view = perceive(world, parent)
  const choice = chooseProtection(view, escape)
  assert.ok(choice?.decision.type === 'move' && choice.decision.reason === 'avoid')
  assert.equal(choice.decision.targetId, undefined)
  assert.ok(choice.reason.includes('signal'))
  const distant = { ...view, x: view.x - 7 }
  assert.equal(reportedWolf(distant), undefined)
  assert.equal(reportedWolf(distant, true)?.id, 'wolf')
  assert.equal(reportedWolf({ ...distant, time: view.time + 5 }, true), undefined)
  assert.equal(chooseProtection({ ...view, time: view.time + 5 }, escape), undefined)
})

test('un renard laisse le repas se faire, un loup proche l’interrompt puis le repas reprend en sécurité', () => {
  for (const species of ['fox', 'wolf'] as const) {
    const world = clearing(), [parent] = world.humans
    world.humans = [parent]
    delete parent.illuminatedAtAge
    parent.hunger = 97
    parent.basket = { berry: 'berry_safe' }
    world.animals = [{ id: 'visitor', x: parent.x + 1.5, y: parent.y, kind: 'predator', species, age: 4, hunger: 85 }]
    const engine = new SimulationEngine(world)
    assert.ok(engine.usePower({ power: 'illuminate', humanId: parent.id }).ok)
    engine.advance(0.05)
    if (species === 'wolf') {
      assert.equal(parent.basket?.berry, 'berry_safe')
      assert.ok(parent.health > 0)
      world.animals = []
      engine.advance(1.05)
    }
    assert.equal(parent.basket?.berry, undefined)
    assert.ok(parent.hunger < 65)
  }
})
