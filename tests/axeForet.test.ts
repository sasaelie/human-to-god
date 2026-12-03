import 'fake-indexeddb/auto'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deleteDB } from 'idb'
import type { World } from '../src/types/simulation'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { chooseCraft, chooseWoodcuttingTool } from '../src/engine/illumination/implements'
import { plantTree, woodcutState } from '../src/engine/forest'
import { implementLife, useImplement, workingImplement } from '../src/engine/implementUse'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial, dropMaterialsAtDeath } from '../src/engine/materials'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { isValidWorld } from '../src/storage/validateWorld'
import { WorldStorage } from '../src/storage/worldStorage'

const pos = { x: 4.5, y: 4.5 }
const random = () => 0.6

function clearing(): World {
  const width = 13
  const human = createFounder('human-1', 'Ayo', pos, random)
  human.illuminatedAtAge = human.age
  const world: World = { width, height: width, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 2,
    tiles: Array.from({ length: width * width }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 })),
    islands: [{ id: 'main', name: 'Clairière', ...pos }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: 12.5, y: 12.5 }], humans: [human], animals: [], resources: [], objects: [],
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry' }
  world.tiles[0].island = 'northwest'
  world.tiles.at(-1)!.island = 'southeast'
  return world
}

test('sans aucune branche, le chantier peut demander une hache en pierre que le porteur garde après reprise', () => {
  const world = clearing(), human = world.humans[0], brain = new LocalLearningBrain()
  const rock = depositMaterial(world, 'stone', pos)!
  const initialMass = rock.parts[0].mass
  const sight = perceive(world, human)
  const craft = chooseWoodcuttingTool(sight)
  assert.ok(craft)
  assert.deepEqual(craft.decision, { type: 'craftImplement', kind: 'stoneAxe', targetId: rock.id })
  assert.notDeepEqual(chooseCraft(sight)?.decision, craft.decision)
  applyDecision(world, human, craft.decision, brain, random)
  assert.equal(workingImplement(world, human, 'stoneAxe'), rock)
  assert.equal(rock.parts[0].mass, initialMass)
  assert.equal(world.objects?.length, 1)
  assert.equal(chooseWoodcuttingTool(perceive(world, human)), undefined)
  assert.ok(useImplement(world, human, 'stoneAxe'))
  const restored = structuredClone(world)
  assert.ok(isValidWorld(restored))
  assert.equal(workingImplement(restored, restored.humans[0], 'stoneAxe')?.implement?.uses, implementLife - 1)
  dropMaterialsAtDeath(world, human)
  assert.deepEqual(rock.location, { kind: 'ground', ...pos })
  const heir = createFounder('human-2', 'Uma', pos, random)
  heir.illuminatedAtAge = heir.age
  world.humans = [heir]
  const recovery = chooseWoodcuttingTool(perceive(world, heir))
  assert.ok(recovery)
  applyDecision(world, heir, recovery.decision, brain, random)
  assert.equal(workingImplement(world, heir, 'stoneAxe'), rock)
  assert.equal(rock.implement?.uses, implementLife - 1)
})

test('les pierres à feu, le bois et une pierre inaccessible ne fournissent aucune hache', () => {
  const world = clearing(), human = world.humans[0], brain = new LocalLearningBrain()
  const wood = depositMaterial(world, 'branch', pos)!
  const spark = depositMaterial(world, 'stone', pos)!
  spark.parts[0].fireStone = true
  const farRock = depositMaterial(world, 'stone', { x: 7.5, y: pos.y })!
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 6] = { biome: 'deep_water', island: null, elevation: -1 }
  const start = human.energy
  assert.equal(chooseWoodcuttingTool(perceive(world, human)), undefined)
  for (const piece of [wood, spark, farRock]) {
    applyDecision(world, human, { type: 'craftImplement', kind: 'stoneAxe', targetId: piece.id }, brain, random)
    assert.equal(piece.implement, undefined)
  }
  assert.equal(human.energy, start)
  assert.ok(spark.parts[0].fireStone)
})

test('des pierres visibles sur une rive inaccessible ne masquent pas la seule pierre accessible', () => {
  const world = clearing(), human = world.humans[0]
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 6] = { biome: 'deep_water', island: null, elevation: -1 }
  for (let i = 0; i < 9; i++) depositMaterial(world, 'stone', { x: 7.5, y: pos.y })
  const rock = depositMaterial(world, 'stone', { x: 1.5, y: 9.5 })!
  const choice = chooseWoodcuttingTool(perceive(world, human))
  assert.ok(choice?.decision.type === 'move')
  assert.ok(choice.decision.direction.x <= 0)
  Object.assign(human, { x: 1.5, y: 9.5 })
  assert.deepEqual(chooseWoodcuttingTool(perceive(world, human))?.decision,
    { type: 'craftImplement', kind: 'stoneAxe', targetId: rock.id })
})

test('un billon transformé en maillet conserve son arbre d’origine après sauvegarde et ne peut pas être livré à la charpente', async t => {
  const world = clearing(), human = world.humans[0], brain = new LocalLearningBrain()
  const treeId = plantTree(world, { x: pos.x + 1, y: pos.y }, 'oak', 'adult').id
  assert.ok(treeId)
  depositMaterial(world, 'stone', pos)
  const axe = chooseWoodcuttingTool(perceive(world, human))
  assert.ok(axe)
  applyDecision(world, human, axe.decision, brain, random)
  for (let swing = 0; swing < implementLife && woodcutState(world, treeId)?.fallenAt === undefined; swing++) {
    applyDecision(world, human, { type: 'workTree', treeId, job: 'fell' }, brain, random)
  }
  const cut = woodcutState(world, treeId)
  assert.ok(cut && cut.fallenAt !== undefined)
  const initialKg = cut.remainingKg
  for (let i = 0; i < 2; i++) applyDecision(world, human, { type: 'workTree', treeId, job: 'split' }, brain, random)
  const billets = world.objects!.filter(o => o.parts[0].woodForm === 'billet')
  assert.equal(billets.length, 2)
  const [toolWood, frameWood] = billets
  const originalPart = { ...toolWood.parts[0] }
  assert.equal(originalPart.sourceId, treeId)
  assert.ok(Math.abs(initialKg - cut.remainingKg - originalPart.mass - frameWood.parts[0].mass) < 1e-8)
  applyDecision(world, human, { type: 'craftImplement', kind: 'mallet', targetId: toolWood.id }, brain, random)
  assert.equal(workingImplement(world, human, 'mallet'), toolWood)
  applyDecision(world, human, { type: 'buildHut', site: pos, objectId: toolWood.id }, brain, random)
  assert.equal(world.huts?.length ?? 0, 0)
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'take', targetId: frameWood.id } }, brain, random)
  applyDecision(world, human, { type: 'buildHut', site: pos, objectId: frameWood.id }, brain, random)
  assert.equal(world.huts?.[0].frameKg, frameWood.parts[0].mass)
  assert.equal(world.objects!.includes(frameWood), false)
  const name = 'htg-billon-maillet'
  const storage = new WorldStorage(name)
  t.after(async () => { await storage.close(); await deleteDB(name) })
  await storage.load()
  await storage.save({ world, clock: { speed: 0, remainder: 0 } })
  const restored = (await storage.load())!.world
  const mallet = workingImplement(restored, restored.humans[0], 'mallet')
  assert.ok(mallet)
  assert.equal(mallet.id, toolWood.id)
  assert.deepEqual(mallet.parts, [originalPart])
  assert.equal(mallet.implement?.uses, implementLife - 1)
  assert.equal(restored.huts?.[0].frameKg, frameWood.parts[0].mass)
  assert.equal(woodcutState(restored, treeId)?.remainingKg, cut.remainingKg)
})
