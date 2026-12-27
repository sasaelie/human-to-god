import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { generateWorld, createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { CAVE_CAPACITY, refreshCaveResidents, worldCaves } from '../src/engine/caves'
import { learnFromExposure, perceive, senseContext } from '../src/engine/systems/interactionSystem'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { recallStrength, maxRefuges } from '../src/engine/brain/refugeMemory'
import { rememberTerrain } from '../src/engine/illumination/explorationMemory'
import { chooseRecovery } from '../src/engine/illumination/recovery'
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
  assert.ok(d.type === 'move' && d.direction.x < 0 && d.reason === 'thermalRecall')
  assert.equal(recallStrength({ ...v, thermalLoad: 75 }, h.refuges![0]), 0)
  assert.equal(createFounder('human-2', 'Ena', h, () => 0.4).refuges, undefined)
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
