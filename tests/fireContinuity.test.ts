import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deleteDB } from 'idb'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { caveAt, worldCaves } from '../src/engine/caves'
import { TICK_SECONDS } from '../src/engine/constants'
import { ASTEROID_FALL_SECONDS, cellAt, seaCell, WAVE_STEP_SECONDS } from '../src/engine/disasterTerrain'
import { updateDisasters } from '../src/engine/disasters'
import { flameWarmthAt, updateBodyExposure } from '../src/engine/exposure'
import { beginFireStep } from '../src/engine/fireSystem'
import { updateHearths } from '../src/engine/hearth'
import { HUT_COVER_KG, HUT_FRAME_KG, hutComplete } from '../src/engine/hutStructure'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { depositMaterial, equipNewHide } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { interceptBite, useTool } from '../src/engine/toolSystem'
import { WorldStorage } from '../src/storage/worldStorage'
import { isValidWorld } from '../src/storage/validateWorld'
import type { Position, World } from '../src/types/simulation'

const still: AgentBrain = { decide: () => ({ type: 'idle' }), learn: previous => ({ ...previous }) }
const clock = { speed: 0, remainder: 0 } as const

function clearing() {
  const world = generateWorld(319)
  const cell = world.tiles.findIndex(tile => tile.island === 'main' && tile.biome === 'grass' && !tile.freshwater)
  const point = { x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 }
  const person = world.humans[0]
  Object.assign(person, point)
  Object.assign(world, { objects: [], brinePools: [], weatherControl: 'dry', fires: [], fireStonesSeeded: true })
  return { world, person, point, cell }
}

function lightHearth(world: World, point: Position) {
  for (let i = 0; i < 2; i++) depositMaterial(world, 'stone', point)!.parts[0].fireStone = true
  depositMaterial(world, 'branch', point)
  updateHearths(world, TICK_SECONDS)
  assert.equal(world.fires?.[0]?.fuel, 0.45)
}

test('réserver le bois froid à la fabrication et conserver un ancien brassard allumé après combustion et reprise', async t => {
  const { world, person, point } = clearing()
  lightHearth(world, point)
  const branch = depositMaterial(world, 'branch', point, 0.45, 'arbre-d-origine')!
  updateHearths(world, TICK_SECONDS)
  assert.ok(branch.parts[0].lit)
  assert.equal(useTool(world, person, { type: 'makeGuard' }, () => 0), undefined)

  // An older version allowed this same burning branch to be equipped.
  person.barkGuard = true
  branch.location = { kind: 'carried', humanId: person.id, tool: 'barkGuard' }
  const name = 'htg-reprise-brassard-allume'
  const writer = new WorldStorage(name), reader = new WorldStorage(name), result = new WorldStorage(name)
  t.after(async () => {
    await Promise.all([writer.close(), reader.close(), result.close()])
    await deleteDB(name)
  })
  assert.ok(isValidWorld(world))
  await writer.load()
  await writer.save({ world, clock })
  const resumed = await reader.load()
  assert.ok(resumed)
  const carrier = resumed.world.humans.find(human => human.id === person.id)!
  const equipped = resumed.world.objects!.find(object => object.id === branch.id)!
  assert.ok(equipped.parts[0].lit && carrier.barkGuard)
  const mass = equipped.parts[0].mass
  const emitted = resumed.world.emittedMatterKg ?? 0
  updateHearths(resumed.world, 180)
  assert.deepEqual(equipped.location, { kind: 'ground', x: carrier.x, y: carrier.y })
  assert.equal(interceptBite(resumed.world, carrier), false)
  assert.equal(equipped.parts[0].kind, 'charcoal')
  assert.equal(equipped.parts[0].sourceId, branch.parts[0].sourceId)
  assert.ok(Math.abs((resumed.world.emittedMatterKg ?? 0) - emitted + equipped.parts[0].mass - mass) < 1e-10)
  await reader.save({ world: resumed.world, clock })
  assert.deepEqual((await result.load())?.world.objects?.find(object => object.id === branch.id), equipped)
})

test('l’extinction par l’eau rend au sol le bois restant et la combustion complète comptabilise ses émissions', () => {
  const { world, point } = clearing()
  lightHearth(world, point)
  const dry = structuredClone(world), source = structuredClone(world), waterAtStart = structuredClone(world)
  beginFireStep(dry, 90, () => 1)
  assert.equal(dry.emittedMatterKg, 0.45)
  assert.equal(dry.fires?.length, 0)
  assert.ok(new SimulationEngine(source, still).usePower({ power: 'spawn_spring', point, radius: 0 }).ok)
  // The same constraint also applies when the water was present before the tick started.
  waterAtStart.tiles[cellAt(waterAtStart, point)].freshwater = 'river'
  beginFireStep(waterAtStart, TICK_SECONDS, () => 1)
  for (const wet of [source, waterAtStart]) {
    assert.ok(isValidWorld(wet))
    assert.equal(wet.fires?.length ?? 0, 0)
    const wood = wet.objects?.find(object => object.parts[0].kind === 'branch')
    assert.ok(wood)
    assert.deepEqual(wood.location, { kind: 'ground', ...point })
    assert.equal(wood.wetness, 1)
    assert.equal(wood.parts[0].lit, undefined)
    assert.equal(wood.parts[0].mass + (wet.emittedMatterKg ?? 0), 0.45)
  }
})

test('un tsunami et un impact en mer laissent le combustible humide dans le monde', () => {
  const { world } = clearing()
  const site = world.tiles.findIndex((tile, cell) => tile.island === 'main' && !tile.freshwater && tile.elevation < 0.15 &&
    cell % world.width > 0 && seaCell(world, cell - 1))
  assert.ok(site > 0)
  const coast = { x: site % world.width + 0.5, y: Math.floor(site / world.width) + 0.5 }
  const sea = { x: coast.x - 1, y: coast.y }
  lightHearth(world, coast)
  const wave = structuredClone(world), impact = structuredClone(world)
  assert.ok(new SimulationEngine(wave, still).usePower({ power: 'tsunami', point: sea, radius: 0, charge: 1 }).ok)
  assert.ok(new SimulationEngine(impact, still).usePower({ power: 'asteroid', point: sea, radius: 0, charge: 0.25 }).ok)
  updateDisasters(wave, WAVE_STEP_SECONDS)
  updateDisasters(impact, ASTEROID_FALL_SECONDS)
  for (const wet of [wave, impact]) {
    assert.equal(wet.fires?.length, 0)
    const wood = wet.objects?.find(object => object.parts[0].kind === 'branch')
    assert.ok(wood)
    assert.equal(wood.parts[0].mass, 0.45)
    assert.equal(wood.wetness, 1)
    assert.deepEqual(wood.location, { kind: 'ground', ...(wet === wave ? sea : coast) })
  }
})

test('une source éteint immédiatement une branche portée, même lorsque la partie est en pause', () => {
  const { world, person, point } = clearing()
  const hearth = { x: point.x + 1, y: point.y }
  lightHearth(world, hearth)
  const torch = depositMaterial(world, 'branch', hearth)!
  updateHearths(world, TICK_SECONDS)
  assert.ok(torch.parts[0].lit)
  torch.location = { kind: 'carried', humanId: person.id }
  const mass = torch.parts[0].mass
  const engine = new SimulationEngine(world, still, clock)
  assert.ok(engine.usePower({ power: 'spawn_spring', point, radius: 0 }).ok)
  assert.equal(torch.parts[0].lit, undefined)
  assert.equal(torch.parts[0].mass, mass)
  assert.equal(torch.wetness, 1)
  assert.equal(engine.clock.speed, 0)
})

test('un astéroïde soulève l’eau d’une mare et creuse le sol sec ou traversé par un exutoire', () => {
  const { world, point } = clearing()
  const hearth = { x: point.x + 1, y: point.y }
  lightHearth(world, hearth)
  const dry = structuredClone(world), source = structuredClone(world), pool = structuredClone(world)
  const engine = new SimulationEngine(source, still)
  assert.ok(engine.usePower({ power: 'spawn_spring', point, radius: 0 }).ok)
  pool.brinePools = [{ id: 'brine-test', ...point, waterKg: 20, capacityKg: 30, dissolvedSaltKg: 0.7 }]
  for (const copy of [dry, source, pool]) {
    assert.ok(new SimulationEngine(copy, still).usePower({ power: 'asteroid', point, radius: 0, charge: 0.25 }).ok)
    updateDisasters(copy, ASTEROID_FALL_SECONDS)
  }
  assert.equal(dry.craters?.length, 1)
  assert.equal(source.craters?.length, 1)
  assert.equal(dry.fires?.find(fire => fire.hearth)?.fuel, 0.45)
  assert.equal(source.fires?.find(fire => fire.hearth)?.fuel, 0.45)
  assert.equal(pool.craters, undefined)
  assert.equal(pool.fires?.length, 0)
  const wetStock = pool.objects?.find(object => object.parts[0].kind === 'branch')
  assert.ok(wetStock)
  assert.deepEqual(wetStock.location, { kind: 'ground', ...hearth })
  assert.equal(wetStock.parts[0].mass, 0.45)
  assert.equal(wetStock.wetness, 1)
})

test('la cuisson, la carbonisation, les dégâts et le bois construit partagent la chaleur du dernier centième de seconde', () => {
  const { world, person, point, cell } = clearing()
  world.animals = []
  world.resources = []
  const meat = depositMaterial(world, 'meat', point)!
  meat.parts[0].cooked = 0.997
  const branch = depositMaterial(world, 'branch', point)!
  branch.parts[0].fragmentOf = 'bois-d-origine'
  branch.parts[0].heatExposure = 4.985
  const hut = { id: 'hut-' + cell, builderId: person.id, ...point, frameKg: 4, coverKg: 1, residents: [] }
  world.huts = [hut]
  const cold = structuredClone(world)
  world.fires = [{ cell, fuel: 0.00006, hearth: true, intensity: 1 }]
  new SimulationEngine(world, still).advance(TICK_SECONDS)
  new SimulationEngine(cold, still).advance(TICK_SECONDS)

  const dose = 0.01 * 0.5 // The flame falls from full intensity to zero over 0.01 s.
  assert.ok(Math.abs((meat.parts[0].cooked ?? 0) - (0.997 + dose / 5)) < 1e-10)
  assert.equal(branch.parts[0].kind, 'branch')
  assert.ok(Math.abs((branch.parts[0].heatExposure ?? 0) - (4.985 + dose)) < 1e-10)
  assert.ok(Math.abs(hut.frameKg - (4 - dose * 0.18)) < 1e-10)
  assert.ok(Math.abs(hut.coverKg - (1 - dose * 0.09)) < 1e-10)
  assert.ok(Math.abs((world.emittedMatterKg ?? 0) - (0.00006 + dose * 0.27)) < 1e-10)
  assert.ok(Math.abs(cold.humans[0].health - person.health - dose * 12) < 1e-10)
  assert.equal(world.fires?.length, 0)
})

test('la fumée d’un foyer à bout de combustible ventile pendant le reste du pas', () => {
  const { world } = clearing()
  const cave = worldCaves(world)[0]
  assert.ok(cave)
  const point = [{ x: cave.x, y: cave.y - 1 }, { x: cave.x - 1, y: cave.y }, cave]
    .find(spot => caveAt(world, spot.x, spot.y) && !world.tiles[cellAt(world, spot)].freshwater)!
  assert.ok(point)
  const cell = cellAt(world, point)
  world.fires = [{ cell, fuel: 0.00006, hearth: true, intensity: 1 }]
  const long = structuredClone(world)
  long.fires![0].fuel = 0.3
  new SimulationEngine(world, still).advance(TICK_SECONDS)
  new SimulationEngine(long, still).advance(TICK_SECONDS)
  const short = world.caveSmoke?.[cave.id] ?? 0
  assert.ok(short > 0 && short < (long.caveSmoke?.[cave.id] ?? 0) / 5)
  assert.equal(world.fires.length, 0)
})

test('la chaleur ressentie tient compte de ce qui a brûlé même si le feu n’est plus visible', () => {
  const { world, person, point, cell } = clearing()
  person.x = point.x + 1
  person.thermalLoad = -28
  const cold = structuredClone(world), steady = structuredClone(world)
  world.fires = [{ cell, fuel: 0.00006, hearth: true, intensity: 1 }]
  steady.fires = [{ cell, fuel: 0.3, hearth: true, intensity: 1 }]
  const partial = beginFireStep(world, TICK_SECONDS, () => 1)
  assert.ok(partial)
  assert.equal(flameWarmthAt(world, person), 0)
  assert.ok(Math.abs(flameWarmthAt(world, person, partial) - 1.35) < 1e-10)
  const winter = { season: 'winter', temperature: -19, weather: 'clear', windKph: 0 } as const
  updateBodyExposure(world, person, winter, TICK_SECONDS, false, partial)
  updateBodyExposure(cold, cold.humans[0], winter, TICK_SECONDS, false, null)
  updateBodyExposure(steady, steady.humans[0], winter, TICK_SECONDS, false, beginFireStep(steady, TICK_SECONDS, () => 1))
  assert.ok(person.thermalLoad < (steady.humans[0].thermalLoad ?? 0))
  assert.ok(person.thermalLoad > (cold.humans[0].thermalLoad ?? 0))
})

test('un feu hors de portée ne change ni l’instant ni le lieu d’un décès de faim', () => {
  const { world, person, point } = clearing()
  const hide = equipNewHide(world, person, 'wolf', 'animal-test-origin')!
  const guard = depositMaterial(world, 'branch', person, 0.45, 'tree-test-origin')!
  const made = useTool(world, person, { type: 'makeGuard' }, () => 0)
  assert.ok(made && 'capacityGained' in made && made.capacityGained === 1)
  Object.assign(person, { health: 0.0005, hunger: 100, thirst: 0 })
  const farCell = world.tiles.findIndex((tile, cell) => tile.island === 'main' && tile.biome === 'grass' && !tile.freshwater &&
    Math.hypot(cell % world.width + 0.5 - point.x, Math.floor(cell / world.width) + 0.5 - point.y) > 25)
  assert.ok(farCell >= 0)
  const cold = structuredClone(world), warmElsewhere = structuredClone(world)
  warmElsewhere.fires = [{ cell: farCell, fuel: 1, hearth: true, intensity: 1 }]
  const walker: AgentBrain = { ...still, decide: () => ({ type: 'move', direction: { x: 1, y: 0 }, reason: 'explore' }) }
  for (const copy of [cold, warmElsewhere]) new SimulationEngine(copy, walker).advance(TICK_SECONDS)
  const death = cold.familyArchive?.find(entry => entry.id === person.id)?.death
  assert.ok(death && death.cause === 'de faim' && death.at > 0 && death.at < TICK_SECONDS)
  const body = cold.remains?.find(entry => entry.sourceId === person.id)
  assert.ok(body && body.x > point.x)
  assert.deepEqual(warmElsewhere.familyArchive?.find(entry => entry.id === person.id)?.death, death)
  assert.deepEqual(warmElsewhere.remains?.find(entry => entry.sourceId === person.id), body)
  for (const piece of [hide, guard]) {
    const drop = cold.objects?.find(item => item.id === piece.id)
    assert.ok(drop?.location.kind === 'ground')
    assert.equal(drop.location.x, body.x)
    assert.equal(drop.location.y, body.y)
    assert.deepEqual(drop.parts, piece.parts)
    assert.deepEqual(warmElsewhere.objects?.find(item => item.id === piece.id), drop)
  }
  assert.ok(isValidWorld(cold) && isValidWorld(warmElsewhere))
})

test('la naissance consulte la cabane après les dégâts réellement reçus dans le pas', () => {
  const { world, point, cell } = clearing()
  world.animals = []
  world.humans = Array.from({ length: 5 }, (_, i) => {
    const human = createFounder(`human-${i + 1}`, `Témoin ${i + 1}`, { x: point.x + 0.75, y: point.y + i * 0.04 }, () => 0.5)
    Object.assign(human, { energy: 100, hunger: 0, thirst: 0, nextDecisionAt: 1, sex: i === 1 ? 'female' : 'male' })
    return human
  })
  world.nextHumanId = 6
  const [first, second] = world.humans
  first.courtship = { targetId: second.id, at: 0, healthAtChoice: first.health }
  second.courtship = { targetId: first.id, at: 0, healthAtChoice: second.health }
  world.huts = [{ ...point, id: 'hut-' + cell, builderId: first.id, frameKg: HUT_FRAME_KG, coverKg: HUT_COVER_KG, residents: [] }]
  const intact = structuredClone(world)
  world.fires = [{ cell, fuel: 0.00006, hearth: true, intensity: 1 }]
  for (const copy of [world, intact]) new SimulationEngine(copy, still).advance(TICK_SECONDS)
  assert.equal(world.fires?.length, 0)
  assert.equal(hutComplete(world.huts[0]), false)
  assert.deepEqual(world.humans.find(human => human.parentIds)?.parentIds, [first.id, second.id])
  assert.equal(hutComplete(intact.huts![0]), true)
  assert.equal(intact.humans.length, 5)
})
