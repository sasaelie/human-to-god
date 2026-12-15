import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { climateOf } from '../src/engine/climate'
import { updateBodyExposure, coverAt } from '../src/engine/exposure'
import { plantTree, treeBranchSource } from '../src/engine/forest'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { depositMaterial } from '../src/engine/materials'
import { applyHutWork, canEnterHut, hasHutSpaceForNewborn, HUT_COVER_KG, HUT_FRAME_KG, hutComplete,
  hutOccupants, observeHuts, ordinaryHutOption, refreshHuts, validHuts, type Hut } from '../src/engine/illumination/huts'
import { moveHuman } from '../src/engine/systems/humanMovement'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { workedPiece } from '../src/engine/brain/visibleResources'
import { recordLocationSightings } from '../src/engine/brain/resourceSightings'
import { recordIntention } from '../src/engine/illumination/mind'
import { isValidWorld } from '../src/storage/validateWorld'
import { WorldStorage } from '../src/storage/worldStorage'
import type { World } from '../src/types/simulation'

const center = { x: 7.5, y: 7.5 }
function camp(): World {
  const human = createFounder('human-1', 'Ayo', center, () => 0.7)
  Object.assign(human, { energy: 100, age: 30, hunger: 0, thirst: 0, health: 100 })
  return { width: 18, height: 18, calendar: { version: 2, legacyUntil: 0 }, elapsedSeconds: 0, seed: 8, randomState: 43,
    humans: [human], islands: [{ id: 'main', name: 'Camp', ...center }], resources: [], animals: [], nextHumanId: 2,
    maxGeneration: 1, weatherControl: 'dry', objects: [], hydrologyVersion: 1,
    tiles: Array.from({ length: 18 ** 2 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })) }
}
function finished(world: World): Hut {
  const hut = { ...center, id: 'hut-' + (7 * world.width + 7), frameKg: HUT_FRAME_KG, coverKg: HUT_COVER_KG,
    residents: [], builderId: world.humans[0].id }
  world.huts = [hut]
  return hut
}

test('la cabane se construit sans ordre du joueur à partir de bois et de fibres réellement prélevés', () => {
  const world = camp()
  const tree = plantTree(world, { x: 10.5, y: 8.5 }, 'oak', 'giant')
  assert.ok(tree.id)
  const before = treeBranchSource(world, tree.id)!.availableKg
  world.tiles[7 * world.width + 5].freshwater = 'spring'
  for (const [i, x] of [5.5, 6.5, 7.5, 8.5, 9.5].entries()) {
    world.resources.push({ id: 'berry-' + (i + 1), kind: 'berry_safe', x, y: 8.5, regrowthRemaining: 0 })
  }
  let engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: 'human-1' }).ok)
  let resumed = false
  for (let i = 0; i < 440 && !engine.world.huts?.some(hutComplete); i++) {
    engine.advance(0.5)
    if (!resumed && engine.world.huts?.length) {
      assert.equal(hutComplete(engine.world.huts[0]), false)
      engine = new SimulationEngine(structuredClone(engine.world), undefined, engine.clock)
      resumed = true
    }
  }
  const hut = engine.world.huts?.find(hutComplete)
  assert.ok(hut, 'la charpente comme la couverture doivent être terminées par les décisions du cerveau')
  assert.equal(resumed, true)
  assert.ok(treeBranchSource(engine.world, tree.id)!.availableKg < before - 1)
  assert.ok(hut.frameKg >= HUT_FRAME_KG - 1e-8 && hut.coverKg >= HUT_COVER_KG - 1e-8)
  assert.ok(validHuts(engine.world.huts, world.width, world.height))
})

test('cinq habitants habitent la cabane et le sixième entre dès qu’une place se libère', () => {
  const world = camp(), hut = finished(world)
  for (let index = 2; index <= 6; index++) world.humans.push(createFounder('human-' + index, 'Habitant ' + index,
    index === 6 ? { x: 9.2, y: 7.5 } : center, () => 0.7))
  const visitor = world.humans[5]
  refreshHuts(world, 0)
  assert.equal(hutOccupants(world, hut).length, 5)
  assert.equal(hasHutSpaceForNewborn(world, center), false)
  assert.equal(canEnterHut(world, visitor, center), false)
  world.tiles[6 * world.width + 7] = { biome: 'shallow_water', island: null, elevation: -0.1 }
  assert.equal(canEnterHut(world, { id: visitor.id, x: 7.5, y: 6.95 }, { x: 6.7, y: 7.5 }), false,
    'longer la cabane depuis l’eau ne réserve aucune place à terre')
  moveHuman(world, visitor, { x: -1, y: 0 }, 0.8)
  assert.equal(visitor.x, 9.2)
  const climate = { ...climateOf(world), weather: 'rain' as const, temperature: 4, windKph: 35 }
  const first = world.humans[0]
  first.wetness = visitor.wetness = 25
  const under = updateBodyExposure(world, first, climate, 2), outside = updateBodyExposure(world, visitor, climate, 2)
  assert.ok(first.wetness < 25 && visitor.wetness > 25)
  assert.ok(under.ambientExchange > outside.ambientExchange)
  assert.equal(coverAt(world, first.x, first.y, first), 1)
  Object.assign(first, { x: 13.5, y: 7.5 })
  assert.equal(hasHutSpaceForNewborn(world, center), true)
  moveHuman(world, visitor, { x: -1, y: 0 }, 0.8)
  refreshHuts(world, 0)
  assert.ok(hut.residents.includes(visitor.id))
  assert.equal(hut.residents.length, 5)
  assert.deepEqual(hutOccupants(structuredClone(world), structuredClone(hut)), hut.residents)
})

test('un humain ordinaire explore l’abri partagé puis peut vouloir y revenir après un soulagement vécu', () => {
  const world = camp(), hut = finished(world), person = world.humans[0]
  person.x += 3
  const novice = perceive(world, person), first = ordinaryHutOption(novice)
  assert.ok(first?.trialWeight && first.decision.type === 'move')
  assert.equal(first.score, 0)
  person.spatialMemory.push({ kind: 'coldRelief', x: hut.x, y: hut.y, timestamp: world.elapsedSeconds, strength: 1 })
  person.thermalLoad = -60
  const familiar = ordinaryHutOption(perceive(world, person))
  assert.ok(familiar && familiar.score > first.score && familiar.decision.type === 'move' && familiar.decision.reason === 'thermalRecall')
  person.thermalLoad = 60
  assert.equal(ordinaryHutOption(perceive(world, person))?.score, 0, 'un souvenir contre le froid ne prédit pas un soulagement de la chaleur')
})

test('seule une livraison réelle engage le chantier dans la pensée et la prochaine perception', () => {
  const world = camp(), human = world.humans[0], brain = new LocalLearningBrain()
  human.illuminatedAtAge = human.age
  const pole = depositMaterial(world, 'branch', human, 0.4)!
  const work = { type: 'buildHut' as const, site: center, objectId: pole.id }
  const tryWork = () => {
    const view = perceive(world, human)
    applyDecision(world, human, work, brain, () => 0)
    recordIntention(human, view, work, { pursuit: 'hut', thought: 'Je pose le bois.' }, '')
    recordLocationSightings(human, view, workedPiece(world, human, view))
    return perceive(world, human)
  }
  const refused = tryWork()
  const knownWood = () => human.locationSightings?.find(site => site.id === pole.parts[0].id)
  assert.equal(knownWood()?.stock, 'present')
  assert.deepEqual(refused.lastAction, { kind: 'work', action: 'buildHut', state: 'refused',
    reason: 'notHeld', at: 0, targetId: pole.id })
  assert.equal(human.energy, 100)
  assert.equal(human.illuminationMind?.occupation, undefined)
  assert.match(human.illuminationMind?.thought ?? '', /en main/)
  pole.location = { kind: 'carried', humanId: human.id }
  const delivered = tryWork()
  assert.equal(knownWood()?.stock, 'depleted')
  assert.equal(knownWood()?.stockKg, 0)
  assert.deepEqual(delivered.lastAction, { kind: 'work', action: 'buildHut', state: 'performed',
    effect: 'frameAdded', massKg: 0.4, progress: 0.4 / HUT_FRAME_KG, energySpent: 1, at: 0, targetId: pole.id })
  assert.match(human.illuminationMind?.thought ?? '', /400 g/)
  assert.equal(delivered.illuminationMind?.occupation?.focus, 'hut')
  assert.deepEqual(tryWork().lastAction, { ...refused.lastAction, reason: 'unavailable' })
  assert.equal(world.huts?.[0].frameKg, 0.4)
  assert.equal(human.energy, 99)
  assert.notDeepEqual(human.lastAction, delivered.lastAction)
})

test('le chantier n’accepte chaque pièce qu’une fois et le maillet réduit le coût du travail', () => {
  const world = camp(), human = world.humans[0]
  human.illuminatedAtAge = human.age
  const pole = depositMaterial(world, 'branch', human)!, mallet = depositMaterial(world, 'stone', human)!
  const work = { type: 'buildHut' as const, site: center, objectId: pole.id }
  assert.equal(applyHutWork(world, human, work), false)
  mallet.location = { kind: 'carried', humanId: human.id }
  mallet.implement = { kind: 'mallet', uses: 2 }
  pole.location = { kind: 'carried', humanId: human.id }
  const before = human.energy
  assert.ok(applyHutWork(world, human, work))
  assert.ok(before - human.energy < 1)
  assert.equal(mallet.implement.uses, 1)
  assert.equal(applyHutWork(world, human, work), false)
  assert.equal(world.huts![0].frameKg, pole.parts[0].mass)
  assert.equal(world.huts![0].coverKg, 0)
  assert.equal(coverAt(world, human.x, human.y, human), 0)
  assert.equal(observeHuts(world, human)?.sites[0].inside, false)
  const complete = finished(world)
  world.fires = [{ cell: 7 * world.width + 7, fuel: 1, intensity: 1 }]
  refreshHuts(world, 1)
  assert.equal(hutComplete(complete), false)
  assert.equal(coverAt(world, human.x, human.y, human), 0)
})

test('la sauvegarde IndexedDB retrouve le chantier, la masse engagée et les résidents admis', async t => {
  const name = 'htg-cabane-partagee-test'
  const writer = new WorldStorage(name), reader = new WorldStorage(name)
  t.after(async () => { await writer.close(); await reader.close(); await deleteDB(name) })
  const world = generateWorld(892), engine = new SimulationEngine(world)
  const founder = world.humans[0], x = Math.floor(founder.x) + 0.5, y = Math.floor(founder.y) + 0.5
  const hut: Hut = { id: 'hut-' + (Math.floor(y) * world.width + Math.floor(x)), x, y,
    builderId: founder.id, frameKg: HUT_FRAME_KG, coverKg: HUT_COVER_KG / 2, residents: [] }
  world.huts = [hut]
  const receipt = { kind: 'work', at: world.elapsedSeconds, action: 'buildHut', state: 'performed',
    effect: 'coverAdded', progress: 0.5, energySpent: 1, massKg: HUT_COVER_KG / 2 } as const
  for (const change of [{ massKg: -1 }, { at: world.elapsedSeconds + 1 }, { progress: 1.01 }, { effect: 'landed' },
    { state: 'refused', reason: 'unsafe' }, { state: 'pending' }, { action: 'constructor' }]) {
    Object.assign(founder, { lastAction: { ...receipt, ...change } })
    assert.equal(isValidWorld(world), false)
  }
  founder.lastAction = receipt
  await writer.load()
  await writer.save({ world, clock: engine.clock })
  const loaded = await reader.load()
  assert.deepEqual(loaded?.world.huts, world.huts)
  assert.deepEqual(loaded?.world.humans[0].lastAction, receipt)
  founder.lastAction = { kind: 'work', action: 'buildHut', at: world.elapsedSeconds, state: 'refused', reason: 'notHeld' }
  hut.coverKg = HUT_COVER_KG
  refreshHuts(world, 0)
  assert.ok(hut.residents.includes(founder.id))
  await writer.save({ world, clock: engine.clock })
  const saved = await reader.load()
  assert.deepEqual(saved?.world.huts, world.huts)
  assert.deepEqual(saved?.world.humans[0].lastAction, founder.lastAction)
  assert.equal(validHuts([{ ...hut, residents: [...hut.residents, founder.id] }], world.width, world.height), false)
})
