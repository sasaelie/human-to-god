import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import { deliberate } from '../src/engine/illumination/deliberate'
import { outlook } from '../src/engine/brain/outlook'
import { bodySignals, injuryForecast } from '../src/engine/brain/bodySignals'
import { shelteredCave } from '../src/engine/caves'
import { THERMAL_STRAIN_DAMAGE } from '../src/engine/vitals'

function winter() {
  const pos = { x: 7.5, y: 7.5 }
  const h = createFounder('human-1', 'Uma', pos, () => 0.7)
  const width = 24, height = 16
  const w: World = { width, height, elapsedSeconds: 0, randomState: 43, seed: 70, nextHumanId: 2, maxGeneration: 1,
    humans: [h], islands: [{ id: 'main', name: 'Rive', ...pos }], resources: [], animals: [], objects: [],
    weatherControl: 'wet', tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })) }
  w.tiles[7 * width + 11].biome = 'rock'
  const g = new SimulationEngine(w)
  g.usePower({ power: 'illuminate', humanId: h.id })
  Object.assign(h, { energy: 43, hunger: 98, thirst: 14, thermalLoad: -72, wetness: 100 })
  return { h, w, g }
}

test('la prévision compte chaque seconde une fois et ne crédite aucune ration avant son acquisition', () => {
  const { w, h } = winter()
  const v = { ...perceive(w, h), restHere: undefined }
  const body = bodySignals(v)
  const exact = injuryForecast(body, 15)
  const a = outlook(v, body)
  assert.ok(Math.abs(a.loss - exact.total) < 1e-8)
  const b = outlook(v, body, { relief: { after: 4, nutrition: 35 } })
  const c = outlook(v, body, { relief: { after: 16, nutrition: 35 } })
  assert.ok(b.loss < a.loss && b.loss > exact.exposure)
  assert.deepEqual(c, a)
  const warm = { after: 0, seconds: 15, equilibrium: 0, sleepRate: 1 }
  const d = outlook(v, body, { stop: warm })
  assert.ok(d.loss > 0 && d.loss < b.loss)
  assert.equal(d.energy, v.energy + 15)
  assert.ok(outlook(v, body, { stop: { ...warm, after: 6 } }).loss > d.loss)
  assert.equal(h.thermalLoad, -72)
})

test('une recherche sans piste laisse le temps de rejoindre un vrai refuge puis de le quitter', () => {
  const { w, g, h } = winter()
  const first = deliberate(perceive(w, h))
  assert.ok(first?.type === 'move' && first.reason === 'anticipateExposure' && first.direction.x > 0)
  g.advance(8)
  assert.ok(shelteredCave(w, h))
  assert.ok(Math.abs(h.thermalLoad ?? 0) < THERMAL_STRAIN_DAMAGE)
  assert.equal(h.activity, 'sleeping')
  assert.ok(h.energy > 43)
  h.thirst = 97
  w.tiles[w.width * 7 + 5].freshwater = 'spring'
  w.hydrologyVersion = 2
  g.advance(1)
  assert.ok(!shelteredCave(w, h))
  assert.ok((h.thirst ?? 100) < 100)
  g.advance(2)
  assert.ok((h.thirst ?? 100) < 80)
  assert.ok(!shelteredCave(w, h))
})

test('un repas à portée et une source menacée par le délai de retour restent prioritaires', () => {
  const { w, h } = winter()
  w.resources.push({ id: 'fruit', kind: 'berry_safe', x: h.x, y: h.y + 1, regrowthRemaining: 0 })
  assert.deepEqual(deliberate(perceive(w, h)), { type: 'interact', targetId: 'fruit' })
  w.resources.length = 0
  h.thirst = 94
  w.tiles[w.width * 7 + 1].freshwater = 'spring'
  w.hydrologyVersion = 2
  const step = deliberate(perceive(w, h))
  assert.ok(step?.type === 'move' && step.direction.x < 0 && step.reason === 'approach')
})
