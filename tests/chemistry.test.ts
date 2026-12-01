import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { generateWorld } from '../src/engine/mapGenerator'
import { updateChemistry } from '../src/engine/chemistry'
import type { WeatherConditions } from '../src/engine/climate'
import type { MaterialObject } from '../src/types/materials'
import type { BrinePool } from '../src/types/chemistry'

const dry: WeatherConditions = { season: 'summer', weather: 'clear', temperature: 30 }
const rain: WeatherConditions = { season: 'summer', weather: 'rain', temperature: 20 }

test('à température égale, une masse d’air sèche accélère l’évaporation et le séchage des fibres', () => {
  const world = generateWorld(319)
  const spot = world.humans[0]
  world.objects = [{ id: 'object-1', parts: [{ id: 'object-1', kind: 'fiber', mass: 0.1 }],
    location: { kind: 'ground', x: spot.x, y: spot.y }, wetness: 0.8, abrasion: 0 }]
  const humid = structuredClone(world)
  updateChemistry(world, 2, { ...dry, relativeHumidity: 20 })
  updateChemistry(humid, 2, { ...dry, relativeHumidity: 90 })
  assert.ok(world.brinePools![0].waterKg < humid.brinePools![0].waterKg)
  assert.ok(world.objects[0].wetness < humid.objects![0].wetness)
})

test('la saumure cristallise au séchage puis la pluie dissout les cristaux en conservant le sel', () => {
  const world = generateWorld(82)
  const point = world.humans[0]
  world.objects = []
  world.nextObjectId = 1
  const pool: BrinePool = { id: 'brine-1', x: point.x, y: point.y, waterKg: 3, dissolvedSaltKg: 0.7, capacityKg: 30 }
  world.brinePools = [pool]
  const saltMass = () => pool.dissolvedSaltKg + (pool.runoffSaltKg ?? 0) +
    (world.objects ?? []).flatMap(object => object.parts).filter(part => part.kind === 'salt')
      .reduce((sum, part) => sum + part.mass, 0)
  updateChemistry(world, 20, dry)
  assert.ok(world.objects.some(object => object.parts.some(part => part.kind === 'salt')))
  assert.ok(Math.abs(saltMass() - 0.7) < 1e-8)
  const crystals = saltMass() - pool.dissolvedSaltKg
  updateChemistry(world, 20, rain)
  assert.ok(saltMass() - pool.dissolvedSaltKg < crystals)
  assert.ok(Math.abs(saltMass() - 0.7) < 1e-8)
})

test('le bois réellement exposé au feu se transforme en charbon et matière libérée, avec masse suivie', () => {
  const world = generateWorld(85)
  const point = world.humans[0]
  const object: MaterialObject = { id: 'object-1', parts: [{ id: 'object-1', kind: 'branch', mass: 2 }],
    location: { kind: 'ground', x: point.x, y: point.y }, wetness: 0, abrasion: 0 }
  world.objects = [object]
  world.brinePools = []
  const cell = Math.floor(point.y) * world.width + Math.floor(point.x)
  world.fires = [{ cell, intensity: 1, fuel: 1 }]
  updateChemistry(world, 4, dry)
  assert.equal(object.parts[0].kind, 'branch')
  updateChemistry(world, 1, dry)
  assert.equal(object.parts[0].kind, 'charcoal')
  assert.ok(Math.abs(object.parts[0].mass + (world.emittedMatterKg ?? 0) - 2) < 1e-8)
})

test('un bois humide ou hors du foyer garde sa masse et ne produit pas de charbon', () => {
  const world = generateWorld(85)
  const point = world.humans[0]
  world.objects = [{ id: 'object-1', parts: [{ id: 'object-1', kind: 'branch', mass: 2 }],
    location: { kind: 'ground', x: point.x, y: point.y }, wetness: 1, abrasion: 0 }]
  world.brinePools = []
  world.fires = [{ cell: Math.floor(point.y) * world.width + Math.floor(point.x), intensity: 1, fuel: 1 }]
  updateChemistry(world, 20, rain)
  assert.equal(world.objects[0].parts[0].kind, 'branch')
  assert.equal(world.objects[0].parts[0].mass, 2)
  assert.equal(world.emittedMatterKg, undefined)
})

test('dissoudre la première partie saline conserve l’identité de la pierre assemblée', () => {
  const world = generateWorld(86)
  const point = world.humans[0]
  world.brinePools = [{ id: 'brine-1', x: point.x, y: point.y,
    waterKg: 20, dissolvedSaltKg: 0, capacityKg: 30 }]
  world.objects = [{ id: 'object-1', parts: [
    { id: 'object-1', kind: 'salt', mass: 0.3 },
    { id: 'object-2', kind: 'stone', mass: 1 },
  ], location: { kind: 'ground', x: point.x, y: point.y }, wetness: 0, abrasion: 0 }]
  updateChemistry(world, 1, rain)
  assert.equal(world.objects.length, 1)
  assert.equal(world.objects[0].id, 'object-2')
  assert.deepEqual(world.objects[0].parts.map(part => part.id), ['object-2'])
  assert.ok(Math.abs(world.brinePools[0].dissolvedSaltKg - 0.3) < 1e-8)
})

test('la pluie fait déborder une mare pleine et le sel transporté est comptabilisé', () => {
  const world = generateWorld(86)
  const point = world.humans[0]
  const pool: BrinePool = { id: 'brine-1', x: point.x, y: point.y,
    waterKg: 30, dissolvedSaltKg: 0.7, capacityKg: 30 }
  world.brinePools = [pool]
  world.objects = []
  updateChemistry(world, 20, rain)
  assert.equal(pool.waterKg, 30)
  assert.ok((pool.runoffSaltKg ?? 0) > 0)
  assert.ok(Math.abs(pool.dissolvedSaltKg + (pool.runoffSaltKg ?? 0) - 0.7) < 1e-8)
})

test('la pluie mouille les matériaux et un temps sec les fait sécher', () => {
  const world = generateWorld(85)
  const point = world.humans[0]
  const object: MaterialObject = { id: 'object-1', parts: [{ id: 'object-1', kind: 'fiber', mass: 0.1 }],
    location: { kind: 'ground', x: point.x, y: point.y }, wetness: 0, abrasion: 0 }
  world.objects = [object]
  world.brinePools = []
  world.fires = []
  updateChemistry(world, 10, rain)
  const wet = object.wetness
  assert.ok(wet > 0)
  updateChemistry(world, 5, dry)
  assert.ok(object.wetness < wet)
})

test('un objet posé dans une mare contenant de l’eau se mouille même par temps sec', () => {
  const world = generateWorld(319)
  const pool = world.brinePools?.[0]
  assert.ok(pool)
  const object: MaterialObject = { id: 'object-10001', parts: [{ id: 'object-10001', kind: 'branch', mass: 0.4 }],
    location: { kind: 'ground', x: pool.x, y: pool.y }, wetness: 0.4, abrasion: 0 }
  world.objects = [object]
  updateChemistry(world, 1, dry)
  assert.ok(pool.waterKg > 0)
  assert.ok(object.wetness > 0.4)
})

test('une source créée dans une mare renouvelle son eau et dilue le sel au lieu de laisser sécher le bassin', () => {
  const world = generateWorld(319)
  const pool = world.brinePools?.[0]
  assert.ok(pool)
  const cell = Math.floor(pool.y) * world.width + Math.floor(pool.x)
  world.tiles[cell] = { ...world.tiles[cell], freshwater: 'spring' }
  const saltBefore = pool.dissolvedSaltKg
  for (let i = 0; i < 200; i++) updateChemistry(world, 1, dry)
  assert.ok(pool.waterKg > 20)
  assert.ok(pool.dissolvedSaltKg < saltBefore)
  assert.ok(Math.abs(pool.dissolvedSaltKg + (pool.runoffSaltKg ?? 0) - saltBefore) < 1e-8)
})

test('un assemblage intercepte la pluie pour un objet dessous sans se protéger lui-même', () => {
  const world = generateWorld(85)
  const point = world.humans[0]
  const roof: MaterialObject = { id: 'object-1', parts: [
    { id: 'object-1', kind: 'branch', mass: 0.6 },
    { id: 'object-2', kind: 'hide', mass: 1.4, species: 'deer' },
  ], location: { kind: 'ground', x: point.x, y: point.y }, wetness: 0, abrasion: 0 }
  const stone: MaterialObject = { id: 'object-3', parts: [{ id: 'object-3', kind: 'stone', mass: 0.5 }],
    location: { kind: 'ground', x: point.x, y: point.y }, wetness: 0, abrasion: 0 }
  world.objects = [roof, stone]
  world.brinePools = []
  world.fires = []
  updateChemistry(world, 4, rain)
  assert.ok(roof.wetness > 0)
  assert.ok(stone.wetness < roof.wetness)
})

test('une foudre dans une mare remplie touche son eau sans enflammer le fond', async () => {
  const { SimulationEngine } = await import('../src/engine/SimulationEngine')
  const world = generateWorld(319)
  const pool = world.brinePools?.[0]
  assert.ok(pool)
  const engine = new SimulationEngine(world)
  engine.setSpeed(0)
  const before = pool.waterKg
  const result = engine.usePower({ power: 'smite', point: pool, radius: 0.1, terrainOnly: true })
  assert.equal(result.message, 'La foudre frappe la surface de l’eau.')
  assert.equal(pool.waterKg, before)
  assert.ok(!world.fires?.some(fire =>
    fire.cell === Math.floor(pool.y) * world.width + Math.floor(pool.x)))
})
