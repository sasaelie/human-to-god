import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { climateOf } from '../src/engine/climate'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'

test('arrêter la pluie change le ciel en pause, puis le terrain sèche avec le temps', () => {
  const world = generateWorld(42)
  world.elapsedSeconds = 16
  const engine = new SimulationEngine(world)
  const cell = world.tiles.findIndex(tile => tile.biome === 'forest' && !tile.freshwater)
  const point = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
  const strike = { power: 'smite', point, radius: 0, terrainOnly: true } as const
  engine.usePower({ power: 'weather', mode: 'wet' })
  assert.equal(climateOf(world).weather, 'rain')
  engine.advance(21)
  const wet = world.surfaceMoisture ?? 0
  assert.ok(wet >= 0.95)
  engine.setSpeed(0)
  engine.usePower({ power: 'weather', mode: 'dry' })
  assert.equal(climateOf(world).weather, 'clear')
  engine.advance(45)
  assert.equal(world.surfaceMoisture, wet)
  assert.ok(engine.usePower(strike).ok)
  assert.equal(world.fires?.length ?? 0, 0)
  engine.setSpeed(1)
  engine.advance(1)
  assert.ok((world.surfaceMoisture ?? 0) > 0 && (world.surfaceMoisture ?? 0) < wet)
  engine.advance(65)
  assert.equal(world.surfaceMoisture, 0)
  assert.ok(engine.usePower(strike).ok)
  assert.ok(world.fires?.some(fire => fire.cell === cell))
})
