import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { harvestTreeBranch, plantTree, treeBranchSource, woodcutState } from '../src/engine/forest'
import { HUT_CAPACITY, HUT_COVER_KG, HUT_FRAME_KG, hutComplete } from '../src/engine/hutStructure'
import { chooseHut } from '../src/engine/illumination/huts'
import { CANOE_FIBER, CANOE_WOOD, canoeReady } from '../src/engine/illumination/canoes'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'

function woodland(size: 'adult' | 'giant') {
  const width = 20, center = { x: 7.5, y: 7.5 }
  const human = createFounder('human-1', 'Ayo', center, () => 0.7)
  Object.assign(human, { energy: 100, hunger: 0, thirst: 0, health: 100 })
  const world: World = { width, height: width, calendar: { version: 2, legacyUntil: 0 }, elapsedSeconds: 0, seed: 8, randomState: 43,
    humans: [human], islands: [{ id: 'main', name: 'Camp', ...center }], resources: [], animals: [], nextHumanId: 2,
    maxGeneration: 1, weatherControl: 'dry', objects: [], hydrologyVersion: 1,
    tiles: Array.from({ length: width ** 2 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })) }
  world.tiles[7 * width + 5].freshwater = 'spring'
  for (const [i, x] of [5.5, 6.5, 7.5, 8.5, 9.5].entries()) {
    world.resources.push({ id: 'berry-' + (i + 1), kind: 'berry_safe', x, y: 8.5, regrowthRemaining: 0 })
  }
  const tree = plantTree(world, { x: 12.5, y: 8.5 }, 'oak', size)
  assert.ok(tree.id)
  const stone = depositMaterial(world, 'stone', center, 0.5)
  assert.ok(stone)
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { world, human, treeId: tree.id, engine, stone }
}

test('sans branche disponible, un Illuminé fait sa hache, débite un tronc, transporte les billons et achève sa cabane', () => {
  const { world, human, treeId, engine, stone } = woodland('adult')
  const crown = treeBranchSource(world, treeId)!
  assert.ok(harvestTreeBranch(world, treeId, crown.availableKg))
  const carried = new Set<string>()
  let frameFromBillets = 0
  for (let i = 0; i < 400 && !world.huts?.some(hutComplete); i++) {
    const atCamp = world.objects?.find(o => !o.implement && o.location.kind === 'carried' && o.location.humanId === human.id &&
      o.parts[0].woodForm === 'billet' && o.parts[0].sourceId === treeId)
    if (atCamp) carried.add(atCamp.id)
    const frame = world.huts?.[0]?.frameKg ?? 0
    engine.advance(0.5)
    if (atCamp && !world.objects?.includes(atCamp)) frameFromBillets += (world.huts?.[0]?.frameKg ?? 0) - frame
  }
  const hut = world.huts?.find(hutComplete)
  assert.ok(hut, JSON.stringify({ work: world.woodcuts, huts: world.huts, history: human.illuminationMind?.history }))
  assert.equal(stone.implement?.kind, 'stoneAxe')
  assert.ok(woodcutState(world, treeId)?.fallenAt !== undefined)
  assert.ok(carried.size >= 3)
  assert.ok(frameFromBillets >= HUT_FRAME_KG - 1e-8)
  assert.equal(HUT_CAPACITY, 5)
})

test('si les branches du houppier suffisent, la construction épargne le tronc', () => {
  const { world, human, treeId, engine } = woodland('giant')
  assert.ok(treeBranchSource(world, treeId)!.availableKg >= HUT_FRAME_KG)
  const first = chooseHut(perceive(world, human))
  assert.ok(first && !first.preparingCutter && first.decision.type !== 'workTree')
  for (let i = 0; i < 440 && !world.huts?.some(hutComplete); i++) engine.advance(0.5)
  assert.ok(world.huts?.some(hutComplete))
  assert.equal(woodcutState(world, treeId), undefined)
})

test('le bilan de bois additionne une pile transportable et écarte les pièces trop lourdes ou inaccessibles', () => {
  const { world, human, treeId } = woodland('adult')
  assert.ok(harvestTreeBranch(world, treeId, treeBranchSource(world, treeId)!.availableKg))
  assert.ok(depositMaterial(world, 'branch', { x: 9.5, y: 7.5 }, 40))
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 3] = { biome: 'deep_water', island: null, elevation: -1 }
  assert.ok(depositMaterial(world, 'branch', { x: 2.5, y: 7.5 }, 1))
  assert.equal(perceive(world, human).illuminationProject?.buildingStock?.frameKg, 0)
  for (let i = 0; i < 8; i++) assert.ok(depositMaterial(world, 'branch', human, 0.45))
  const view = perceive(world, human)
  assert.ok(Math.abs((view.illuminationProject?.buildingStock?.frameKg ?? 0) - HUT_FRAME_KG) < 1e-8)
  const next = chooseHut(view)
  assert.ok(next && !next.preparingCutter && next.decision.type !== 'workTree')
})

test('sur une berge sans bois détaché, l’Illuminé débite la même ressource pour achever une pirogue', () => {
  const { world, human, treeId, engine } = woodland('adult')
  const crown = treeBranchSource(world, treeId)!
  assert.ok(harvestTreeBranch(world, treeId, crown.availableKg))
  world.huts = [{ x: human.x, y: human.y, id: 'hut-' + (7 * world.width + 7),
    frameKg: HUT_FRAME_KG, coverKg: HUT_COVER_KG, builderId: human.id, residents: [human.id] }]
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 5].freshwater = 'river'
  assert.ok(depositMaterial(world, 'fiber', human, CANOE_FIBER))
  for (let turn = 0; turn < 220 && !world.canoes?.some(canoeReady); turn++) engine.advance(0.5)
  const craft = world.canoes?.find(canoeReady)
  assert.ok(craft, JSON.stringify({ cut: world.woodcuts, boat: world.canoes, history: human.illuminationMind?.history }))
  assert.ok(craft.wood >= CANOE_WOOD && craft.fiber >= CANOE_FIBER)
  assert.ok(woodcutState(world, treeId)?.fallenAt !== undefined)
})

test('avant un nouveau débitage, une personne chargée pose une pièce sans perdre sa matière', () => {
  const { world, human, treeId, stone } = woodland('adult')
  assert.ok(harvestTreeBranch(world, treeId, treeBranchSource(world, treeId)!.availableKg))
  stone.implement = { kind: 'stoneAxe', uses: 12 }
  stone.location = { kind: 'carried', humanId: human.id }
  world.huts = [{ x: human.x, y: human.y, id: 'hut-' + (7 * world.width + 7),
    frameKg: 0, coverKg: HUT_COVER_KG, builderId: human.id, residents: [] }]
  const stones = [depositMaterial(world, 'stone', human, 0.4)!, depositMaterial(world, 'stone', human, 0.4)!]
  for (const piece of stones) piece.location = { kind: 'carried', humanId: human.id }
  const view = perceive(world, human)
  assert.equal(view.illuminationProject?.freeKg, 0)
  const choice = chooseHut(view)?.decision
  assert.ok(choice?.type === 'manipulate' && choice.action.gesture === 'drop' && stones.some(s => s.id === choice.action.targetId))
  applyDecision(world, human, choice, new LocalLearningBrain(), () => 0.5)
  const dropped = stones.find(s => s.id === choice.action.targetId)
  assert.deepEqual(dropped?.location, { kind: 'ground', x: human.x, y: human.y })
  assert.equal(dropped?.parts[0].mass, 0.4)
  assert.equal(woodcutState(world, treeId), undefined)
})
