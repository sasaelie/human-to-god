import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { generateWorld, createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { CAVE_CAPACITY, refreshCaveResidents, worldCaves } from '../src/engine/caves'
import { applyDecision, learnFromExposure, perceive, senseContext } from '../src/engine/systems/interactionSystem'
import { moveHuman } from '../src/engine/systems/humanMovement'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { recallStrength, maxRefuges } from '../src/engine/brain/refugeMemory'
import { rememberTerrain } from '../src/engine/illumination/explorationMemory'
import { chooseRecovery } from '../src/engine/illumination/recovery'
import { recordIntention } from '../src/engine/illumination/mind'
import type { SurvivalChoice } from '../src/engine/illumination/survival'
import { bodySignals } from '../src/engine/brain/bodySignals'
import { isValidWorld } from '../src/storage/validateWorld'

function setup(illuminated = true) {
  const pos = { x: 7.5, y: 7.5 }, width = 34, height = 16
  const h = createFounder('human-1', 'Uma', pos, () => 0.94)
  const w: World = { width, height, elapsedSeconds: 0, randomState: 43, seed: 70, nextHumanId: 2, maxGeneration: 1,
    humans: [h], islands: [{ id: 'main', name: 'Rive', ...pos }], resources: [], animals: [], objects: [],
    weatherControl: 'wet', tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })) }
  w.tiles[7 * width + 7].biome = 'rock'
  const g = new SimulationEngine(w)
  if (illuminated) g.usePower({ power: 'illuminate', humanId: h.id })
  const brain = new LocalLearningBrain()
  const feel = (before: number, after: number) => {
    w.elapsedSeconds++
    Object.assign(h, { previousThermalLoad: before, thermalLoad: after, wetness: 100 })
    learnFromExposure(w, h, brain, senseContext(w, h))
  }
  return { w, h, g, brain, feel }
}

test('la grotte n’entre en mémoire qu’après un soulagement personnel et reste distincte des traces de chemin', () => {
  const { w, h, brain, feel } = setup(false)
  const here = perceive(w, h)
  assert.equal(here.refuges, undefined)
  feel(-70, -62)
  assert.equal(h.refuges?.[0].kind, 'cave')
  assert.equal(h.refuges?.[0].relief, 8)
  const first = h.refuges![0].confidence
  feel(-62, -55)
  assert.ok(h.refuges![0].confidence > first)
  h.spatialMemory = []
  h.x += 2.8
  const v = perceive(w, h)
  const d = brain.decide(v, () => 0.99)
  assert.ok(d.type === 'move' && d.direction.x < 0 && d.reason === 'thermalRecall' && d.waypoint)
  assert.equal(recallStrength({ ...v, thermalLoad: 75 }, h.refuges![0]), 0)
  assert.equal(createFounder('human-2', 'Ena', h, () => 0.4).refuges, undefined)
  // Continue all the way through resolution and locomotion.
  applyDecision(w, h, d, brain, () => 0.9)
  assert.ok(h.lastAction?.kind === 'move' && h.lastAction.state === 'walking')
  assert.ok(h.moveDirection)
  const before = h.x
  assert.ok(moveHuman(w, h, h.moveDirection, 1) > 0)
  assert.ok(h.x < before && h.x >= d.waypoint.x)
})

test('un souvenir ne permet pas de franchir une coupure ni de viser un point invisible', () => {
  for (const distance of [2, 8]) {
    const { w, h, brain, feel } = setup(false)
    feel(-75, -65)
    const waypoint = { x: h.x, y: h.y }
    h.x += distance
    if (distance === 2) w.tiles[7 * w.width + 8] = { biome: 'deep_water', elevation: -1, island: null }
    applyDecision(w, h, { type: 'move', reason: 'thermalRecall', direction: { x: -1, y: 0 }, waypoint }, brain, () => 0.9)
    assert.equal(h.moveDirection, undefined)
    assert.ok(h.lastAction?.kind === 'move')
    assert.equal(h.lastAction.state, distance === 2 ? 'blocked' : 'refused')
  }
})

test('après un détour hors de vue, il faut un souvenir et une route praticable pour revenir', () => {
  const { w, h, feel } = setup()
  feel(-72, -63)
  feel(-63, -55)
  const memory = h.refuges!
  h.illuminationMind = { terrain: rememberTerrain(perceive(w, h)) }
  h.x += 13
  h.thermalLoad = -78
  const v = perceive(w, h)
  const state = bodySignals(v)
  const action = chooseRecovery(v, state)?.decision
  assert.ok(action?.type === 'move' && action.reason === 'thermalRecall' && action.direction.x < 0)
  for (const other of [{ ...v, refuges: [] }, { ...v, illuminationMind: {} }]) {
    const decision = chooseRecovery(other, state)?.decision
    assert.ok(decision?.type !== 'move' || decision.reason !== 'thermalRecall')
  }
  w.caveSmoke = { main: 1 }
  feel(-78, -81)
  assert.equal(memory[0].issue, undefined)
  h.x -= 2
  feel(-81, -83)
  assert.equal(memory[0].issue, 'smoke')
  assert.equal(recallStrength(perceive(w, h), memory[0]), 0)
  w.caveSmoke = {}
  feel(-83, -84)
  assert.equal(memory[0].issue, undefined)
})

test('places prises, eau et feu rendent un refuge connu inutilisable dès le prochain constat', () => {
  for (const obstacle of ['occupied', 'flood', 'fire']) {
    const { w, h, feel } = setup()
    const cave = worldCaves(w)[0]
    const cell = 7 * w.width + 7
    feel(-70, -62)
    h.x += 4
    if (obstacle === 'flood') w.tiles[cell].freshwater = 'lake'
    if (obstacle === 'fire') w.fires = [{ cell, fuel: 2, intensity: 1 }]
    if (obstacle === 'occupied') for (let i = 0; i < CAVE_CAPACITY; i++) {
      w.humans.push(createFounder('human-' + w.nextHumanId++, 'Ona', cave, () => 0.7))
    }
    refreshCaveResidents(w)
    feel(-62, -67)
    assert.equal(h.refuges?.[0].issue, obstacle)
    assert.ok(!perceive(w, h).restSites?.some(s => s.x === cave.x && s.y === cave.y))
  }
})

test('souvenirs bornés et validés, une ancienne sauvegarde sans ce champ reste valide', () => {
  const w = generateWorld(937), h = w.humans[0]
  assert.ok(isValidWorld(w))
  const { h: other, feel } = setup()
  feel(-70, -62)
  const sample = { ...other.refuges![0], x: h.x, y: h.y, at: 0 }
  h.refuges = [sample]
  assert.ok(isValidWorld(JSON.parse(JSON.stringify(w))))
  h.refuges = Array.from({ length: maxRefuges + 1 }, () => sample)
  assert.equal(isValidWorld(w), false)
  h.refuges = [{ ...sample, confidence: Infinity }]
  assert.equal(isValidWorld(w), false)
})

test('une piste envisagée pendant un détour ne remplace pas le trajet réellement entrepris', () => {
  const { w, h } = setup()
  h.illuminationMind = { survival: { since: 0, need: 'water', destination: { id: 'rive', x: 15, y: 7 } } }
  h.x = 13
  const v = perceive(w, h)
  const leg = { x: 7.5, y: 7.5, distance: 5.5, against: 'cold' } as const
  const direction = { x: -1, y: 0 }
  h.activity = 'acting'
  recordIntention(h, v, { type: 'move', reason: 'anticipateExposure', direction }, {
    interrupted: true, thought: 'Je vais à couvert.', refugeTrip: leg,
    survival: { since: 0, need: 'food', destination: { id: 'proie', x: 18, y: 7 } },
  }, '')
  assert.equal(h.illuminationMind.survival?.destination?.id, 'rive')
  assert.deepEqual(h.illuminationMind.refugeTrip, leg)
  recordIntention(h, perceive(w, h), { type: 'idle' }, { thought: 'Je suis arrivé.' }, '')
  assert.equal(h.illuminationMind.refugeTrip, undefined)
})

test('se rapprocher vraiment de la grotte compte face à une piste facultative, sans forcer une attente ni ignorer une urgence', () => {
  const { w, h } = setup()
  Object.assign(h, { x: 12.5, thermalLoad: -72, wetness: 100, hunger: 80, thirst: 40 })
  const v = perceive(w, h)
  const body = bodySignals(v)
  const first = chooseRecovery(v, body)
  assert.ok(first?.trip)
  const water: SurvivalChoice = { intent: { need: 'water', since: 0, evidence: 'seen', destination: { id: 'rive', x: 24, y: 7 } },
    arrivalSeconds: 8, complete: true, urgent: false, reason: 'Je vais boire.',
    decision: { type: 'move', direction: { x: 1, y: 0 }, reason: 'approach' } }
  const walk = { at: 0, kind: 'move', state: 'walking', direction: { x: -1, y: 0 },
    position: { x: h.x + 1, y: h.y }, distance: 1 } as const
  const approaching = { ...v, lastAction: walk, illuminationMind: { refugeTrip: { ...first.trip, distance: first.trip.distance + 1 } } }
  assert.ok(chooseRecovery(approaching, body, water)?.trip)
  assert.equal(chooseRecovery({ ...approaching, lastAction: { ...walk, distance: 0, state: 'blocked' } }, body, water)?.trip, undefined)
  assert.equal(chooseRecovery(approaching, body, { ...water, urgent: true }), undefined)
  assert.equal(chooseRecovery({ ...approaching, restSites: [], refuges: [] }, body, water), undefined)
})

test('un mieux provisoire ne justifie pas une attente indéfinie quand la douleur persiste sur place', () => {
  for (const sign of [-1, 1]) {
    const { w, h, brain, feel } = setup(false)
    Object.assign(h, { hunger: 20, thirst: 20, energy: 70, activity: 'acting' })
    feel(sign * 84, sign * 75)
    const memory = h.refuges?.[0]
    assert.ok(memory)
    const wait = brain.decide(perceive(w, h), () => 0.9)
    assert.deepEqual(wait, { type: 'idle', reason: 'thermalRelief' })
    h.activity = 'idle'
    feel(sign * 75, sign * 74.95)
    assert.equal(h.refuges?.[0].issue, 'worse')
    const after = brain.decide(perceive(w, h), () => 0.9)
    assert.ok(after.type !== 'idle' || after.reason !== 'thermalRelief')
    assert.ok(!h.spatialMemory.some(p => p.kind === (sign > 0 ? 'heatRelief' : 'coldRelief')))
    feel(sign * 74.95, sign * 60)
    assert.equal(h.refuges?.[0].issue, undefined, 'un nouveau soulagement permet une révision')
  }
})

test('une amélioration lente qui approche du seuil sûr et une simple traversée préservent le souvenir', () => {
  const { h, feel } = setup(false)
  h.activity = 'acting'
  feel(-84, -72)
  feel(-72, -72)
  assert.ok(h.refuges?.[0])
  assert.equal(h.refuges[0].issue, undefined)
  h.activity = 'idle'
  feel(-58, -57.2)
  assert.equal(h.refuges[0].issue, undefined)
  feel(-55, -54.99)
  assert.equal(h.refuges[0].issue, undefined)
})
