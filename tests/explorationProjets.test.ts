import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { chooseEndeavour } from '../src/engine/illumination/endeavours'
import { chooseSocialLife } from '../src/engine/illumination/socialLife'
import { chooseStoneSearch } from '../src/engine/illumination/woodSearch'
import { perceive } from '../src/engine/systems/interactionSystem'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'

function valley(width = 46) {
  const height = 8, camp = { x: 22.5, y: 3.5 }
  const person = createFounder('human-1', 'Ana', camp, () => 0.7)
  Object.assign(person, { energy: 100, hunger: 0, thirst: 0 })
  const world: World = { width, height, elapsedSeconds: 30, seed: 4, randomState: 31, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Camp', ...camp }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: width - 0.5, y: height - 0.5 }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [person], resources: [], objects: [], animals: [] }
  world.tiles[0].island = 'northwest'
  world.tiles[width * height - 1].island = 'southeast'
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: person.id }).ok)
  return { world, camp, person, engine }
}

test('une prospection de pierre infructueuse se termine au chantier et libère la prochaine exploration', () => {
  const { world, camp, person, engine } = valley()
  person.illuminationMind = { woodTrip: { project: 'cabane', origin: camp, treeId: 'tree-1', startedAt: 0 } }
  person.x += 3
  let returns = 0, greatestAfterReturn = 0
  for (let second = 0; second < 20; second++) {
    engine.advance(1)
    if (person.illuminationMind.thought?.includes('Je reviens au chantier après avoir cherché')) returns++
    if (person.illuminationMind.woodTrip?.finished) greatestAfterReturn = Math.max(greatestAfterReturn, Math.hypot(person.x - camp.x, person.y - camp.y))
  }
  assert.ok(returns >= 1 && returns <= 2, 'un seul trajet de retour')
  assert.ok(greatestAfterReturn > 7, 'explore ensuite au-delà du trajet déjà parcouru')
  assert.ok(isValidWorld(structuredClone(world)))
  Object.assign(person, camp)
  for (const wait of [20, 200]) {
    world.elapsedSeconds += wait
    assert.equal(chooseStoneSearch(perceive(world, person), 'pirogue', { id: 'tree-2' }), undefined)
  }
  assert.ok(depositMaterial(world, 'stone', camp, 0.5))
  assert.equal(chooseStoneSearch(perceive(world, person), 'cabane', { id: 'tree-1' })?.decision.type, 'craftImplement')
})

test('un souvenir démenti et une source sur l’autre rive ne suffisent pas à arrêter le repérage de l’eau', () => {
  const { world, person } = valley()
  person.reproductionCooldown = 50
  world.resources.push({ id: 'resource-1', kind: 'berry_safe', x: 21.5, y: person.y, regrowthRemaining: 0 })
  for (const col of [24, 25, 26, 27]) for (let y = 0; y < world.height; y++) {
    world.tiles[y * world.width + col] = { biome: 'deep_water', island: null, elevation: -1 }
  }
  world.tiles[3 * world.width + 29].freshwater = 'spring'
  person.spatialMemory = [{ x: 19.5, y: person.y, kind: 'water', timestamp: 0, strength: 0.9 }]
  const view = perceive(world, person)
  assert.ok(view.nearby.some(site => site.kind === 'fresh_water' && site.directPathBlocked))
  const plan = chooseEndeavour(view)
  assert.equal(plan?.pursuit, 'survey')
  assert.match(plan.thought, /eau douce/)
})

test('un adulte nourri, libre de chantier et de recherche de partenaire explore au-delà de ses provisions connues', () => {
  const { world, person } = valley()
  person.reproductionCooldown = 50
  world.resources.push({ id: 'resource-1', kind: 'berry_safe', x: person.x, y: person.y, regrowthRemaining: 0 })
  world.tiles[3 * world.width + 21].freshwater = 'spring'
  const view = perceive(world, person)
  const choice = chooseEndeavour(view)
  assert.equal(choice?.pursuit, 'survey')
  assert.match(choice.thought, /découvrir/)
  assert.equal(chooseEndeavour({ ...view, energy: 36 }), undefined)
})

test('la recherche de partenaire garde son cap et évalue le retour à la source actuellement à portée', () => {
  const { world, person } = valley(146)
  person.thirst = 30
  person.spatialMemory = [{ x: 139.5, y: person.y, kind: 'water', timestamp: 0, strength: 1 }]
  world.tiles[3 * world.width + 22].freshwater = 'spring'
  const plan = chooseSocialLife(perceive(world, person))
  assert.equal(plan?.purpose, 'exploration')
  assert.ok(plan.survey)
})
