import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { createFounder } from '../src/engine/mapGenerator'
import { chooseOrdinarySurvey } from '../src/engine/ordinaryExploration'
import { provisionOptions } from '../src/engine/illumination/knownProvisions'
import { explorationRoute } from '../src/engine/illumination/routes'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { bearing, localPassages, maxPassages, recordPassage, sector, surveyCost, validPassages } from '../src/engine/brain/routeLearning'
import type { World } from '../src/types/simulation'

function path(illuminated: boolean): World {
  const pos = { x: 32.5, y: 1.5 }
  const human = createFounder('human-1', 'Ayo', pos, () => 1)
  Object.assign(human, { energy: 100, hunger: 0, thirst: 0 })
  const world: World = { width: 65, height: 3, elapsedSeconds: 30, seed: 8, randomState: 43, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Éperon', ...pos }],
    tiles: Array.from({ length: 195 }, (_, i) => i >= 65 && i < 130
      ? { biome: 'grass', island: 'main', elevation: 0 } : { biome: 'deep_water', elevation: -1, island: null }),
    humans: [human], resources: [], objects: [], animals: [] }
  if (illuminated) new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id })
  return world
}

for (const illuminated of [false, true]) test(`deux frontières égales, une autre sortie après des essais répétés · don ${illuminated}`, () => {
  const w = path(illuminated), h = w.humans[0]
  const route = () => {
    const view = perceive(w, h)
    return illuminated ? explorationRoute(view) : chooseOrdinarySurvey(view, { x: 0, y: 0 })
  }
  const first = route()
  assert.ok(first)
  const d = bearing(first.direction.x, first.direction.y)
  h.passages = [{ x: sector(h.x), y: sector(h.y), direction: d, trials: 16, at: 29 }]
  const next = route()
  assert.ok(next && next.direction.x * first.direction.x < 0)
  assert.deepEqual(route(), next)
  assert.equal(h.passages[0].trials, 16)
  const counts = localPassages(h)!
  counts[d] = 100
  assert.equal(localPassages(h)![d], 16)
})

test('un trajet de retour et un ordre rejeté ne sont pas des tentatives de prospection', () => {
  const w = path(false), h = w.humans[0], v = perceive(w, h)
  const brain = new NeuralLearningBrain()
  const back = { type: 'move', reason: 'recall', direction: { x: 1, y: 0 } } as const
  applyDecision(w, h, back, brain, () => 0)
  recordPassage(h, v, back)
  const rejected = { ...back, reason: 'explore', direction: { x: 0, y: 0 } } as const
  applyDecision(w, h, rejected, brain, () => 0)
  recordPassage(h, v, rejected)
  assert.equal(h.passages, undefined)
  const survey = { ...back, reason: 'explore' } as const
  applyDecision(w, h, survey, brain, () => 0)
  recordPassage(h, v, survey)
  assert.equal(localPassages(h)?.[0], 1)
  assert.equal(localPassages(h)?.[4], 0)
  assert.equal(surveyCost({ ...v, passageCounts: localPassages(h) }, { x: h.x + 1, y: h.y }, 1, 1), 0)
})

test('les tentatives sont bornées et les compteurs impossibles sont refusés à la reprise', () => {
  const w = path(false), h = w.humans[0]
  const brain = new NeuralLearningBrain()
  for (let i = 0; i < 50; i++) {
    h.x = Math.floor(i / 4) * 4 + 0.5
    w.elapsedSeconds++
    const v = perceive(w, h)
    const action = { type: 'move', reason: 'explore', direction: { x: Math.cos(i), y: Math.sin(i) } } as const
    applyDecision(w, h, action, brain, () => 0)
    recordPassage(h, v, action)
  }
  assert.equal(h.passages?.length, maxPassages)
  const valid = (list: unknown) => validPassages(list, w.width, w.height, w.elapsedSeconds)
  assert.ok(valid(h.passages))
  const p = h.passages![0]
  for (const change of [{ direction: 8 }, { x: -1 }, { at: Infinity }, { trials: 0 }, { trials: 1.5 }]) {
    assert.equal(valid([{ ...p, ...change }]), false)
  }
  assert.equal(valid([p, { ...p, at: p.at + 1 }]), false)
})

test('un même passage en cours ne pénalise pas le cap à chaque seconde de marche', () => {
  const w = path(true), h = w.humans[0], brain = new NeuralLearningBrain()
  const step = { type: 'move', reason: 'explore', direction: { x: 1, y: 0 } } as const
  for (let i = 0; i < 3; i++) {
    const view = perceive(w, h)
    applyDecision(w, h, step, brain, () => 1)
    recordPassage(h, view, step)
    assert.ok(h.lastAction?.kind === 'move')
    h.lastAction.distance = 0.6
    h.x += 0.6
    w.elapsedSeconds++
    assert.equal(h.passages?.[0].trials, 1)
    assert.equal(localPassages(h), undefined)
  }
  assert.ok(h.lastAction?.kind === 'move')
  h.lastAction.state = 'blocked'
  assert.equal(localPassages(h)?.[0], 1)
})

test('un trajet appris départage deux baies sans modifier le budget énergétique de leur trajet', () => {
  const w = path(true), h = w.humans[0]
  h.hunger = 60
  for (const [id, dx] of [['west', -3], ['east', 3]] as const) {
    w.resources.push({ id, x: h.x + dx, y: h.y, kind: 'berry_safe', regrowthRemaining: 0 })
  }
  const view = perceive(w, h)
  const west = provisionOptions({ ...view, routeEstimates: [-1, 0, 0, 0, 1, 0, 0, 0] }).food
  const east = provisionOptions({ ...view, routeEstimates: [1, 0, 0, 0, -1, 0, 0, 0] }).food
  assert.equal(west.best?.target.id, 'west')
  assert.equal(east.best?.target.id, 'east')
  const baseline = provisionOptions(view).food
  assert.ok(west.best && east.best && baseline.best)
  assert.ok(Math.abs(west.best.cost - baseline.best.cost) < 1e-10)
  assert.ok(Math.abs(east.best.cost - baseline.best.cost) < 1e-10)
  assert.deepEqual(east.returnSupply, baseline.returnSupply)
  assert.deepEqual(west.returnSupply, baseline.returnSupply)
})

test('un besoin critique ou une exposition dangereuse suspend les primes sans effacer les essais', () => {
  for (const change of [{ health: 20 }, { energy: 16 }, { hunger: 99 }, { thirst: 98 }, { thermalLoad: -60 }, { thermalLoad: 80 }]) {
    const w = path(true), h = w.humans[0]
    h.passages = [{ x: sector(h.x), y: sector(h.y), direction: 0, trials: 8, at: 29 }]
    assert.ok(perceive(w, h).passageCounts)
    Object.assign(h, change)
    const v = perceive(w, h)
    assert.equal(v.passageCounts, undefined)
    assert.equal(h.passages[0].trials, 8)
    const step = { x: v.x + 1, y: v.y }
    assert.equal(surveyCost({ ...v, passageCounts: [8], routeEstimates: [1] }, step, 0, 1), -1)
  }
})
