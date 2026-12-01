import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { applyGodPower } from '../src/engine/godPowers'
import { generateWorld } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { pickIllustration } from '../src/renderer/entityIllustration'

test('la visée distingue un objet, le squelette en dessous et la cuvette après leur retrait', () => {
  const world = generateWorld(37)
  const point = { x: 10.5, y: 10.5 }
  const human = world.humans[0]
  world.humans = [human]
  Object.assign(human, { x: 20.5, y: 20.5 })
  world.animals = []
  world.resources = []
  world.objects = []
  world.remains = [{ ...point, species: 'rabbit', sourceId: 'animal-924', decay: 1, bonesTaken: 2 }]
  world.brinePools = [{ ...point, id: 'brine-1', capacityKg: 20, waterKg: 10, dissolvedSaltKg: 1 }]
  const crystal = depositMaterial(world, 'salt', point, .1, 'brine-1')
  assert.ok(crystal)
  assert.deepEqual(pickIllustration(world, point, 5), { objectId: crystal.id })
  const inspect = (targetId: string) => applyGodPower(world, { power: 'inspect', point, radius: 1, targetId }, () => .5)
  assert.equal(inspect(crystal.id).objectId, crystal.id)
  crystal.location = { kind: 'carried', humanId: human.id }
  assert.equal(inspect(crystal.id).ok, false)
  assert.deepEqual(pickIllustration(world, point, 5), { remainsId: 'animal-924' })
  world.remains[0].bonesTaken = 3
  assert.deepEqual(pickIllustration(world, point, 5), { poolId: 'brine-1' })
  assert.equal(inspect('brine-1').poolId, 'brine-1')
})
