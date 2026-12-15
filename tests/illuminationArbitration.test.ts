import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { World } from '../src/types/simulation'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { chooseEndeavour } from '../src/engine/illumination/endeavours'
import { chooseCraft } from '../src/engine/illumination/implements'
import { explorationRoute } from '../src/engine/illumination/routes'
import { perceive } from '../src/engine/systems/interactionSystem'

function suppliedCamp() {
  const width = 46, height = 8, position = { x: 22.5, y: 3.5 }
  const person = createFounder('human-1', 'Ana', position, () => 0.7)
  Object.assign(person, { health: 100, energy: 100, hunger: 0, thirst: 0, reproductionCooldown: 60 })
  const world: World = { width, height, elapsedSeconds: 30, seed: 4, randomState: 31, nextHumanId: 2, maxGeneration: 1,
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry',
    islands: [{ id: 'main', name: 'Camp', ...position }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: width - 0.5, y: height - 0.5 }],
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [person], resources: [{ id: 'food-1', kind: 'berry_safe', x: position.x, y: position.y, regrowthRemaining: 0 }],
    objects: [], animals: [], fireStonesSeeded: true }
  world.tiles[0].island = 'northwest'
  world.tiles[width * height - 1].island = 'southeast'
  world.tiles[3 * width + 21].freshwater = 'spring'
  const piece = depositMaterial(world, 'branch', position, 0.5)
  assert.ok(piece)
  const engine = new SimulationEngine(world)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: person.id }).ok)
  return { world, person, piece, engine }
}

test('après du temps passé à l’atelier, une reconnaissance abordable peut partir malgré les provisions et la pièce à façonner', () => {
  const { world, person, piece, engine } = suppliedCamp()
  person.dna.curiosity = 0.8
  person.illuminationMind = { occupation: { focus: 'workshop', since: world.elapsedSeconds - 2,
    attempted: { workshop: world.elapsedSeconds - 1, survey: world.elapsedSeconds - 4, shelter: world.elapsedSeconds - 1 } } }
  assert.equal(chooseEndeavour(perceive(world, person))?.pursuit, 'workshop', 'la séquence de travail récente garde sa continuité')

  person.illuminationMind.occupation = { focus: 'workshop', since: world.elapsedSeconds - 20,
    attempted: { workshop: world.elapsedSeconds - 1, survey: world.elapsedSeconds - 20, shelter: world.elapsedSeconds - 1 } }
  const view = perceive(world, person)
  assert.equal(chooseCraft(view)?.decision.type, 'craftImplement', 'la pièce et le geste restent accessibles')
  assert.equal(chooseEndeavour(view)?.pursuit, 'survey')
  engine.advance(1)
  assert.equal(person.illuminationMind.occupation?.focus, 'survey')
  assert.equal(person.lastAction?.kind, 'move')
  assert.equal(piece.implement, undefined)
})

test('face à la même frontière et à la même pièce, la curiosité modifie le choix à réserves égales', () => {
  const { world, person } = suppliedCamp()
  person.illuminationMind = { occupation: { focus: 'workshop', since: world.elapsedSeconds - 20,
    attempted: { workshop: world.elapsedSeconds - 1, survey: world.elapsedSeconds - 11, shelter: world.elapsedSeconds - 1 } } }
  const view = perceive(world, person)
  const decision = (curiosity: number) => chooseEndeavour({ ...view, dna: { ...view.dna, curiosity } })?.pursuit
  assert.equal(decision(0.1), 'workshop')
  assert.equal(decision(1), 'survey')
})

test('un trajet qui dévoile sa frontière peut se poursuivre vers la suivante sans abandon à chaque pas', () => {
  const { world, person } = suppliedCamp()
  person.dna.curiosity = 0.8
  person.illuminationMind = { survey: { x: person.x - 1, y: person.y },
    occupation: { focus: 'survey', since: world.elapsedSeconds - 1,
      attempted: { workshop: world.elapsedSeconds - 1, survey: world.elapsedSeconds - 1, shelter: world.elapsedSeconds - 1 } } }
  const view = perceive(world, person)
  const route = explorationRoute(view, person.illuminationMind.survey)
  assert.ok(route)
  assert.notDeepEqual(route.destination, person.illuminationMind.survey)
  const walk = { kind: 'move', state: 'walking', direction: route.direction, distance: 1, position: { x: person.x, y: person.y },
    at: world.elapsedSeconds - 1 } as const
  assert.equal(chooseEndeavour({ ...view, lastAction: walk })?.pursuit, 'survey')
  assert.equal(chooseEndeavour({ ...view, lastAction: { ...walk, direction: { x: -route.direction.x, y: -route.direction.y } } })?.pursuit,
    'workshop')
})

test('un loup perçu sur la seule issue abaisse l’intérêt de cette reconnaissance', () => {
  const { world, person } = suppliedCamp()
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    if (y === 3 && x >= 21) continue
    world.tiles[y * world.width + x] = { biome: 'deep_water', elevation: -1, island: null }
  }
  person.illuminationMind = { occupation: { focus: 'workshop', since: world.elapsedSeconds - 20,
    attempted: { workshop: world.elapsedSeconds - 1, canoe: world.elapsedSeconds - 1, survey: world.elapsedSeconds - 20 } } }
  const view = perceive(world, person)
  const safe = chooseEndeavour(view)
  assert.ok(safe?.pursuit === 'survey' && safe.survey)
  const threatened = { ...view, nearby: [...view.nearby,
    { ...safe.survey, kind: 'predator', species: 'wolf', id: 'wolf-1', inReach: false } as const] }
  const alternative = chooseEndeavour(threatened)
  assert.ok(alternative)
  assert.notEqual(alternative.pursuit, 'survey')
})

test('une soif forte donne la priorité à l’eau pendant un projet volontaire', () => {
  const { world, person, engine } = suppliedCamp()
  person.thirst = 94
  person.illuminationMind = { occupation: { focus: 'survey', since: world.elapsedSeconds - 1,
    attempted: { survey: world.elapsedSeconds - 1 } } }
  engine.advance(1)
  const outcome = person.lastAction
  assert.ok(outcome?.kind === 'contact' && outcome.consumption?.source === 'fresh_water')
  assert.ok(person.thirst < 94)
})

test('une pièce refusée laisse une autre activité se dérouler puis redevient éligible après une nouvelle observation', () => {
  const { world, person, piece } = suppliedCamp()
  person.illuminationMind = { occupation: { focus: 'workshop', since: world.elapsedSeconds - 2,
    attempted: { workshop: world.elapsedSeconds - 1, survey: world.elapsedSeconds - 20, shelter: world.elapsedSeconds - 1 } } }
  const view = perceive(world, person)
  assert.equal(chooseEndeavour(view)?.decision.type, 'craftImplement')
  const outcome = { kind: 'work', state: 'refused', at: world.elapsedSeconds - 1,
    action: 'craftImplement', targetId: piece.id, reason: 'unavailable' } as const
  assert.equal(chooseEndeavour({ ...view, lastAction: outcome })?.pursuit, 'survey')
  assert.equal(chooseEndeavour({ ...view, lastAction: { ...outcome, targetId: 'other-piece' } })?.decision.type, 'craftImplement')
  assert.equal(chooseEndeavour({ ...view, lastAction: { ...outcome, at: world.elapsedSeconds - 3 } })?.decision.type, 'craftImplement')
})
