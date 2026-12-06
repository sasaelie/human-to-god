import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { LocationObservation } from '../src/engine/brain/resourceSightings'
import { visibleMaterialSite } from '../src/engine/brain/visibleResources'
import { plantTree } from '../src/engine/forest'
import { applyGodPower } from '../src/engine/godPowers'
import { addSpring } from '../src/engine/hydrology'
import { createFounder } from '../src/engine/mapGenerator'
import { applyMaterialAction, depositMaterial, moveGroundObject } from '../src/engine/materials'
import { FRESH_DECAY_LIMIT } from '../src/engine/organicDecay'
import { leaveRemains, updateRemains } from '../src/engine/remains'
import { perceive } from '../src/engine/systems/interactionSystem'
import { PerceptionIndex } from '../src/engine/systems/perceptionIndex'
import type { World } from '../src/types/simulation'

function clearing(): World {
  const width = 32, height = 24
  const point = { x: 8.5, y: 8.5 }
  return { width, height, seed: 3, elapsedSeconds: 100, randomState: 1, hydrologyVersion: 1,
    islands: [{ id: 'main', name: 'Clairière', ...point }], maxGeneration: 1, nextHumanId: 2,
    humans: [createFounder('human-1', 'Ayla', point, () => .6)], animals: [], resources: [], objects: [],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: .25 })) }
}

function find(sites: readonly LocationObservation[] | undefined, family: LocationObservation['family'], id: string) {
  const site = sites?.find(site => site.family === family && site.id === id)
  assert.ok(site, `Observation absente : ${family}/${id}`)
  return site
}

test('les deux profils reconnaissent les ressources visibles au-delà de la portée de la main', () => {
  for (const illuminated of [false, true]) {
    const world = clearing(), human = world.humans[0]
    if (illuminated) assert.ok(applyGodPower(world, { power: 'illuminate', humanId: human.id }, () => .5).ok)
    assert.ok(addSpring(world, { x: 8.5, y: 13.5 }))
    const { id: treeId } = plantTree(world, { x: 13.5, y: 5.5 }, 'oak', 'adult')
    assert.ok(treeId)
    const clay = depositMaterial(world, 'clay', { x: 17.5, y: 8.5 }, .85, `terrain-${8 * world.width + 17}`)
    const axe = depositMaterial(world, 'stone', { x: 18.5, y: 8.5 })
    const broken = depositMaterial(world, 'stone', { x: 18.5, y: 9.5 })
    assert.ok(clay && axe && broken)
    axe.implement = { kind: 'stoneAxe', uses: 8 }
    broken.implement = { kind: 'stoneAxe', uses: 0 }
    const ripe = { id: 'resource-1', kind: 'berry_safe', x: 15.5, y: 10.5, regrowthRemaining: 0 } as const
    const harvested = { id: 'resource-2', kind: 'berry_toxic', x: 14.5, y: 12.5, regrowthRemaining: 20 } as const
    world.resources.push(ripe, harvested)
    const deer = { id: 'animal-1', kind: 'prey', species: 'deer', x: 14.5, y: 6.5 } as const
    world.animals.push({ ...deer })
    const fresh = { sourceId: 'animal-2', species: 'deer', x: 14.5, y: 7.5, decay: 0 } as const
    const skeleton = { sourceId: 'animal-3', species: 'rabbit', x: 16.5, y: 10.5, decay: 1 } as const
    world.remains = [{ ...fresh }, { ...skeleton }]
    world.fires = [{ cell: 4 * world.width + 9, intensity: 1, fuel: 1, hearth: true }]

    const view = perceive(world, human).visibleResources
    const water = view?.find(site => site.family === 'water' && site.kind === 'fresh_water')
    assert.ok(water && water.y === 13.5 && !water.inReach)
    assert.equal(find(view, 'tree', treeId).kind, 'oak')
    assert.equal(find(view, 'material', `${treeId}:branch`).stock, 'present')
    assert.equal(find(view, 'material', clay.id).form, 'deposit')
    assert.equal(find(view, 'material', axe.id).tool, 'stoneAxe')
    assert.equal(find(view, 'material', broken.id).form, 'tool')
    assert.equal(find(view, 'material', broken.id).tool, undefined)
    assert.equal(find(view, 'food', ripe.id).stock, 'present')
    assert.equal(find(view, 'food', harvested.id).stock, 'depleted')
    const fibre = find(view, 'material', `${harvested.id}:fiber`)
    assert.equal(fibre.objectId, harvested.id)
    assert.equal(fibre.stock, 'present')
    assert.equal(fibre.inReach, false)
    assert.equal(fibre.gestures, undefined)
    assert.equal(find(view, 'remains', fresh.sourceId).kind, 'deer')
    assert.equal(find(view, 'material', `${fresh.sourceId}:hide`).stock, 'present')
    assert.equal(find(view, 'material', `${fresh.sourceId}:meat`).foodStage, 'raw')
    assert.equal(find(view, 'material', `${skeleton.sourceId}:bone`).stock, 'present')
    assert.equal(find(view, 'fire', `fire:${world.fires[0].cell}`).inReach, false)

    const seenPrey = find(view, 'animal', deer.id)
    world.animals[0].x += 2
    world.remains[0].decay = FRESH_DECAY_LIMIT
    const later = perceive(world, human).visibleResources
    assert.equal(seenPrey.x, deer.x)
    assert.equal(find(later, 'animal', deer.id).x, deer.x + 2)
    const oldMeat = find(later, 'material', `${fresh.sourceId}:meat`)
    assert.equal(oldMeat.foodStage, 'spoiled')
    assert.equal(oldMeat.stock, 'depleted')
  }
})

test('le relief cache une pièce et une mare peut barrer le geste vers une pièce encore visible', () => {
  const world = clearing(), human = world.humans[0]
  const object = depositMaterial(world, 'stone', { x: 13.5, y: human.y })
  assert.ok(object)
  const obstacle = world.tiles[8 * world.width + 11]
  obstacle.elevation = .9
  assert.equal(perceive(world, human).visibleResources?.some(site => site.id === object.id), false)
  assert.equal(visibleMaterialSite(world, human, object.id, 'stone'), undefined)

  obstacle.elevation = .25
  obstacle.freshwater = 'lake'
  world.hydrologyVersion = 2
  const vision = perceive(world, human, undefined, new PerceptionIndex(world)).visibleResources
  const seen = find(vision, 'material', object.id)
  assert.equal(seen.directPathBlocked, true)
  assert.equal(seen.inReach, false)
  assert.equal(visibleMaterialSite(world, human, object.id, 'stone')?.directPathBlocked, true)
  assert.equal(visibleMaterialSite(world, human, object.id, 'branch'), undefined)
  moveGroundObject(world, object, { x: 9.5, y: human.y })
  const near = find(perceive(world, human).visibleResources, 'material', object.id)
  assert.equal(near.x, 9.5)
  assert.equal(seen.x, 13.5)
  assert.equal(near.inReach, true)
  assert.ok(near.gestures?.includes('take'))
})

test('une pièce conserve son identité quand elle est ramassée puis assemblée, y compris la viande', () => {
  const world = clearing(), human = world.humans[0]
  const meat = depositMaterial(world, 'meat', { x: 9.5, y: 8.5 })
  const fibre = depositMaterial(world, 'fiber', { x: 9.5, y: 8.5 })
  const cooked = depositMaterial(world, 'meat', { x: 13.5, y: 8.5 })
  const spoiled = depositMaterial(world, 'meat', { x: 14.5, y: 8.5 })
  assert.ok(meat && fibre && cooked && spoiled)
  cooked.parts[0].cooked = 1
  spoiled.parts[0].decay = FRESH_DECAY_LIMIT
  const view = () => perceive(world, human).visibleResources
  assert.equal(find(view(), 'material', meat.id).foodStage, 'raw')
  assert.equal(find(view(), 'material', cooked.id).foodStage, 'cooked')
  assert.equal(find(view(), 'material', spoiled.id).foodStage, 'spoiled')
  assert.equal(find(view(), 'material', spoiled.id).stock, 'present')

  for (const piece of [meat, fibre]) {
    assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: piece.id })?.success)
    const held = find(view(), 'material', piece.id)
    assert.equal(held.x, human.x)
    assert.equal(held.stock, 'carried')
    assert.equal(visibleMaterialSite(world, human, piece.id), undefined)
  }
  assert.ok(applyMaterialAction(world, human, { gesture: 'join', targetId: meat.id, otherId: fibre.id })?.success)
  assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: meat.id })?.success)
  const after = view()
  assert.equal(find(after, 'material', fibre.id).objectId, meat.id)
  assert.equal(find(after, 'material', meat.id).foodStage, undefined)
  assert.equal(find(after, 'material', meat.id).form, 'composite')
  assert.equal(find(after, 'material', meat.id).stock, 'present')
})

test('le plafond de visibilité laisse tout le voisinage inspectable et résout les ex æquo de manière stable', () => {
  const world = clearing(), human = world.humans[0]
  const near = Array.from({ length: 6 }, () => depositMaterial(world, 'stone', { x: 9.5, y: 8.5 })?.id)
  for (let i = 0; i < 7; i++) depositMaterial(world, 'stone', { x: 13.5, y: 8.5 })
  const sites = () => perceive(world, human, undefined, new PerceptionIndex(world)).visibleResources
    ?.filter(site => site.family === 'material' && site.kind === 'stone').map(site => site.id)
  const before = sites()
  assert.ok(before)
  assert.equal(before.length, 10)
  for (const id of near) assert.ok(before.includes(id))
  world.objects?.reverse()
  assert.deepEqual(sites(), before)
})

test('la décomposition compacte l’index des dépouilles et un décès suivant apparaît au bon endroit', () => {
  const world = clearing(), human = world.humans[0]
  world.remains = [
    { sourceId: 'human-2', species: 'human', x: 8.5, y: 9.5, decay: .99 },
    { sourceId: 'animal-1', species: 'deer', x: 9.5, y: 8.5, decay: 1 },
  ]
  const first = perceive(world, human).visibleResources
  assert.equal(find(first, 'remains', 'human-2').kind, 'human')
  assert.equal(find(first, 'remains', 'animal-1').kind, 'deer')
  updateRemains(world, 5000, 25)
  leaveRemains(world, { id: 'animal-2', kind: 'prey', species: 'rabbit', x: 11.5, y: 9.5 })
  assert.equal(world.remains.length, 2)
  const later = perceive(world, human).visibleResources
  assert.equal(later?.some(site => site.id === 'human-2'), false)
  assert.equal(find(later, 'remains', 'animal-1').x, 9.5)
  assert.equal(find(later, 'remains', 'animal-2').x, 11.5)
  leaveRemains(world, { id: 'animal-3', kind: 'prey', species: 'rabbit', x: 13.5, y: 8.5 })
  assert.equal(find(perceive(world, human).visibleResources, 'remains', 'animal-3').kind, 'rabbit')
})
