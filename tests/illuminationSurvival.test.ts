import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deliberate } from '../src/engine/illumination/deliberate'
import { chooseSurvival } from '../src/engine/illumination/survival'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { perceive } from '../src/engine/systems/interactionSystem'
import type { FreshwaterFeature } from '../src/types/simulation'

function viewpoint(source?: { x: number; freshwater: FreshwaterFeature }) {
  const world = generateWorld(42091)
  world.width = world.height = 18
  world.tiles = Array.from({ length: 18 * 18 }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 }))
  if (source) world.tiles[6 * world.width + source.x].freshwater = source.freshwater
  world.humans.length = 1
  world.animals = []
  world.objects = []
  world.remains = []
  world.resources = []
  const human = world.humans[0]
  Object.assign(human, { age: 30, x: 6.5, y: 6.5, energy: 100, health: 100, hunger: 0, thirst: 0, thermalLoad: 0 })
  human.dna.speed = 1
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
  return { world, human }
}

test('une course aller-retour change la décision avant de partir, et une gorgée réellement prise libère le projet', () => {
  const { world, human } = viewpoint({ x: 6, freshwater: 'spring' })
  human.thirst = 24
  const view = perceive(world, human)
  assert.equal(chooseSurvival(view), undefined)
  const before = chooseSurvival(view, undefined, 44)
  assert.equal(before?.intent.need, 'water')
  assert.equal(before?.decision.type, 'interact')
  assert.equal(chooseSurvival({ ...view, thirst: 0 }, before?.intent, 44), undefined)
  assert.equal(human.thirst, 24)
})

test('après un détour un objectif encore inassouvi survit à la baisse du coût prévu', () => {
  const { world, human } = viewpoint({ x: 13, freshwater: 'spring' })
  human.thirst = 44
  const view = perceive(world, human)
  assert.equal(chooseSurvival(view), undefined)
  const departure = chooseSurvival(view, undefined, 38)
  assert.ok(departure && departure.decision.type === 'move')
  const resumed = chooseSurvival({ ...view, time: view.time + 4, thirst: 50 }, departure.intent)
  assert.equal(resumed?.intent.since, view.time)
  assert.deepEqual(resumed?.intent.destination, departure.intent.destination)
  assert.equal(resumed?.decision.type, 'move')
  assert.equal(chooseSurvival({ ...view, thirst: 10 }, resumed?.intent), undefined)
})

test('un souvenir vérifié vide ne devient jamais un repas et une baie mûre retrouvée redevient disponible', () => {
  const { world, human } = viewpoint()
  human.hunger = 85
  human.spatialMemory.push({ x: human.x, y: human.y, kind: 'food', strength: 1, timestamp: world.elapsedSeconds })
  const empty = chooseSurvival(perceive(world, human))
  assert.ok(empty && empty.intent.searching)
  assert.ok(empty.intent.rejected?.some(site => site.need === 'food' && site.x === human.x))
  assert.notEqual(empty.decision.type, 'interact')
  world.resources.push({ id: 'resource-751', x: human.x, y: human.y, kind: 'berry_safe', regrowthRemaining: 0 })
  const ripe = chooseSurvival(perceive(world, human), empty.intent)
  assert.deepEqual(ripe?.decision, { type: 'interact', targetId: 'resource-751' })
})

test('un même voyage demande davantage d’eau sous la chaleur ressentie', () => {
  const { world, human } = viewpoint()
  human.thirst = 32
  const mild = perceive(world, human)
  assert.equal(chooseSurvival(mild), undefined)
  const hot = chooseSurvival({ ...mild, thermalLoad: 60 })
  assert.ok(hot && hot.intent.need === 'water' && hot.intent.searching)
})

test('une proie qui conserve son avance cesse de monopoliser le temps du chasseur', () => {
  const { world, human } = viewpoint()
  human.hunger = 94
  const sight = perceive(world, human)
  const quarry = { id: 'moving-rabbit', kind: 'prey' as const, x: human.x + 5, y: human.y, inReach: false }
  const view = { ...sight, nearby: [quarry] }
  const starting = chooseSurvival(view)
  assert.ok(starting && starting.intent.hunt && starting.decision.type === 'move')
  const later = { ...view, time: view.time + 8 }
  const diverted = chooseSurvival(later, starting.intent)
  assert.ok(diverted?.intent.hunt?.retryAt && diverted.intent.searching)
  assert.match(diverted.reason, /chasse n’aboutit pas/)
  const availableBerry = { id: 'ripe-fruit', kind: 'berry_safe' as const, x: human.x, y: human.y, inReach: true }
  assert.deepEqual(chooseSurvival({ ...later, nearby: [quarry, availableBerry] }, diverted.intent)?.decision,
    { type: 'interact', targetId: 'ripe-fruit' })
})

test('deux points d’eau visibles sont comparés selon le trajet et le loup à la berge', () => {
  const { world, human } = viewpoint()
  human.thirst = 93
  const scene = perceive(world, human)
  const near = { id: 'near-spring', kind: 'fresh_water' as const, x: human.x + 7, y: human.y, inReach: false }
  const far = { id: 'open-spring', kind: 'fresh_water' as const, x: human.x, y: human.y + 9, inReach: false }
  const wolf = { ...near, id: 'wolf-at-bank', kind: 'predator' as const, species: 'wolf' as const }
  assert.equal(chooseSurvival({ ...scene, nearby: [near, far] })?.intent.destination?.id, near.id)
  assert.equal(chooseSurvival({ ...scene, nearby: [near, far, wolf] })?.intent.destination?.id, far.id)
  assert.equal(chooseSurvival({ ...scene, nearby: [near, wolf] })?.intent.destination?.id, near.id)
  const warning = { x: wolf.x, y: wolf.y, fromId: 'witness', predatorId: wolf.id, at: scene.time, strength: 1, confirmed: true as const }
  assert.equal(chooseSurvival({ ...scene, nearby: [near, far], cooperation: { warning } })?.intent.destination?.id, far.id)
  assert.equal(chooseSurvival({ ...scene, time: scene.time + 30, nearby: [near, far], cooperation: { warning } })?.intent.destination?.id, near.id)
})

test('la préparation sans progrès s’arrête après trois gestes et un repas accessible passe en premier', () => {
  const { world, human } = viewpoint()
  human.hunger = 65
  const scene = perceive(world, human)
  const implement = { familiarity: 0.8, quality: 0.1, preparation: { gesture: 'take' as const, targetId: 'branch-1', material: 'branch' as const } }
  const view = { ...scene, implement }
  let choice = chooseSurvival(view)
  assert.equal(choice?.decision.type, 'manipulate')
  for (let t = 1; t < 3; t++) {
    choice = chooseSurvival({ ...view, time: view.time + t }, choice?.intent)
    assert.equal(choice?.decision.type, 'manipulate')
  }
  choice = chooseSurvival({ ...view, time: view.time + 3 }, choice?.intent)
  assert.notEqual(choice?.decision.type, 'manipulate')
  assert.equal(chooseSurvival({ ...view, time: view.time + 4, implement: { ...implement, quality: 0.2 } }, choice?.intent)?.decision.type, 'manipulate')
  const berry = { id: 'ripe-fruit', kind: 'berry_safe' as const, x: view.x, y: view.y, inReach: true }
  assert.notEqual(chooseSurvival({ ...view, hunger: 100 }, choice?.intent)?.decision.type, 'manipulate')
  assert.deepEqual(chooseSurvival({ ...view, nearby: [berry] }, choice?.intent)?.decision, { type: 'interact', targetId: berry.id })
})

test('en double privation, il peut rejoindre une source connue avant de reprendre une recherche sans piste', () => {
  const { world, human } = viewpoint({ x: 13, freshwater: 'spring' })
  Object.assign(human, { hunger: 100, thirst: 100, energy: 0, thermalLoad: -72 })
  const view = { ...perceive(world, human), anticipatedRelief: { direction: { x: -1, y: 0 }, score: 0.1 } }
  const selected = chooseSurvival(view)
  assert.ok(selected?.urgent && selected.intent.need === 'water')
  const action = deliberate(view)
  assert.ok(action?.type === 'move' && action.reason === 'approach' && action.direction.x > 0)
  const engine = new SimulationEngine(world)
  for (let second = 0; second < 16 && (human.thirst ?? 0) > 90; second++) engine.advance(1)
  assert.ok((human.thirst ?? 100) < 90, 'la jauge doit baisser après avoir réellement atteint l’eau')
})

test('entre deux ressources aux directions opposées, des jauges saturées ne font pas repartir vers la plus éloignée à chaque pas', () => {
  const { world, human } = viewpoint({ x: 3, freshwater: 'spring' })
  Object.assign(human, { hunger: 100, thirst: 100, energy: 0 })
  world.resources.push({ id: 'resource-754', x: 12.5, y: human.y, kind: 'berry_safe', regrowthRemaining: 0 })
  const first = chooseSurvival(perceive(world, human))
  assert.equal(first?.intent.need, 'water')
  human.x -= 0.6
  const closer = chooseSurvival(perceive(world, human), first?.intent)
  assert.equal(closer?.intent.need, 'water')
  assert.deepEqual(closer?.intent.destination, first?.intent.destination)
})

test('en cherchant à manger, un voyageur épuisé peut récupérer les forces nécessaires pour chasser', () => {
  const { world, human } = viewpoint()
  Object.assign(human, { energy: 0, hunger: 95, thermalLoad: -70 })
  const local = perceive(world, human)
  const prey = { id: 'moving-rabbit', kind: 'prey' as const, x: human.x, y: human.y, inReach: true }
  const scene = { ...local, nearby: [prey] }
  const rest = chooseSurvival(scene)
  assert.deepEqual(rest?.decision, { type: 'sleep' })
  const fit = chooseSurvival({ ...scene, energy: 5 }, rest?.intent)
  assert.deepEqual(fit?.decision, { type: 'interact', targetId: prey.id })
  const ripe = { ...prey, id: 'edible-fruit', kind: 'berry_safe' as const }
  assert.deepEqual(chooseSurvival({ ...scene, nearby: [ripe, prey] })?.decision, { type: 'interact', targetId: ripe.id })
})

test('réduire le temps prévu vers le seul secours urgent ne déclenche pas un retour vers une recherche sans piste', () => {
  const { world, human } = viewpoint({ x: 13, freshwater: 'spring' })
  Object.assign(human, { hunger: 100, thirst: 94, energy: 7 })
  const view = { ...perceive(world, human), travelSpeed: 0.65 }
  const start = chooseSurvival(view)
  assert.equal(start?.intent.need, 'water')
  assert.ok(start?.intent.destination)
  // The route gets shorter after a better approach is seen, crossing the estimated deadline.
  const sight = { ...view, time: 1, thirst: 95, travelSpeed: 2.4 }
  const near = chooseSurvival(sight, start.intent)
  assert.equal(near?.intent.need, 'water')
  assert.ok(near?.urgent)
  const berry = { id: 'ripe-fruit', kind: 'berry_safe' as const, x: view.x, y: view.y, inReach: true }
  assert.deepEqual(chooseSurvival({ ...sight, nearby: [...sight.nearby, berry] }, start.intent)?.decision,
    { type: 'interact', targetId: berry.id })
})

test('un détour qui ne couvre même pas le retour ne relance pas indéfiniment une sortie déjà engagée', () => {
  const { world, human } = viewpoint({ x: 2, freshwater: 'spring' })
  Object.assign(human, { energy: 0, hunger: 100, thirst: 18 })
  const fruit = { id: 'resource-214', x: 15.5, y: human.y, kind: 'berry_safe' as const, regrowthRemaining: 0 }
  world.resources.push(fruit)
  const view = { ...perceive(world, human), travelSpeed: 0.2 }
  const trip = { need: 'food' as const, since: 0, lastLevel: 100, destination: fruit, evidence: 'seen' as const }
  assert.equal(chooseSurvival(view, trip)?.intent.need, 'food')
  // An actual shortage before reaching the food is a reason to interrupt.
  assert.equal(chooseSurvival({ ...view, thirst: 92 }, trip)?.intent.need, 'water')
  assert.equal(chooseSurvival({ ...view, thermalLoad: 87 }, trip)?.intent.need, 'water')
  // Removal of the observed resource cancels any benefit from sticking to it.
  world.resources = []
  const changed = chooseSurvival({ ...perceive(world, human), travelSpeed: 0.2, thirst: 92 }, trip)
  assert.equal(changed?.intent.need, 'water')
  assert.notEqual(changed?.intent.destination?.id, fruit.id)
})

test('un souvenir trop loin même avec une réserve pleine reste en mémoire pendant la recherche à proximité', () => {
  const { world, human } = viewpoint({ x: 2, freshwater: 'spring' })
  Object.assign(human, { x: 2.5, energy: 0, hunger: 100, thirst: 0 })
  const lead = { kind: 'food' as const, x: 16.5, y: 6.5, timestamp: world.elapsedSeconds, strength: 1 }
  human.spatialMemory.push(lead)
  const here = perceive(world, human)
  // At this pace even a full water reserve runs out well before a single
  // outbound leg. Taking another sip at the same bank cannot improve that.
  const slow = { ...here, travelSpeed: 0.1 }
  const attempt = chooseSurvival(slow)
  assert.ok(attempt?.intent.searching)
  assert.notEqual(attempt.decision.type === 'move' && attempt.decision.reason, 'recall')
  assert.deepEqual(human.spatialMemory, [lead])
  assert.ok(!attempt.intent.rejected?.some(r => r.need === lead.kind))
  // With the same lead and adequate mobility a visit becomes feasible.
  const restored = chooseSurvival({ ...here, energy: 100, travelSpeed: 1.5 }, attempt.intent)
  assert.equal(restored?.intent.evidence, 'remembered')
  assert.equal(restored?.intent.destination?.x, lead.x)
  assert.equal(restored?.decision.type, 'move')
})
