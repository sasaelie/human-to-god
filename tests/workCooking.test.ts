import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { workedPiece } from '../src/engine/brain/visibleResources'
import { recordLocationSightings } from '../src/engine/brain/resourceSightings'
import { resolveVentilatedWood } from '../src/engine/brain/sensoryLearning'
import { foodStage, meatServingKg, resolveMealWork, updateCooking } from '../src/engine/cooking'
import { updateHearths } from '../src/engine/hearth'
import { resolveHearthWork } from '../src/engine/illumination/campCooking'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import type { MaterialKind } from '../src/types/materials'
import type { World } from '../src/types/simulation'

function camp() {
  const pos = { x: 2.5, y: 1.5 }
  const human = createFounder('human-1', 'Ayla', pos, () => 0.6)
  human.energy = 50
  const world: World = { width: 7, height: 3, seed: 319, elapsedSeconds: 100, randomState: 73, maxGeneration: 1, nextHumanId: 2,
    humans: [human], animals: [], resources: [], objects: [], weatherControl: 'dry',
    tiles: Array.from({ length: 21 }, () => ({ biome: 'grass', island: 'main', elevation: 0.2 })),
    islands: [{ id: 'main', name: 'Clairière', ...pos }] }
  function carry(kind: MaterialKind, mass: number) {
    const piece = depositMaterial(world, kind, human, mass)!
    piece.location = { kind: 'carried', humanId: human.id }
    return piece
  }
  return { world, human, carry, cell: 10 }
}

test('le dépôt au foyer mesure la pièce déplacée et seule la physique ultérieure allume le feu', () => {
  const { world, human, carry, cell } = camp()
  const wood = carry('branch', 0.41)
  const put = { type: 'setHearthPiece', targetId: wood.id, cell } as const
  world.tiles[cell].freshwater = 'river'
  assert.deepEqual(resolveHearthWork(world, human, put), { state: 'refused', reason: 'unsafe' })
  delete world.tiles[cell].freshwater
  const onSite = createFounder('human-2', 'Iris', { x: 3.5, y: 1.5 }, () => 0.5)
  world.humans.push(onSite)
  assert.deepEqual(resolveHearthWork(world, human, put), { state: 'refused', reason: 'occupied' })
  assert.equal(wood.location.kind, 'carried')
  onSite.x = 5.5
  assert.deepEqual(resolveHearthWork(world, human, put), { state: 'performed', effect: 'hearthWood', massKg: 0.41 })
  assert.deepEqual(resolveHearthWork(world, human, put), { state: 'refused', reason: 'notHeld' })
  for (const mass of [0.52, 0.67]) {
    const stone = carry('stone', mass)
    stone.parts[0].fireStone = true
    assert.deepEqual(resolveHearthWork(world, human, { ...put, targetId: stone.id }), { state: 'performed', effect: 'hearthStone', massKg: mass })
  }
  assert.equal(world.fires?.length ?? 0, 0)
  updateHearths(world, 0.05)
  assert.ok(world.fires?.some(fire => fire.cell === cell && fire.fuel > 0))
})

test('la découpe prélève une seule portion, dépense son coût réel et use le racloir uniquement après réussite', () => {
  for (const withScraper of [false, true]) {
    const { world, human, carry } = camp()
    const body = { x: 3.5, y: human.y, species: 'deer' as const, sourceId: 'animal-1', decay: 0 }
    world.remains = [body]
    const scraper = withScraper ? carry('stone', .4) : undefined
    if (scraper) scraper.implement = { kind: 'scraper', uses: 3 }
    const cut = { type: 'cutMeat', targetId: body.sourceId } as const
    const energy = withScraper ? .2 : .5
    human.energy = energy / 2
    assert.deepEqual(resolveMealWork(world, human, cut), { state: 'refused', reason: 'exhausted' })
    assert.equal(scraper?.implement?.uses, withScraper ? 3 : undefined)
    human.energy = energy
    human.x = 6.5
    assert.deepEqual(resolveMealWork(world, human, cut), { state: 'refused', reason: 'outOfReach' })
    human.x = 2.5
    assert.deepEqual(resolveMealWork(world, human, cut), { state: 'performed', effect: 'portionCut', massKg: meatServingKg, energySpent: energy })
    assert.equal(human.energy, 0)
    assert.equal(scraper?.implement?.uses, withScraper ? 2 : undefined)
    const rival = createFounder('human-2', 'Iris', human, () => 0.5)
    world.humans.push(rival)
    assert.deepEqual(resolveMealWork(world, rival, cut), { state: 'refused', reason: 'unavailable' })
    const meals = world.objects!.filter(object => foodStage(object))
    assert.equal(meals.length, 1)
    assert.deepEqual(meals[0].location, { kind: 'carried', humanId: human.id })
  }
})

test('poser une pièce crue mesure toute sa masse, puis le feu transmet progressivement sa chaleur', () => {
  const { world, human, carry, cell } = camp()
  const meat = carry('meat', .46), put = { type: 'placeByFire', targetId: meat.id, cell } as const
  assert.deepEqual(resolveMealWork(world, human, put), { state: 'refused', reason: 'unavailable' })
  world.fires = [{ cell, intensity: 1, fuel: 1 }]
  world.tiles[cell].freshwater = 'river'
  assert.deepEqual(resolveMealWork(world, human, put), { state: 'refused', reason: 'unsafe' })
  assert.equal(meat.location.kind, 'carried')
  delete world.tiles[cell].freshwater
  assert.deepEqual(resolveMealWork(world, human, put), { state: 'performed', effect: 'placedByFire', massKg: .46 })
  assert.deepEqual(resolveMealWork(world, human, put), { state: 'refused', reason: 'notHeld' })
  assert.equal(foodStage(meat), 'raw')
  updateCooking(world, 1)
  assert.equal(meat.parts[0].cooked, .2)
  assert.equal(foodStage(meat), 'raw')
  updateCooking(world, 4)
  assert.equal(foodStage(meat), 'cooked')
})

test('le dépôt du bois à un emplacement mieux ventilé ne change ni son humidité ni ses propriétés', () => {
  const { world, human, carry } = camp()
  const branch = carry('branch', .33)
  branch.wetness = .78
  const site = { x: 3.5, y: human.y, at: 90 }
  assert.deepEqual(resolveVentilatedWood(world, human, branch.id), { state: 'refused', reason: 'unavailable' })
  human.sensoryMemory = { breath: { load: 0, fedAt: { x: human.x, y: human.y, at: 60 },
    choking: { x: human.x, y: human.y, at: 75 }, clearer: site } }
  const cell = Math.floor(site.y) * world.width + Math.floor(site.x)
  world.tiles[cell].freshwater = 'river'
  assert.deepEqual(resolveVentilatedWood(world, human, branch.id), { state: 'refused', reason: 'unsafe' })
  delete world.tiles[cell].freshwater
  const rival = depositMaterial(world, 'branch', site, .35)!
  assert.deepEqual(resolveVentilatedWood(world, human, branch.id), { state: 'refused', reason: 'occupied' })
  assert.ok(human.sensoryMemory.breath?.fedAt)
  rival.location = { kind: 'carried', humanId: 'human-2' }
  assert.deepEqual(resolveVentilatedWood(world, human, branch.id), { state: 'performed', effect: 'woodVentilated', massKg: .33 })
  assert.deepEqual(branch.location, { kind: 'ground', x: site.x, y: site.y })
  assert.equal(branch.wetness, .78)
  assert.equal(human.sensoryMemory.breath?.fedAt, undefined)
  assert.deepEqual(resolveVentilatedWood(world, human, branch.id), { state: 'refused', reason: 'notHeld' })
})

test('la décision ordinaire conserve le motif du refus puis le résultat du dépôt, avant toute cuisson', () => {
  const { world, human, carry, cell } = camp()
  const meat = carry('meat', .21)
  const brain = new LocalLearningBrain()
  const action = { type: 'placeByFire', targetId: meat.id, cell } as const
  const act = () => applyDecision(world, human, action, brain, () => .5)
  act()
  const recorded = { kind: 'work', at: world.elapsedSeconds, action: action.type, targetId: meat.id }
  assert.deepEqual(human.lastAction, { ...recorded, state: 'refused', reason: 'unavailable' })
  world.fires = [{ cell, fuel: 1, intensity: 1 }]
  const view = perceive(world, human)
  act()
  assert.deepEqual(human.lastAction, { ...recorded, state: 'performed', effect: 'placedByFire', massKg: .21 })
  recordLocationSightings(human, view, workedPiece(world, human, view))
  const memory = human.locationSightings?.find(site => site.id === meat.parts[0].id)
  assert.equal(memory?.stock, 'present')
  assert.equal(memory?.foodStage, 'raw')
  assert.deepEqual(meat.location, { kind: 'ground', x: memory?.x, y: memory?.y })
  assert.equal(foodStage(meat), 'raw')
  assert.equal(human.mealKnowledge, undefined)
})
