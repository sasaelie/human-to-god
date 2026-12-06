import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial, materialReach } from '../src/engine/materials'
import { chooseEndeavour } from '../src/engine/illumination/endeavours'
import { chooseCraft } from '../src/engine/illumination/implements'
import { chooseHut, HUT_COVER_KG, HUT_FRAME_KG, hutComplete } from '../src/engine/illumination/huts'
import { chooseSocialLife } from '../src/engine/illumination/socialLife'
import { chooseStoneSearch } from '../src/engine/illumination/woodSearch'
import { perceive } from '../src/engine/systems/interactionSystem'
import { SIGHT_RADIUS } from '../src/engine/systems/perceptionIndex'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'
import type { AgentDecision, AgentPerception } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'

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

function knownSupply(kind: 'branch' | 'fiber', kg: number) {
  const { world, camp, person } = valley(62)
  const source = { x: camp.x + 20, y: camp.y }
  const piece = depositMaterial(world, kind, source, kg)
  assert.ok(piece)
  world.fireStonesSeeded = true
  for (const x of [camp.x - 1, camp.x + 10, source.x + 1]) {
    world.tiles[Math.floor(camp.y) * world.width + Math.floor(x)].freshwater = 'spring'
  }
  if (kind === 'branch') world.resources.push({ id: 'resource-1', x: camp.x - 1, y: camp.y + 1, kind: 'berry_safe', regrowthRemaining: 0 })
  Object.assign(person, source)
  // The earlier walk records real sightings at the usual rate. The normal brain
  // takes over at camp, with the old piece now outside its local perception.
  const scout = new class extends LocalLearningBrain {
    override decide(view: AgentPerception): AgentDecision {
      if (view.x <= camp.x + 0.01) return { type: 'idle' }
      return { type: 'move', reason: 'explore', direction: { x: -1, y: 0 },
        waypoint: { x: Math.max(camp.x, view.x - 3), y: camp.y } }
    }
  }()
  const observed = new SimulationEngine(world, scout)
  for (let step = 0; step < 100 && person.x > camp.x + 0.01; step++) observed.advance(0.25)
  assert.equal(person.x, camp.x)
  assert.ok(person.locationSightings?.some(place => place.id === piece.id && place.family === 'material'))
  Object.assign(person, { hunger: 0, thirst: 0, energy: 100, health: 100, thermalLoad: 0, nextDecisionAt: world.elapsedSeconds })
  return { world, person, camp, source, piece, clock: observed.clock }
}

test('un Illuminé revient vers un stock d’atelier aperçu puis façonne la pièce seulement si elle existe à portée', () => {
  const { world, person, source, piece, clock } = knownSupply('branch', 0.5)
  const missing = structuredClone(world)
  missing.objects = missing.objects?.filter(object => object.id !== piece.id)
  const view = perceive(world, person)
  assert.ok(!view.workshop?.options.some(option => option.id === piece.id))
  assert.equal(chooseCraft(view)?.decision.type, 'move')
  assert.deepEqual(chooseCraft(view), chooseCraft(perceive(missing, missing.humans[0])))
  const absent = new SimulationEngine(missing, undefined, clock)
  const engine = new SimulationEngine(world, undefined, clock)
  for (let step = 0; step < 160 && !piece.implement; step++) {
    engine.advance(0.25)
    if (piece.implement) assert.ok(Math.hypot(person.x - source.x, person.y - source.y) <= materialReach)
  }
  assert.equal(piece.implement?.kind, 'huntingStaff')
  assert.ok(piece.location.kind === 'carried' && piece.location.humanId === person.id)
  let checked = false
  for (let step = 0; step < 700 && !checked; step++) {
    absent.advance(0.05)
    const visitor = missing.humans[0]
    const memory = visitor.locationSightings?.find(place => place.id === piece.id)
    if (memory?.checkedEmptyAt === undefined) continue
    assert.ok(Math.hypot(visitor.x - source.x, visitor.y - source.y) <= 2.2)
    checked = true
  }
  assert.ok(checked)
  assert.ok(!missing.objects?.some(object => object.implement))
  assert.equal(chooseCraft(perceive(missing, missing.humans[0])), undefined)
})

test('la collecte pour une cabane reprend après relecture et après une pause pour boire', () => {
  const { world, person, camp, piece, clock } = knownSupply('fiber', HUT_COVER_KG)
  const cell = Math.floor(camp.y) * world.width + Math.floor(camp.x)
  world.huts = [{ id: `hut-${cell}`, ...camp, builderId: person.id, frameKg: HUT_FRAME_KG, coverKg: 0, residents: [] }]
  const first = chooseHut(perceive(world, person))
  assert.equal(first?.decision.type, 'move')
  assert.deepEqual(first?.hutTrip, { site: camp, need: 'cover' })
  const initial = new SimulationEngine(world, undefined, clock)
  initial.advance(0.5)
  assert.deepEqual(person.illuminationMind?.hutTrip, first?.hutTrip)
  const saved = structuredClone(world)
  assert.ok(isValidWorld(saved))
  const engine = new SimulationEngine(saved, undefined, initial.clock)
  const carrier = saved.humans[0], hut = saved.huts![0]
  carrier.thirst = 96
  for (let step = 0; step < 30 && (carrier.thirst ?? 0) > 85; step++) engine.advance(0.25)
  assert.ok((carrier.thirst ?? 100) < 85)
  assert.equal(hut.coverKg, 0)
  assert.deepEqual(carrier.illuminationMind?.hutTrip, first?.hutTrip)
  let carriedOutOfSight = false
  for (let step = 0; step < 200 && !hutComplete(hut); step++) {
    engine.advance(0.25)
    const stock = saved.objects?.find(object => object.id === piece.id)
    if (stock?.location.kind === 'carried' && stock.location.humanId === carrier.id && carrier.x - camp.x > SIGHT_RADIUS)
      carriedOutOfSight = true
  }
  assert.ok(carriedOutOfSight)
  assert.ok(hutComplete(hut), carrier.illuminationMind?.history?.join(' / '))
  assert.equal(hut.coverKg, piece.parts[0].mass)
  assert.ok(!saved.objects?.some(object => object.id === piece.id))
})
