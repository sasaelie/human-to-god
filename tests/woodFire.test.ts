import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { updateChemistry } from '../src/engine/chemistry'
import { cellAt } from '../src/engine/disasterTerrain'
import { igniteFromLightning, updateFire } from '../src/engine/fireSystem'
import { forestTrees, hasMatureCrown, woodcutState } from '../src/engine/forest'
import { applyGodPower } from '../src/engine/godPowers'
import { updateHearths } from '../src/engine/hearth'
import { resolveImplement } from '../src/engine/illumination/implements'
import { generateWorld } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { resolveWoodcutting, WOOD_BILLET_KG } from '../src/engine/woodcutting'
import { isValidWorld } from '../src/storage/validateWorld'

const dry = { season: 'summer', weather: 'clear', temperature: 30 } as const

function cutBillet() {
  const world = generateWorld(85), human = world.humans[0]
  const tree = forestTrees(world).find(t => t.size === 'adult' && hasMatureCrown(world, t))
  assert.ok(tree)
  world.objects = []
  human.x = tree.x
  human.y = tree.y
  assert.ok(applyGodPower(world, { power: 'illuminate', humanId: human.id }, () => 0.5).ok)
  const stone = depositMaterial(world, 'stone', tree, 0.5)
  assert.ok(stone)
  resolveImplement(world, human, { type: 'craftImplement', kind: 'stoneAxe', targetId: stone.id }, () => 0.5)
  for (let hit = 0; hit < 12 && woodcutState(world, tree.id)?.fallenAt === undefined; hit++) {
    assert.ok(resolveWoodcutting(world, human, { type: 'workTree', treeId: tree.id, job: 'fell' }))
  }
  assert.ok(resolveWoodcutting(world, human, { type: 'workTree', treeId: tree.id, job: 'split' }))
  const billet = world.objects.find(item => item.parts[0].woodForm === 'billet')
  assert.ok(billet)
  return { world, tree, billet, cell: cellAt(world, tree) }
}

test('un billon carbonisé garde sa provenance et son bilan de masse après recharge', () => {
  const { world, tree, billet, cell } = cutBillet()
  updateChemistry(world, 60, dry)
  assert.ok(billet.wetness < 0.7)
  world.fires = [{ cell, intensity: 1, fuel: 1 }]
  updateChemistry(world, 2, dry)
  assert.equal(billet.parts[0].woodForm, 'billet')
  assert.equal(billet.parts[0].heatExposure, 2)
  const reloaded = structuredClone(world)
  assert.ok(isValidWorld(reloaded))
  updateChemistry(reloaded, 3, dry)
  const charcoal = reloaded.objects?.find(item => item.id === billet.id)?.parts[0]
  assert.equal(charcoal?.kind, 'charcoal')
  assert.equal(charcoal.woodForm, undefined)
  assert.equal(charcoal.sourceId, tree.id)
  assert.ok(Math.abs(charcoal.mass + (reloaded.emittedMatterKg ?? 0) - WOOD_BILLET_KG) < 1e-8)
  assert.ok(isValidWorld(reloaded))
})

test('le billon fraîchement débité doit sécher avant que son bois alimente le foyer', () => {
  const { world, tree, billet } = cutBillet()
  for (let i = 0; i < 2; i++) {
    const stone = depositMaterial(world, 'stone', tree, 0.25)
    assert.ok(stone)
    stone.parts[0].fireStone = true
  }
  assert.ok(billet.wetness >= 0.7)
  updateHearths(world, 1)
  assert.equal(world.fires?.some(f => f.hearth) ?? false, false)
  assert.equal(billet.parts[0].lit, undefined)
  assert.equal(billet.parts[0].mass, WOOD_BILLET_KG)
  updateChemistry(world, 60, dry)
  assert.ok(billet.wetness < 0.7)
  updateHearths(world, 1)
  assert.equal(billet.parts[0].lit, true)
  assert.ok(isValidWorld(structuredClone(world)))
  updateHearths(world, 120)
  const ember = billet.parts[0]
  assert.equal(ember.kind, 'charcoal')
  assert.equal(ember.woodForm, undefined)
  assert.equal(ember.sourceId, tree.id)
  const fuel = world.fires?.find(fire => fire.hearth)?.fuel ?? 0
  assert.ok(Math.abs(ember.mass + fuel + (world.emittedMatterKg ?? 0) - WOOD_BILLET_KG) < 1e-8)
  assert.ok(isValidWorld(world))
})

test('un incendie prélève sur le solde du tronc tombé après la première coupe', () => {
  const { world, tree, billet } = cutBillet()
  const before = woodcutState(world, tree.id)!.remainingKg
  const pieceIds = () => world.objects?.filter(o => o.parts[0].sourceId === tree.id).map(o => o.id)
  const pieces = pieceIds()
  assert.ok(igniteFromLightning(world, tree))
  assert.deepEqual(pieceIds(), pieces)
  updateFire(world, 1, () => 0.99)
  const after = woodcutState(world, tree.id)!.remainingKg
  assert.ok(after < before)
  assert.ok(Math.abs((before - after) - (world.emittedMatterKg ?? 0)) < 1e-8)
  assert.equal(billet.parts[0].mass, WOOD_BILLET_KG)
  assert.ok(isValidWorld(structuredClone(world)))
})
