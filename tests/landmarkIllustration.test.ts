import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { worldCaves } from '../src/engine/caves'
import { generateWorld } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { groundDropPoint, pickGroundMaterial, pickIllustration } from '../src/renderer/entityIllustration'
import { pickCave, pickHearth } from '../src/renderer/landmarkIllustration'
import { materialSprite, materialSpriteKey } from '../src/renderer/materialIllustration'

test('la voûte, le foyer et la branche déposée sous un humain disposent de cibles distinctes', () => {
  const world = generateWorld(37)
  const cave = worldCaves(world)[0]
  assert.ok(cave)
  for (const scale of [2, 20]) {
    assert.deepEqual(pickCave(world, cave, scale), { kind: 'cave', id: cave.id })
    assert.deepEqual(pickCave(world, { x: cave.x, y: cave.y - cave.radius * .7 }, scale), { kind: 'cave', id: cave.id })
  }
  const human = world.humans[0], cell = Math.floor(human.x) + world.width * Math.floor(human.y)
  world.fires = [{ cell, intensity: .8, fuel: .5, hearth: true }]
  const center = { x: cell % world.width + .5, y: Math.floor(cell / world.width) + .5 }
  assert.deepEqual(pickHearth(world, center, 10), { kind: 'hearth', cell })
  delete world.fires[0].hearth
  assert.equal(pickHearth(world, center, 10), undefined)
  const branch = depositMaterial(world, 'branch', human, .2)
  assert.ok(branch)
  assert.equal(pickIllustration(world, human, 10).humanId, human.id)
  assert.equal(pickGroundMaterial(world, human, 10), branch.id)
  branch.location = { kind: 'carried', humanId: human.id }
  assert.notEqual(pickGroundMaterial(world, human, 10), branch.id)
})

test('le cache des silhouettes change avec l’allumage, les pierres à feu et la cuisson', () => {
  const world = generateWorld(11), point = world.humans[0]
  const stone = depositMaterial(world, 'stone', point, .1)
  const wood = depositMaterial(world, 'branch', point, .2)
  const meat = depositMaterial(world, 'meat', point, .2)
  assert.ok(stone && wood && meat)
  const keys = () => [stone, wood, meat].map(item => materialSpriteKey(materialSprite(item, point)))
  const original = keys()
  stone.parts[0].fireStone = true
  wood.parts[0].lit = true
  meat.parts[0].cooked = .5
  const changed = keys()
  assert.ok(changed.every((key, index) => key !== original[index]))
  meat.parts[0].cooked = 1
  assert.notEqual(keys()[2], changed[2])
})

test('le bois débité et la hache ont chacun une silhouette propre qui suit aussi les transformations de matière', () => {
  const world = generateWorld(11), point = world.humans[0]
  const wood = depositMaterial(world, 'branch', point, 1.2)
  const stone = depositMaterial(world, 'stone', point, 0.6)
  assert.ok(wood && stone)
  const key = () => materialSpriteKey(materialSprite(wood, point))
  const branch = key()
  wood.parts[0].woodForm = 'billet'
  assert.notEqual(key(), branch)
  wood.parts[0].kind = 'charcoal'
  assert.equal(materialSprite(wood, point).billet, false)
  const blank = materialSpriteKey(materialSprite(stone, point))
  stone.implement = { kind: 'stoneAxe', uses: 12 }
  assert.notEqual(materialSpriteKey(materialSprite(stone, point)), blank)
})

test('à faible zoom le dépôt vise le sol sous la silhouette touchée, même quand les objets se chevauchent', () => {
  const world = generateWorld(37)
  world.objects = []
  const stone = depositMaterial(world, 'stone', { x: 10.65, y: 12.75 }, .2)
  const branch = depositMaterial(world, 'branch', { x: 10.65, y: 12.75 }, .2)
  assert.ok(stone && branch)
  const scale = 2
  // The stone is visible a full tile north of its physical position. The selected branch is drawn on top.
  const stoneFace = { x: 10.65, y: 11.35 }
  assert.notEqual(Math.floor(stoneFace.y), 12)
  assert.deepEqual(groundDropPoint(world, stoneFace, scale, branch.id), { x: 10.65, y: 12.75 })
  world.objects = [branch]
  assert.deepEqual(groundDropPoint(world, stoneFace, scale, branch.id), stoneFace)
  const bareGround = { x: 15.83, y: 8.27 }
  assert.deepEqual(groundDropPoint(world, bareGround, scale, branch.id), bareGround)

  const cell = 23 + world.width * 20
  world.fires = [{ cell, intensity: 1, fuel: .7, hearth: true }]
  const fireFace = { x: 23.5, y: 18.9 }
  assert.ok(depositMaterial(world, 'stone', { x: 23.5, y: 19.8 }, .2))
  assert.deepEqual(groundDropPoint(world, fireFace, scale, branch.id), { x: 23.5, y: 20.5 })
})
