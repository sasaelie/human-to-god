import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { MaterialAction, MaterialKind, MaterialObject } from '../src/types/materials'
import type { Human, Remains, World } from '../src/types/simulation'
import { climateOf, SEASON_SECONDS } from '../src/engine/climate'
import { forestTrees, hasMatureCrown } from '../src/engine/forest'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { applyMaterialAction, availableBones, boneYields, carriedObjects, depositMaterial, initializeMaterials,
  materialMass, materialOpportunities, materialPosition, materialShelterAt, skeletalRevision, updateMaterialGrowth } from '../src/engine/materials'
import { leaveRemains } from '../src/engine/remains'
import { interceptBite, useTool } from '../src/engine/toolSystem'

const position = { x: 2.75, y: 1.5 }
function clearing() {
  const human = createFounder('human-1', 'Ayla', position, () => 0.5)
  const world: World = { width: 7, height: 3, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 2,
    tiles: Array.from({ length: 21 }, () => ({ biome: 'grass', island: 'main', elevation: 0.2 })),
    islands: [{ id: 'main', name: 'Clairière', ...position }], humans: [human], animals: [], resources: [], objects: [] }
  return { world, human }
}
const tryGesture = (world: World, human: Human, action: MaterialAction) => applyMaterialAction(world, human, action)
function take(world: World, human: Human, object: MaterialObject) {
  assert.ok(tryGesture(world, human, { gesture: 'take', targetId: object.id })?.success)
}
function loose(world: World, kind: MaterialKind, mass?: number) {
  const object = depositMaterial(world, kind, position, mass)
  assert.ok(object)
  return object
}

test('la carte produit un stock fini et traçable sur les trois îles ; la migration ne duplique pas un stock consommé', () => {
  const world = generateWorld(42091)
  const bases = new Set(['branch', 'stone', 'fiber'])
  const initial = world.objects!.filter(object => bases.has(object.parts[0].kind))
  const trees = forestTrees(world)
  const islands = new Set()
  for (const object of initial) {
    assert.equal(object.parts[0].id, object.id)
    assert.ok(object.location.kind === 'ground')
    const { x, y } = object.location, cell = Math.floor(y) * world.width + Math.floor(x)
    islands.add(world.tiles[cell].island)
    const source = object.parts[0].sourceId
    if (object.parts[0].kind === 'branch') assert.ok(trees.some(tree => tree.id === source && tree.x === x && tree.y === y))
    else assert.equal(source, `terrain-${cell}`)
  }
  assert.equal(islands.size, 3)
  assert.ok(initial.length > 10)
  const old = structuredClone(world)
  delete old.objects
  delete old.nextObjectId
  const rng = old.randomState
  initializeMaterials(old)
  assert.deepEqual(old.objects, initial)
  assert.equal(old.randomState, rng)
  old.objects = []
  initializeMaterials(old)
  assert.deepEqual(old.objects, [])
})

test('portage, charge et gestes vérifient le propriétaire, le terrain et les mains au moment de la résolution', () => {
  const { world, human } = clearing()
  const other = createFounder('human-2', 'Iris', position, () => 0.5)
  world.humans.push(other)
  const stone = loose(world, 'stone'), branch = loose(world, 'branch'), plant = loose(world, 'fiber'), heavy = loose(world, 'stone', 9)
  const energy = human.energy
  assert.equal(tryGesture(world, human, { gesture: 'take', targetId: heavy.id }), undefined)
  assert.equal(tryGesture(world, human, { gesture: 'invent', targetId: stone.id } as unknown as MaterialAction), undefined)
  assert.equal(human.energy, energy)
  take(world, human, branch)
  take(world, human, stone)
  assert.equal(tryGesture(world, other, { gesture: 'drop', targetId: stone.id }), undefined)
  assert.equal(tryGesture(world, human, { gesture: 'take', targetId: plant.id }), undefined)
  assert.equal(tryGesture(world, human, { gesture: 'join', targetId: branch.id, otherId: stone.id })?.success, false)
  human.x += 1
  assert.deepEqual(materialPosition(world, stone), { x: human.x, y: human.y })
  assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: stone.id })?.success)
  human.x = 2.75
  stone.location = { kind: 'ground', x: 4.05, y: human.y }
  world.tiles[world.width + 3].freshwater = 'lake'
  assert.equal(tryGesture(world, human, { gesture: 'take', targetId: stone.id }), undefined)
  assert.equal(materialOpportunities(world, human).some(action => action.targetId === stone.id), false)
  leaveRemains(world, human)
  assert.deepEqual(branch.location, { kind: 'ground', ...position })
  assert.deepEqual(carriedObjects(world, human.id), [])
})

test('liaison observée : humidifier la même fibre change le maintien d’un même poids, toutes les pièces persistent', () => {
  const { world, human } = clearing()
  const fibre = loose(world, 'fiber', 0.04), stick = loose(world, 'branch', 0.75)
  const inputs = [stick.parts[0].id, fibre.parts[0].id]
  take(world, human, stick)
  take(world, human, fibre)
  const bind = { gesture: 'join', targetId: stick.id, otherId: fibre.id } as const
  assert.equal(tryGesture(world, human, bind)?.joined, false)
  assert.equal(world.objects?.length, 2)
  fibre.wetness = 1
  assert.ok(materialOpportunities(world, human).some(action => action.gesture === 'join' && action.otherId === fibre.id))
  assert.equal(tryGesture(world, human, bind)?.joined, true)
  assert.deepEqual(stick.parts.map(part => part.id), inputs)
  assert.equal(materialMass(stick), 0.79)
  assert.equal(stick.wetness, 0.04 / 0.79)
  assert.equal(world.objects?.length, 1)
  assert.equal(tryGesture(world, human, bind), undefined)
})

test('les os disponibles diminuent à chaque prélèvement ; un éclat d’abrasion reste traçable, transportable et réutilisable', () => {
  const { world, human } = clearing()
  const source: Remains = { ...position, species: 'rabbit', sourceId: 'animal-8', decay: 0 }
  world.remains = [source]
  const detach = { gesture: 'detach', targetId: source.sourceId } as const
  assert.equal(tryGesture(world, human, detach), undefined)
  source.decay = 1
  assert.equal(availableBones(source), boneYields.rabbit)
  assert.equal(skeletalRevision(world), 0)
  assert.ok(tryGesture(world, human, detach)?.success)
  assert.equal(skeletalRevision(world), 1)
  const bone = carriedObjects(world, human.id)[0], startingMass = materialMass(bone)
  const stone = loose(world, 'stone')
  for (let trial = 0; trial < 12; trial++) assert.ok(tryGesture(world, human, { gesture: 'rub', targetId: bone.id, otherId: stone.id }))
  const chips = world.objects!.filter(object => object.parts[0].fragmentOf === bone.id)
  assert.equal(chips.length, 1)
  const chip = chips[0]
  assert.equal(chip.parts[0].sourceId, source.sourceId)
  assert.equal(chip.parts[0].kind, 'bone')
  assert.equal(materialMass(chip) + materialMass(bone), startingMass)
  assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: bone.id })?.success)
  take(world, human, chip)
  const fibre = loose(world, 'fiber')
  take(world, human, fibre)
  assert.ok(tryGesture(world, human, { gesture: 'join', targetId: chip.id, otherId: fibre.id })?.joined)
  assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: chip.id })?.success)
  for (let left = boneYields.rabbit - 1; left > 0; left--) {
    assert.equal(availableBones(source), left)
    assert.ok(tryGesture(world, human, detach)?.success)
    assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: carriedObjects(world, human.id)[0].id })?.success)
  }
  assert.equal(availableBones(source), 0)
  const energy = human.energy
  assert.equal(tryGesture(world, human, detach), undefined)
  assert.equal(human.energy, energy)
  assert.equal(skeletalRevision(world), boneYields.rabbit)
})

test('prélever, racler, porter, déchirer puis réemployer une même peau préserve son origine et sa masse', () => {
  const { world, human } = clearing()
  const body: Remains = { ...position, species: 'deer', sourceId: 'animal-3', decay: 0.2 }
  world.remains = [body]
  assert.ok(useTool(world, human, { type: 'takeHide', targetId: body.sourceId }, () => 0))
  const hide = carriedObjects(world, human.id)[0], originalMass = materialMass(hide)
  assert.equal(body.hideTaken, true)
  assert.equal(hide.parts[0].sourceId, body.sourceId)
  assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: hide.id })?.success)
  assert.equal(human.hide, undefined)
  take(world, human, hide)
  const stone = loose(world, 'stone')
  const scrape = tryGesture(world, human, { gesture: 'rub', targetId: hide.id, otherId: stone.id })
  assert.ok(scrape && scrape.abrasionGain > 0)
  assert.ok(tryGesture(world, human, { gesture: 'wear', targetId: hide.id })?.success)
  assert.equal(human.hide, 'deer')
  assert.ok(interceptBite(world, human))
  assert.equal(human.hide, undefined)
  const strips = world.objects!.filter(object => object.parts[0].fragmentOf === hide.id)
  assert.equal(strips.length, 2)
  assert.equal(strips.reduce((mass, object) => mass + materialMass(object), 0), originalMass)
  assert.ok(strips.every(object => object.parts[0].sourceId === body.sourceId && object.abrasion > 0))
  take(world, human, strips[0])
  assert.equal(tryGesture(world, human, { gesture: 'wear', targetId: strips[0].id }), undefined)
  take(world, human, stone)
  assert.ok(tryGesture(world, human, { gesture: 'join', targetId: stone.id, otherId: strips[0].id })?.joined)
})

test('une peau de sauvegarde ancienne matérialisée au décès tombe au sol une seule fois', () => {
  const { world, human } = clearing()
  delete world.objects
  human.hide = 'wolf'
  leaveRemains(world, human)
  assert.equal(world.materialStockPending, true)
  assert.equal((world.objects as MaterialObject[] | undefined)?.length, 1)
  const skins = world.objects!.filter((object: MaterialObject) => object.parts[0].kind === 'hide')
  assert.equal(skins.length, 1)
  assert.equal(skins[0].parts[0].species, 'wolf')
  assert.equal(skins[0].parts[0].sourceId, undefined)
  assert.deepEqual(skins[0].location, { kind: 'ground', ...position })
  assert.equal(human.hide, undefined)
  initializeMaterials(world)
  assert.equal(world.materialStockPending, undefined)
  assert.ok(world.objects!.some((object: MaterialObject) => object.parts[0].kind === 'fiber'))
  assert.equal(world.objects!.filter((object: MaterialObject) => object.parts[0].kind === 'hide').length, 1)
})

test('vent et pousse saisonnière produisent de nouveaux débris en quantité limitée sans recopier les dépôts humains', () => {
  const world = generateWorld(42091)
  world.objects = []
  world.weatherControl = 'dry'
  world.surfaceMoisture = 1
  let calm = false, rainlessSpring = false
  for (let season = 0; season < 16; season++) {
    const at = (season + 0.5) * SEASON_SECONDS
    world.elapsedSeconds = at - 0.05
    const weather = climateOf(world, at)
    const before = world.objects.length
    updateMaterialGrowth(world, 0.05)
    const additions = world.objects.slice(before)
    assert.ok(additions.length <= 2)
    if (weather.windKph < 25) { calm = true; assert.ok(additions.every(object => object.parts[0].kind !== 'branch')) }
    if (weather.season === 'spring' || weather.season === 'summer') rainlessSpring ||= additions.some(object => object.parts[0].kind === 'fiber')
    else assert.ok(additions.every(object => object.parts[0].kind !== 'fiber'))
    for (const object of additions.filter(object => object.parts[0].kind === 'branch')) {
      assert.ok(weather.windKph >= 25)
      assert.ok(forestTrees(world).some(tree => tree.id === object.parts[0].sourceId && hasMatureCrown(world, tree)))
    }
  }
  assert.ok(calm && rainlessSpring)
  assert.ok(world.objects.some(object => object.parts[0].kind === 'branch'))
  world.objects = []
  world.surfaceMoisture = 0
  world.elapsedSeconds = SEASON_SECONDS / 2 - 0.05
  updateMaterialGrowth(world, 0.05)
  assert.equal(world.objects.some(object => object.parts[0].kind === 'fiber'), false)
})

test('le couvert suit les pièces réelles, leur appui, leur surface et le déplacement de leur porteur', () => {
  const { world, human } = clearing()
  const stick = loose(world, 'branch', 0.60), surface = loose(world, 'hide', 1.4)
  assert.equal(materialShelterAt(world, human.x, human.y), 0)
  take(world, human, stick)
  take(world, human, surface)
  assert.ok(tryGesture(world, human, { gesture: 'join', targetId: stick.id, otherId: surface.id })?.success)
  assert.equal(materialShelterAt(world, human.x, human.y), 0)
  assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: stick.id })?.success)
  const center = materialShelterAt(world, human.x, human.y)
  assert.ok(Math.abs(center - 0.675) < 1e-8)
  assert.equal(materialShelterAt(world, human.x, human.y, stick), 0)
  const debris = loose(world, 'stone')
  assert.equal(materialShelterAt(world, human.x, human.y, debris), center)
  const edge = materialShelterAt(world, human.x + 0.5, human.y)
  assert.ok(center > edge && edge > 0)
  assert.equal(materialShelterAt(world, human.x + 1, human.y), 0)
  take(world, human, stick)
  assert.equal(materialShelterAt(world, human.x, human.y), 0)
  human.x += 2
  leaveRemains(world, human)
  assert.equal(materialShelterAt(world, position.x, position.y), 0)
  assert.equal(materialShelterAt(world, human.x, human.y), center)
})

test('l’objet trop lourd pour les mains reste une surface de travail et laisse percevoir la pièce légère juste derrière', () => {
  const { world, human } = clearing()
  const boulder = loose(world, 'stone', 20)
  const small = depositMaterial(world, 'stone', { ...position, x: position.x + 0.22 }, 0.12)!
  const stick = loose(world, 'branch', 0.60)
  take(world, human, stick)
  const actions = materialOpportunities(world, human)
  assert.ok(actions.some(action => action.gesture === 'take' && action.targetId === small.id))
  assert.equal(actions.some(action => action.gesture === 'take' && action.targetId === boulder.id), false)
  assert.ok(actions.some(action => action.gesture === 'rub' && action.targetId === stick.id && action.otherId === boulder.id))
  take(world, human, small)
})

test('le raclage répété sépare une lanière utilisable avant toute morsure', () => {
  const { world, human } = clearing()
  const body: Remains = { ...position, species: 'rabbit', sourceId: 'animal-4', decay: 0.2 }
  world.remains = [body]
  assert.ok(useTool(world, human, { type: 'takeHide', targetId: body.sourceId }, () => 0))
  const hide = carriedObjects(world, human.id)[0], total = materialMass(hide)
  assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: hide.id })?.success)
  take(world, human, hide)
  const stone = loose(world, 'stone', 0.50)
  for (let trial = 0; trial < 12; trial++) assert.ok(tryGesture(world, human, { gesture: 'rub', targetId: hide.id, otherId: stone.id }))
  const strips = world.objects!.filter(object => object.parts[0].fragmentOf === hide.id)
  assert.equal(strips.length, 1)
  const strip = strips[0], part = strip.parts[0]
  assert.equal(part.sourceId, body.sourceId)
  assert.equal(part.species, 'rabbit')
  assert.equal(materialMass(hide) + materialMass(strip), total)
  assert.ok(tryGesture(world, human, { gesture: 'drop', targetId: hide.id })?.success)
  take(world, human, strip)
  take(world, human, stone)
  assert.ok(tryGesture(world, human, { gesture: 'join', targetId: stone.id, otherId: strip.id })?.success)
})
