import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { TreeSize, World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { applyDecision } from '../src/engine/systems/interactionSystem'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { depositMaterial } from '../src/engine/materials'
import { canopyCoverAt } from '../src/engine/exposure'
import { igniteFromLightning, updateFire } from '../src/engine/fireSystem'
import { forestRevision, harvestTreeBranch, inspectTree, plantTree, treeBranchSource, updateForest, woodcutState } from '../src/engine/forest'
import { observeWoodcutting, resolveWoodcutting, WOOD_BILLET_KG } from '../src/engine/woodcutting'
import { isValidWorld } from '../src/storage/validateWorld'
import { SECONDS_PER_YEAR } from '../src/engine/worldUnits'

const root = { x: 7.5, y: 7.5 }
function woodland(size: TreeSize = 'adult') {
  const human = createFounder('human-1', 'Ayo', { x: 6.5, y: 7.5 }, () => 0.8)
  const width = 18, height = width
  const world: World = { width, height, elapsedSeconds: 0, seed: 8, randomState: 43,
    calendar: { version: 2, legacyUntil: 0 }, humans: [human], islands: [
      { id: 'main', name: 'Camp', ...root }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: 17.5, y: 17.5 }], resources: [], animals: [], nextHumanId: 2,
    maxGeneration: 1, weatherControl: 'dry', objects: [], hydrologyVersion: 1,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })) }
  world.tiles[0].island = 'northwest'
  world.tiles.at(-1)!.island = 'southeast'
  const treeId = plantTree(world, root, 'oak', size).id!
  const axe = depositMaterial(world, 'stone', human, 0.42)!
  axe.implement = { kind: 'stoneAxe', uses: 12 }
  axe.location = { kind: 'carried', humanId: human.id }
  return { world, human, treeId, axe }
}
function fell(world: World, treeId: string): void {
  for (let swing = 0; swing < 12 && woodcutState(world, treeId)?.fallenAt === undefined; swing++)
    assert.ok(resolveWoodcutting(world, world.humans[0], { type: 'workTree', treeId, job: 'fell' }))
  assert.ok(woodcutState(world, treeId)?.fallenAt !== undefined)
}

test('le compte rendu distingue une entaille du débit réel d’un billon après la chute', () => {
  const { world, human, treeId } = woodland()
  const brain = new LocalLearningBrain()
  const work = (job: 'fell' | 'split') => {
    applyDecision(world, human, { type: 'workTree', treeId, job }, brain, () => 0)
    return human.lastAction
  }
  const first = work('fell')
  assert.ok(first?.kind === 'work' && first.state === 'performed' && first.effect === 'treeCut')
  assert.equal(first.progress, woodcutState(world, treeId)?.progress)
  assert.equal(first.massKg, undefined)
  const premature = work('split')
  assert.ok(premature?.kind === 'work' && premature.state === 'refused' && premature.reason === 'incompatible')
  fell(world, treeId)
  const cut = woodcutState(world, treeId)!, before = cut.remainingKg
  const split = work('split')
  assert.ok(split?.kind === 'work' && split.state === 'performed' && split.effect === 'billetSplit')
  assert.equal(split.massKg, world.objects!.at(-1)?.parts[0].mass)
  assert.equal(cut.remainingKg, before - split.massKg!)
  assert.ok(isValidWorld(world))
})

test('la chute interrompt ombre, récolte et pollen, et seuls le tronc et les branches encore attachées deviennent débitables', () => {
  const { world, human, treeId } = woodland()
  const original = observeWoodcutting(world, human).sites.find(site => site.id === treeId)!
  assert.ok(original.work > 1)
  assert.ok(harvestTreeBranch(world, treeId, 0.45))
  const revision = forestRevision(world)
  assert.ok(canopyCoverAt(world, root.x, root.y) > 0)
  assert.ok(resolveWoodcutting(world, human, { type: 'workTree', treeId, job: 'fell' }))
  assert.ok(forestRevision(world) > revision && woodcutState(world, treeId)!.progress < 1)
  assert.equal(isValidWorld(structuredClone(world)), true)
  const resumed = structuredClone(world)
  fell(resumed, treeId)
  assert.equal(inspectTree(resumed, treeId)?.stage, 'dead')
  assert.equal(canopyCoverAt(resumed, root.x, root.y), 0)
  assert.equal(treeBranchSource(resumed, treeId), undefined)
  assert.equal(harvestTreeBranch(resumed, treeId, 0.45), false)
  assert.ok(Math.abs(woodcutState(resumed, treeId)!.remainingKg - (original.remainingKg - 0.45)) < 1e-8)
  assert.ok(plantTree(resumed, { x: 10.5, y: 7.5 }, 'oak', 'adult').id)
  updateForest(resumed, 3 * SECONDS_PER_YEAR)
  assert.equal(resumed.forestPollen?.length ?? 0, 0)
})

test('chaque billon débite une quantité transportable et disponible une seule fois, y compris au dernier morceau', () => {
  const { world, human, treeId, axe } = woodland()
  fell(world, treeId)
  const split = { type: 'workTree' as const, treeId, job: 'split' as const }
  assert.equal(resolveWoodcutting(world, human, { ...split, job: 'fell' }), false)
  const cut = woodcutState(world, treeId)!
  const before = cut.remainingKg, uses = axe.implement!.uses, energy = human.energy
  const serial = world.nextObjectId
  world.nextObjectId = Number.MAX_SAFE_INTEGER
  assert.equal(resolveWoodcutting(world, human, split), false)
  assert.equal(cut.remainingKg, before)
  assert.equal(axe.implement!.uses, uses)
  assert.equal(human.energy, energy)
  world.nextObjectId = serial
  // A second worker picks up the same unfinished job with their own real tool.
  const second = createFounder('human-2', 'Uma', root, () => 0.7)
  world.humans.push(second)
  world.nextHumanId++
  const fresh = depositMaterial(world, 'stone', second, 0.45)!
  fresh.implement = { kind: 'stoneAxe', uses: 12 }
  fresh.location = { kind: 'carried', humanId: second.id }
  assert.ok(resolveWoodcutting(world, human, split))
  while (cut.remainingKg > 0) assert.ok(resolveWoodcutting(world, second, split))
  assert.equal(resolveWoodcutting(world, second, split), false)
  const pieces = world.objects!.filter(piece => piece.parts[0].woodForm === 'billet')
  assert.ok(pieces.every(piece => piece.location.kind === 'ground' && piece.location.x === root.x && piece.location.y === root.y &&
    piece.parts[0].sourceId === treeId && piece.parts[0].mass <= WOOD_BILLET_KG))
  assert.ok(pieces.every(piece => piece.wetness >= 0.7))
  assert.ok(Math.abs(pieces.reduce((sum, piece) => sum + piece.parts[0].mass, 0) - before) < 1e-8)
  assert.ok(isValidWorld(structuredClone(world)))
  const forged = structuredClone(world)
  forged.woodcuts![0].remainingKg = 1
  assert.equal(isValidWorld(forged), false)
  const inflated = structuredClone(world)
  inflated.woodcuts![0].totalKg += 15
  assert.equal(isValidWorld(inflated), false)
  assert.equal(observeWoodcutting(world, human).sites.some(site => site.id === treeId), false)
})

test('la portée, l’outil et le milieu limitent chaque geste, et un incendie peut interrompre une coupe', () => {
  const { world, human, axe, treeId } = woodland()
  const action = { type: 'workTree' as const, treeId, job: 'fell' as const }
  const uses = axe.implement!.uses
  human.x = 2.5
  assert.equal(resolveWoodcutting(world, human, action), false)
  human.x = 6.5
  axe.location = { kind: 'ground', ...root }
  assert.equal(resolveWoodcutting(world, human, action), false)
  axe.location = { kind: 'carried', humanId: human.id }
  assert.equal(axe.implement!.uses, uses)
  assert.equal(world.woodcuts, undefined)
  const giant = woodland('giant')
  const adultSite = observeWoodcutting(world, human).sites[0], giantSite = observeWoodcutting(giant.world, giant.human).sites[0]
  assert.ok(giantSite.work > adultSite.work && giantSite.remainingKg > adultSite.remainingKg)
  assert.ok(resolveWoodcutting(world, human, action))
  assert.ok(igniteFromLightning(world, root))
  assert.equal(resolveWoodcutting(world, human, action), false)
  assert.equal(woodcutState(world, treeId), undefined)
  assert.equal(inspectTree(world, treeId)?.stage, 'dead')
  assert.ok(isValidWorld(structuredClone(world)))
})

test('les flammes consomment une partie mesurable du tronc déjà au sol, sans la rendre disponible deux fois', () => {
  const { world, human, treeId } = woodland()
  fell(world, treeId)
  const before = woodcutState(world, treeId)!.remainingKg
  assert.ok(igniteFromLightning(world, root))
  updateFire(world, 0.5, () => 0.99)
  const left = woodcutState(world, treeId)!.remainingKg
  assert.ok(left > 0 && left < before)
  assert.ok(Math.abs(before - left - (world.emittedMatterKg ?? 0)) < 1e-8)
  assert.equal(resolveWoodcutting(world, human, { type: 'workTree', treeId, job: 'split' }), false)
  world.fires = []
  assert.ok(resolveWoodcutting(world, human, { type: 'workTree', treeId, job: 'split' }))
  assert.ok(isValidWorld(structuredClone(world)))
})
