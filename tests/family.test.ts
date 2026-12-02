import { requestMeeting } from './courtshipFixture'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { archivedIndividual, familyDetails, familyRecord } from '../src/engine/family'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'
import { formatIndividualAge } from '../src/components/formatIndividualAge'

test('la fiche exprime uniquement les années et mois révolus de l’individu', () => {
  assert.equal(formatIndividualAge(0), '0 mois')
  assert.equal(formatIndividualAge(0.5), '6 mois')
  assert.equal(formatIndividualAge(0.999), '11 mois')
  assert.equal(formatIndividualAge(1), '1 an')
  assert.equal(formatIndividualAge(1.5), '1 an et 6 mois')
  assert.equal(formatIndividualAge(1.999), '1 an et 11 mois')
  assert.equal(formatIndividualAge(2), '2 ans')
  assert.equal(formatIndividualAge(17.96), '17 ans et 11 mois')
  assert.equal(formatIndividualAge(25 + 1 / 12), '25 ans et 1 mois')
})

test('la filiation reste navigable dans les deux sens après décès et disparition de la dépouille humaine', () => {
  const world = generateWorld(37)
  const [first, second] = world.humans
  world.humans.length = 2
  Object.assign(second, { x: first.x, y: first.y })
  for (const parent of [first, second]) Object.assign(parent, { age: 24, health: 100, hunger: 0, energy: 90, reproductionCooldown: 0 })
  requestMeeting(world, first, second)
  updatePhysiology(world, 0.05, () => .5)
  resolveHumanBirths(world, () => .5, world.elapsedSeconds + 0.05)
  const child = world.humans[2]
  assert.ok(child)
  const childRecord = familyRecord(child)
  const relatives = () => familyDetails(world, child.id, childRecord)
  assert.deepEqual(relatives().parents.map(p => p.label), [first.name, second.name])

  const engine = new SimulationEngine(world)
  const kill = (id: string) => engine.usePower({ power: 'smite', point: first, radius: 1, targetId: id })
  assert.ok(kill(first.id).ok)
  assert.deepEqual(relatives().parents.map(p => p.status), ['dead', 'living'])
  assert.ok(kill(child.id).ok)
  const parentRecord = archivedIndividual(world, first.id)
  assert.ok(parentRecord)
  world.remains = []
  assert.equal(parentRecord.death?.cause, 'sous la foudre')
  assert.ok(parentRecord.death.logs.at(-1)?.includes('sous la foudre'))
  assert.deepEqual(familyDetails(world, first.id, parentRecord).children, [{ id: child.id, label: child.name, status: 'dead' }])
})

test('une parenté historique sans nom conserve son identifiant et ne crée aucun ancêtre fictif', () => {
  const world = generateWorld(17)
  const child = world.humans[0]
  child.parentIds = ['human-absent', world.humans[1].id]
  const { parents } = familyDetails(world, child.id, familyRecord(child))
  assert.deepEqual(parents[0], { id: 'human-absent', label: 'human-absent', status: 'unknown' })
  assert.equal(parents[1].status, 'living')
  assert.equal(world.familyArchive, undefined)
})
