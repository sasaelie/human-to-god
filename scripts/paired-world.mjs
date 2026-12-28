// Compare paired starts without a language model. Only the copy of the
// starting world crosses the version boundary. Never touch browser storage.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)

export function load(folder) {
  const root = resolve(folder)
  const { generateWorld } = require(root + '/engine/mapGenerator.js')
  const { SimulationEngine } = require(root + '/engine/SimulationEngine.js')
  const { isValidWorld } = require(root + '/storage/validateWorld.js')
  return { generateWorld, SimulationEngine, isValidWorld }
}

export function loadBrain(folder) {
  const root = resolve(folder)
  const { NeuralLearningBrain } = require(root + '/engine/brain/NeuralLearningBrain.js')
  const { PHYSIOLOGY, TICK_SECONDS } = require(root + '/engine/constants.js')
  const { terrainCell } = require(root + '/engine/illumination/explorationMemory.js')
  return { ...load(folder), NeuralLearningBrain, terrainCell,
    criticalNeed: PHYSIOLOGY.criticalNeed, tick: TICK_SECONDS }
}

export function start(engine, seed, layout) {
  const world = engine.generateWorld(seed, layout)
  const game = new engine.SimulationEngine(world)
  assert.equal(world.humans.length, 3)
  const cx = world.humans.reduce((sum, h) => sum + h.x, 0) / 3
  const cy = world.humans.reduce((sum, h) => sum + h.y, 0) / 3
  const occupied = [...world.humans, ...world.animals, ...world.resources]
  let best = Infinity, point
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i]
    if (!tile.island || tile.freshwater || !['grass', 'forest', 'sand'].includes(tile.biome)) continue
    const x = i % world.width + 0.5, y = Math.floor(i / world.width) + 0.5
    const d = Math.hypot(x - cx, y - cy)
    if (d >= best || occupied.some(p => Math.hypot(x - p.x, y - p.y) < 3.61)) continue
    point = { x, y }
    best = d
  }
  assert.ok(point)
  assert.ok(game.usePower({ power: 'spawn_human', point }).ok)
  assert.ok(game.usePower({ power: 'illuminate', humanId: world.humans[0].id }).ok)
  assert.equal(world.humans.length, 4)
  assert.equal(world.humans.filter(h => h.illuminatedAtAge !== undefined).length, 1)
  return JSON.parse(JSON.stringify(world))
}
