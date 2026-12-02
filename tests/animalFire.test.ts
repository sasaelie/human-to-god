import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { indexFlames, remainingBurnMemory, responseToFlames } from '../src/engine/animalFire'
import { updateFire } from '../src/engine/fireSystem'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SeededRandom } from '../src/engine/random'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import type { Animal, World } from '../src/types/simulation'

const target = { x: 9.5, y: 6.5 }
const summer = { weather: 'clear', season: 'summer', temperature: 22 } as const
function scene(): World {
  const width = 17, height = 13
  const wolf: Animal = { kind: 'predator', species: 'wolf', id: 'animal-1', age: 3, x: target.x - 6, y: target.y,
    hunger: 70, motion: { heading: 0, wanderRemaining: 3, biteCooldown: 0 } }
  return { width, height, elapsedSeconds: 0, seed: 33, randomState: 33, nextHumanId: 2, maxGeneration: 1,
    islands: [{ id: 'main', name: 'Prairie', ...target }], objects: [], fireStonesSeeded: true,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.25 })),
    humans: [createFounder('human-1', 'Ayla', target, () => 0.5)], animals: [wolf], resources: [] }
}

function ignite(world: World) {
  world.fires = [{ cell: Math.floor(target.y) * world.width + Math.floor(target.x), intensity: 1, fuel: 1, hearth: true }]
}

function chase(world: World, seconds = 3) {
  const random = new SeededRandom(33).next, wolf = world.animals[0]
  let closest = Infinity, firstHesitation: number | undefined, reached = false
  let lateral = 0
  for (let tick = 0; tick < Math.round(seconds / 0.05); tick++) {
    updateWildlife(world, 0.05, random, undefined, summer)
    const distance = Math.hypot(wolf.x - target.x, wolf.y - target.y)
    closest = Math.min(closest, distance)
    reached ||= distance <= 1.15
    if (wolf.fireEncounter?.reaction === 'hesitate') firstHesitation ??= distance
    lateral = Math.max(lateral, Math.abs(wolf.y - target.y))
    world.elapsedSeconds += 0.05
  }
  return { closest, reached, firstHesitation, lateral }
}

test('même loup et même poursuite : il hésite devant le feu allumé, le contourne et rejoint la cible après extinction', t => {
  const lit = scene(), out = structuredClone(lit)
  ignite(lit)
  const withLight = chase(lit), withoutLight = chase(out)
  assert.ok(withLight.firstHesitation)
  assert.ok(withLight.lateral > 0.15)
  assert.ok(withLight.closest > withoutLight.closest)
  assert.equal(withoutLight.reached, true)
  assert.equal(out.animals[0].fireEncounter, undefined)
  assert.ok(lit.animals[0].logs?.some(line => line.includes('un arrêt')))
  assert.ok(lit.animals[0].logs?.some(line => line.includes('un détour')))
  assert.equal(lit.animals[0].fireInjury, undefined)
  lit.fires = []
  assert.equal(chase(lit).reached, true)
  t.diagnostic(`Distance minimale au même feu en trois secondes : allumé ${withLight.closest.toFixed(2)} cases, éteint ${withoutLight.closest.toFixed(2)}.`)
})

test('après un contact douloureux, le même loup reprend ses distances plus tôt même après sauvegarde', t => {
  const experienced = scene(), wolf = experienced.animals[0]
  ignite(experienced)
  Object.assign(wolf, target)
  // Heat resolves the actual loss of life; no memory flag is injected by the test.
  updateFire(experienced, 0.5, () => 0.5)
  assert.ok(wolf.fireInjury && (wolf.health ?? 100) < 100)
  assert.ok(wolf.logs?.some(line => line.includes('brûlé')))
  wolf.x -= 6
  const restored = structuredClone(experienced), naive = structuredClone(experienced)
  delete naive.animals[0].fireInjury
  const learned = chase(experienced), first = chase(naive)
  assert.deepEqual(chase(restored), learned)
  assert.ok(learned.firstHesitation && first.firstHesitation && learned.firstHesitation > first.firstHesitation + 0.6)
  assert.ok(remainingBurnMemory(restored, restored.animals[0]) > 0)
  t.diagnostic(`Premier arrêt du même loup : ${learned.firstHesitation.toFixed(2)} cases après brûlure, ${first.firstHesitation.toFixed(2)} sans ce souvenir.`)
})

test('une flamme doit rester visible : la torche suit son porteur, une crête masque le signal et le bois éteint cesse d’agir', () => {
  const world = scene(), wolf = world.animals[0], owner = world.humans[0]
  wolf.x = target.x - 1.6
  const torch = depositMaterial(world, 'branch', target, 0.45)
  assert.ok(torch)
  torch.parts[0].lit = true
  torch.location = { kind: 'carried', humanId: owner.id }
  const cue = () => responseToFlames(world, wolf, indexFlames(world), 0, false)?.cue
  assert.equal(cue()?.source, 'torch')
  owner.x = 15.5
  assert.equal(cue(), undefined)
  torch.location = { kind: 'ground', ...target }
  assert.equal(cue()?.cueId, torch.id)
  const ridge = world.tiles[Math.floor(target.y) * world.width + Math.floor(target.x) - 1]
  ridge.elevation = 0.9
  assert.equal(cue(), undefined)
  ridge.elevation = 0.25
  delete torch.parts[0].lit
  assert.equal(cue(), undefined)
  world.fires = [{ cell: Math.floor(target.y) * world.width + Math.floor(target.x), intensity: 1, fuel: 1 }]
  assert.equal(cue()?.source, 'wildfire')
})

test('à portée de morsure un loup affamé et inexpérimenté peut encore attaquer à côté d’une petite flamme', () => {
  const world = scene(), wolf = world.animals[0]
  if (wolf.kind !== 'predator') throw new Error('Loup attendu')
  wolf.hunger = 99
  wolf.x = target.x - 0.95
  ignite(world)
  const result = updateWildlife(world, 0.05, () => 0, undefined, summer)
  assert.equal(result.length, 1)
  assert.ok(result[0].damage > 0)
})

test('à brûlure identique, reconnaître le lieu rend le loup plus prudent que devant un foyer inconnu', () => {
  function injuredAt(point: { x: number; y: number }) {
    const world = scene(), wolf = world.animals[0]
    Object.assign(wolf, point)
    world.fires = [{ cell: Math.floor(point.y) * world.width + Math.floor(point.x), intensity: 1, fuel: 1, hearth: true }]
    updateFire(world, 0.5, () => 0.5)
    assert.deepEqual(wolf.fireInjury?.spot, point)
    Object.assign(wolf, { x: target.x - 6, y: target.y })
    ignite(world)
    return world
  }
  const familiar = injuredAt(target), novel = injuredAt({ x: target.x, y: target.y + 3 })
  assert.equal(familiar.animals[0].fireInjury?.strength, novel.animals[0].fireInjury?.strength)
  const here = chase(familiar), elsewhere = chase(novel)
  assert.ok(here.firstHesitation && elsewhere.firstHesitation && here.firstHesitation > elsewhere.firstHesitation + 0.1)
  assert.ok(familiar.animals[0].logs?.some(line => line.includes('où les flammes l’avaient brûlé')))
  assert.ok(novel.animals[0].logs?.some(line => line.includes('une brûlure passée')))
  assert.ok(!novel.animals[0].logs?.some(line => line.includes('où les flammes l’avaient brûlé')))
})
