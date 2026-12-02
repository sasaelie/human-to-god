import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { courtshipHeading, inspectAnimalBreeding, maturityAge, wolfHunger, wolfSeeksFood } from '../src/engine/animalSociety'
import { TICK_SECONDS } from '../src/engine/constants'
import { availableForage } from '../src/engine/forage'
import { depositMaterial } from '../src/engine/materials'
import { SIMULATED_SECONDS_PER_YEAR } from '../src/engine/time'
import { SECONDS_PER_DAY } from '../src/engine/worldUnits'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { individualLabel } from '../src/engine/family'
import { createFounder, generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import { updatePhysiology } from '../src/engine/systems/physiologySystem'
import { isValidWorld } from '../src/storage/validateWorld'
import { isPredatorSpecies } from '../src/types/simulation'
import type { Animal, World, WorldEvent } from '../src/types/simulation'

const speciesNames = { rabbit: 'lapin', deer: 'cerf', wolf: 'loup' } as const

function grassland(): World {
  const width = 50, height = 11
  return {
    width, height, elapsedSeconds: 0, seed: 1, randomState: 1, nextHumanId: 1, maxGeneration: 1,
    tiles: Array.from({ length: width * height }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    humans: [], animals: [], resources: [], islands: [{ id: 'main', name: 'Prairie', x: 25.5, y: 5.5 }],
  }
}

function animal(species: Animal['species'], serial: number, x: number): Animal {
  const base = { id: `animal-${serial}`, x, y: 5.5, motion: { heading: 0, biteCooldown: 0, wanderRemaining: 3 } }
  return isPredatorSpecies(species) ? { ...base, kind: 'predator', species } : { ...base, kind: 'prey', species }
}

test('un animal adulte au calme peut se rapprocher d’un partenaire local, sans percevoir au-delà d’un chenal', () => {
  const world = grassland()
  const observer = animal('deer', 1, 10.5), partner = animal('deer', 2, 5.5)
  const strangers = [animal('wolf', 3, 11.5), animal('deer', 4, 25.5)]
  assert.equal(courtshipHeading(world, observer, 'main', strangers), undefined)
  assert.equal(courtshipHeading(world, observer, 'main', [partner]), Math.PI)
  for (const constraint of [{ age: 0.1 }, { breedingReserve: 0.4 }, { reproductionCooldown: 2 },
    { parentIds: [observer.id, 'animal-7'] as [string, string] }]) {
    assert.equal(courtshipHeading(world, observer, 'main', [{ ...partner, ...constraint }]), undefined)
  }
  world.tiles[5 * world.width + 8] = { island: null, biome: 'deep_water', elevation: -1 }
  assert.equal(courtshipHeading(world, observer, 'main', [partner]), undefined)
})

test('face à 92 humains, deux loups cessent de mordre après leur repas puis rechassent quand la faim revient', () => {
  const world = grassland()
  world.width = world.height = 9
  world.tiles.length = 81
  const centre = { x: 4.5, y: 4.5 }
  world.islands = [{ id: 'main', name: 'Prairie', ...centre }]
  world.nextHumanId = 93
  world.animals = [0, 1].map(i => ({ kind: 'predator', species: 'wolf', id: `animal-${i + 1}`, ...centre, x: centre.x + i * 0.1 }))
  world.humans = Array.from({ length: 92 }, (_, i) => createFounder(`human-${i + 1}`, `Humain ${i + 1}`, centre, () => 0.5))
  let bites = 0, deaths = 0
  function advance(ticks: number) {
    for (let tick = 0; tick < ticks; tick++) {
      for (const bite of updateWildlife(world, 0.05, () => 0.5)) {
        bites++
        if (bite.fatal) deaths++
      }
      world.elapsedSeconds += 0.05
    }
  }
  advance(1200)
  assert.deepEqual([bites, deaths], [8, 2])
  advance(1200)
  assert.deepEqual([bites, deaths], [8, 2], 'personne ne fuit et les deux loups rassasiés laissent le groupe en paix')
  advance(3600)
  assert.ok(deaths > 2, 'le groupe reste vulnérable quand la faim revient')
  assert.equal(world.humans.filter(human => human.health === 0).length, deaths)
})

test('seule une capture nourrit le loup, et le gibier plus volumineux le rassasie davantage', () => {
  function afterCatch(species: 'rabbit' | 'deer'): number {
    const world = grassland()
    const wolf = { kind: 'predator', species: 'wolf', id: 'animal-1', x: 5, y: 5.5, hunger: 80 } satisfies Animal
    const prey = animal(species, 2, 5)
    world.animals = [wolf, prey]
    updateWildlife(world, 0.05, () => 0.5)
    assert.ok(!world.animals.includes(prey))
    assert.ok(world.remains?.some(body => body.sourceId === prey.id))
    assert.ok(!wolfSeeksFood(wolf))
    return wolfHunger(wolf)
  }
  assert.ok(afterCatch('rabbit') > afterCatch('deer'))
  const world = grassland()
  const wolf = { kind: 'predator', species: 'wolf', id: 'animal-1', x: 5, y: 5.5, hunger: 80 } satisfies Animal
  world.animals = [wolf]
  world.humans = [createFounder('human-1', 'Ayo', { x: wolf.x, y: wolf.y }, () => 0.5)]
  const [wound] = updateWildlife(world, 0.05, () => 0.5)
  assert.equal(wound.damage, 25)
  assert.equal(wound.fatal, undefined)
  assert.ok(wolfHunger(wolf) >= 80)
  world.humans[0].health = 15
  const [fatal] = updateWildlife(world, 3, () => 0.5)
  assert.equal(fatal.damage, 15)
  assert.equal(fatal.fatal, true)
  assert.ok(!wolfSeeksFood(wolf))
  updatePhysiology(world, 0.05, () => 0.5, undefined, [fatal])
  assert.ok(world.journal?.some(entry => entry.humanId === 'human-1' && entry.message.includes('morsure du loup n°1')))
  assert.equal(world.remains?.filter(body => body.sourceId === 'human-1').length, 1)
})

test('une morsure non mortelle suivie d’une déshydratation fatale reste une mort de soif', () => {
  const world = grassland()
  world.animals = [animal('wolf', 1, 5)]
  const human = createFounder('human-1', 'Ayo', { x: 5, y: 5.5 }, () => 0.5)
  world.humans = [human]
  human.health = 25.01
  human.thirst = 100
  const bites = updateWildlife(world, 0.05, () => 0.5)
  assert.equal(bites.length, 1)
  assert.ok(!bites[0].fatal && human.health > 0)
  updatePhysiology(world, 0.05, () => 0.5, undefined, bites)
  assert.ok(world.journal?.some(entry => entry.humanId === human.id && entry.message.includes('a succombé de soif')))
})

test('la faim du loup reste compatible avec les anciennes parties et ne dépasse pas les bornes à la sauvegarde', () => {
  const world = generateWorld(42)
  const wolf = world.animals.find(a => a.kind === 'predator')
  assert.ok(wolf && isValidWorld(world))
  assert.ok(wolfSeeksFood(wolf))
  wolf.hunger = 20
  const saved = structuredClone(world)
  assert.ok(isValidWorld(saved))
  const loaded = saved.animals.find(a => a.kind === 'predator')
  assert.ok(loaded && !wolfSeeksFood(loaded))
  wolf.hunger = 101
  assert.ok(!isValidWorld(world))
})

test('les groupes fondateurs restent sur leur île dans les deux orientations et peuvent donner une descendance', () => {
  const world = generateWorld(42), portrait = generateWorld(42, 'portrait')
  assert.deepEqual(world.animals.slice(0, 5).map(a => [a.x, a.y]),
    [[86.5, 68.5], [146.5, 83.5], [108.5, 103.5], [138.5, 52.5], [162.5, 63.5]])
  assert.deepEqual(portrait.animals.map(a => [a.id, a.x, a.y]), world.animals.map(a => [a.id, a.y, a.x]))
  assert.deepEqual(['rabbit', 'deer', 'wolf'].map(species => world.animals.filter(a => a.species === species).length), [8, 8, 4])
  for (const a of world.animals) {
    const tile = world.tiles[Math.floor(a.y) * world.width + Math.floor(a.x)]
    assert.equal(tile.island, 'main')
    assert.notEqual(tile.freshwater, 'lake')
    assert.ok(!a.parentIds && (a.reproductionCooldown ?? 0) > 0)
  }
  for (const seed of [38, 46, 54, 62]) {
    const island = generateWorld(seed)
    const engine = new SimulationEngine(island, new LocalLearningBrain())
    const births = new Set<Animal['species']>()
    const species = ['rabbit', 'deer', 'wolf'] as const
    for (let second = 0; second < SECONDS_PER_DAY && !species.every(kind => births.has(kind)); second++) {
      engine.advance(1)
      for (const a of island.animals) if (a.generation === 2) births.add(a.species)
    }
    for (const kind of species) assert.ok(births.has(kind), `${kind}, île ${seed}`)
  }
})

for (const brain of ['local', 'neuronal'] as const) {
  test(`deux lignées de lapins, cerfs et loups donnent des petits-enfants dans le même monde (cerveau humain ${brain})`, () => {
    const world = grassland()
    world.humans = [createFounder('human-1', 'Ayo', { x: 49, y: 10 }, () => 0.5)]
    world.nextHumanId = 2
    const species = ['wolf', 'rabbit', 'deer'] as const
    for (const [group, kind] of species.entries()) {
      for (let i = 0; i < 4; i++) {
        const adult = animal(kind, group * 4 + i + 1, 5 + group * 17 + 0.25 * i)
        adult.age = maturityAge(kind) + 1
        adult.hunger = 0
        world.animals.push(adult)
      }
    }
    const first = new SimulationEngine(world, brain === 'local' ? new LocalLearningBrain() : undefined)
    first.advance(TICK_SECONDS)
    const descendants = world.animals.filter(a => a.generation === 2)
    for (const kind of species) {
      const pairs = descendants.filter(a => a.species === kind).map(a => a.parentIds!)
      assert.equal(pairs.length, 2)
      assert.equal(new Set(pairs.flat()).size, 4)
    }

    // Reprise d’une cohorte identifiée juste avant son deuxième anniversaire.
    // Les deux années intermédiaires ne sont pas simulées. Les animaux de la cohorte
    // doivent encore se nourrir, franchir le seuil d’âge puis trouver leur partenaire.
    const checkpoint = structuredClone(world)
    const elapsed = maturityAge('wolf') * SIMULATED_SECONDS_PER_YEAR - TICK_SECONDS
    checkpoint.elapsedSeconds += elapsed
    for (const a of checkpoint.animals) {
      a.age = (a.age ?? 0) + elapsed / SIMULATED_SECONDS_PER_YEAR
      if (a.generation !== 2) {
        a.y = 1.5
        a.reproductionCooldown = 0
        continue
      }
      a.y = 8.5
      a.breedingReserve = a.kind === 'predator' ? .55 : .749
      a.hunger = a.kind === 'predator' ? 18 : 0
    }
    const cohort = checkpoint.animals.filter(a => a.generation === 2)
    const grazers = cohort.filter(a => a.kind === 'prey')
    const wolves = cohort.filter(a => a.kind === 'predator')
    const portions = wolves.map(a => depositMaterial(checkpoint, 'meat', a)!)
    const pasture = grazers.map(a => availableForage(checkpoint, a))
    const later = new SimulationEngine(checkpoint, brain === 'local' ? new LocalLearningBrain() : undefined)
    later.advance(2)
    assert.ok(portions.every(portion => !checkpoint.objects?.some(object => object.id === portion.id)))
    assert.ok(grazers.every((a, i) => availableForage(checkpoint, a) < pasture[i]))
    for (const kind of species) {
      const grandchild = checkpoint.animals.find(a => a.species === kind && a.generation === 3)
      assert.ok(grandchild, kind)
      assert.deepEqual(grandchild.parentIds?.slice().sort(), cohort.filter(a => a.species === kind).map(a => a.id).sort())
      assert.ok(checkpoint.journal?.some(entry => entry.newbornId === grandchild.id))
    }
  })
}

for (const species of ['rabbit', 'deer'] as const) {
  test(`un ${speciesNames[species]} averti fuit une menace hors de sa vue sans alerter une autre espèce`, () => {
    const world = grassland()
    const caller = animal(species, 1, 13.5), listener = animal(species, 2, 19.5)
    const other = animal(species === 'rabbit' ? 'deer' : 'rabbit', 3, 19.5)
    world.animals = [caller, listener, other]
    world.humans = [createFounder('human-1', 'Ayo', { x: 9.5, y: 5.5 }, () => 0.5)]
    const events: WorldEvent[] = []
    updateWildlife(world, 0.05, () => 0.5, event => events.push(event))
    assert.ok(listener.x > 19.5)
    assert.equal(listener.signal?.kind, 'alarm')
    assert.equal(listener.signal?.fromId, caller.id)
    assert.deepEqual([other.signal, other.x], [undefined, 19.5])
    assert.equal(events.filter(event => event.kind === 'transmission').length, 1)
    assert.ok(listener.logs?.some(line => line.includes(individualLabel(caller))))
    assert.ok(world.journal?.some(line => line.message.includes(individualLabel(listener))))
    // Repeated sightings do not repeat the journal or extend the signal indefinitely.
    world.elapsedSeconds += 0.05
    updateWildlife(world, 0.05, () => 0.5, event => events.push(event))
    assert.equal(events.length, 1)
    world.humans = []
    world.elapsedSeconds = 5
    updateWildlife(world, 0.05, () => 0.5)
    assert.equal(listener.signal, undefined)
  })
}

test('ni un bras de mer ni une trop grande distance ne laissent passer l’alarme', () => {
  const world = grassland()
  world.animals = [animal('deer', 1, 13.5), animal('deer', 2, 18.5), animal('deer', 3, 25.5)]
  world.humans = [createFounder('human-1', 'Ayo', { x: 8.5, y: 5.5 }, () => 0.5)]
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 16] = { biome: 'deep_water', island: null, elevation: -1 }
  updateWildlife(world, 0.05, () => 0.5)
  assert.ok(world.animals.every(a => !a.signal))
  assert.equal(world.journal, undefined)
})

test('un loup suit le point de chasse entendu sans voir lui-même la proie', () => {
  const world = grassland()
  const caller = animal('wolf', 1, 14.5), listener = animal('wolf', 2, 22.5)
  world.animals = [caller, listener, animal('deer', 3, 5.5)]
  updateWildlife(world, 0.05, () => 0.5)
  assert.equal(listener.signal?.kind, 'hunt')
  assert.equal(listener.signal?.x, 5.5)
  assert.ok(listener.x < 22.5)
  assert.ok(caller.logs?.some(line => line.includes('chasse')))
})

for (const species of ['rabbit', 'deer', 'wolf'] as const) {
  test(`reproduction du ${speciesNames[species]} avec filiation, dépense des réserves et repos reproductif`, () => {
    const world = grassland()
    const first = animal(species, 1, 8.5), second = animal(species, 8, 8.8)
    world.animals = [first, second]
    if (species === 'wolf') world.animals.push(animal('deer', 3, 40.5), animal('rabbit', 4, 45.5))
    const before = structuredClone(world)
    const ready = inspectAnimalBreeding(world, first)
    assert.deepEqual(ready.reasons, [])
    assert.equal(ready.population, 2)
    assert.ok(ready.capacity > ready.population)
    assert.equal(ready.partner, individualLabel(second))
    assert.deepEqual(world, before, 'consulter la fiche ne modifie pas l’écosystème')
    const engine = new SimulationEngine(world)
    engine.advance(0.05)
    const child = world.animals.find(a => a.parentIds)
    assert.ok(child)
    assert.equal(child.id, 'animal-9')
    assert.deepEqual(child.parentIds, [first.id, second.id])
    assert.deepEqual([child.species, child.generation, child.age, child.breedingReserve], [species, 2, 0, 0])
    assert.ok((first.age ?? 0) >= maturityAge(species))
    assert.equal(first.breedingReserve, 0.25)
    assert.ok((second.reproductionCooldown ?? 0) > 2 * SECONDS_PER_DAY, 'deux journées ne suffisent pas entre deux portées')
    assert.ok(inspectAnimalBreeding(world, first).reasons.some(reason => reason.includes('délai de reproduction')))
    assert.ok(inspectAnimalBreeding(world, child).reasons.some(reason => reason.includes('trop jeune')))
    assert.ok(world.journal?.some(entry => entry.message.includes(individualLabel(child))))
    const checkpoint = structuredClone(world)
    engine.setSpeed(0)
    engine.advance(60)
    assert.deepEqual(world, checkpoint)
    const restored = new SimulationEngine(structuredClone(world))
    restored.setSpeed(10)
    restored.advance(0.2)
    engine.setSpeed(1)
    engine.advance(2)
    assert.deepEqual(restored.world, world)
    assert.equal(world.animals.filter(a => a.parentIds).length, 1)
    assert.ok((child.age ?? 0) > 0)
    assert.equal(species === 'wolf' ? first.breedingReserve === 0.25 : (first.breedingReserve ?? 0) > 0.25, true)
  })
}

test('les jeunes, parents, frères et demi-frères ne se reproduisent pas ensemble', () => {
  for (const reason of ['young', 'parent', 'halfSibling', 'hungry'] as const) {
    const world = grassland(), first = animal('deer', 1, 4), second = animal('deer', 2, 5)
    if (reason === 'young') first.age = 0
    if (reason === 'hungry') second.breedingReserve = 0.25
    if (reason === 'parent') second.parentIds = [first.id, 'animal-3']
    if (reason === 'halfSibling') { first.parentIds = ['animal-3', 'animal-4']; second.parentIds = ['animal-3', 'animal-5'] }
    world.animals = [first, second]
    updateWildlife(world, 0.05, () => 0.5)
    assert.equal(world.animals.length, 2, reason)
  }
})

test('la capacité d’habitat et les proies disponibles limitent les naissances', () => {
  for (const species of ['rabbit', 'wolf'] as const) {
    const world = grassland()
    world.animals = [animal(species, 1, 5), animal(species, 2, 6)]
    if (species === 'rabbit') for (const tile of world.tiles) tile.biome = 'rock'
    const status = inspectAnimalBreeding(world, world.animals[0])
    assert.equal(status.capacity, 2)
    assert.match(status.reasons.join(' '), species === 'rabbit' ? /surface de prairie/ : /proies de cette île/)
    updateWildlife(world, 0.05, () => 0.5)
    assert.equal(world.animals.length, 2)
  }
})

test('la fiche identifie la difficulté réelle du couple sur sa propre île', () => {
  const world = grassland()
  const first = animal('rabbit', 1, 9.5), peer = animal('rabbit', 2, 12.5)
  world.animals = [first, peer]
  const status = () => inspectAnimalBreeding(world, first)
  const explanation = () => status().reasons.join(' ')
  assert.match(explanation(), /à portée par la terre ferme/)
  peer.x = 11.5
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 10].freshwater = 'lake'
  assert.match(explanation(), /à portée par la terre ferme/)
  for (let y = 0; y < world.height; y++) delete world.tiles[y * world.width + 10].freshwater
  peer.parentIds = [first.id, 'animal-4']
  assert.match(explanation(), /parents, ses petits ou sa fratrie/)
  delete peer.parentIds
  peer.breedingReserve = 0.6
  assert.match(explanation(), new RegExp(`${individualLabel(peer)} doit reconstituer ses réserves`))
  peer.breedingReserve = 1
  const wolf = animal('wolf', 3, 4)
  world.animals.push(wolf)
  assert.match(explanation(), /menace en vue/)
  assert.match(inspectAnimalBreeding(world, wolf).reasons.join(' '), /cible de chasse en vue/)
  const cell = Math.floor(first.y) * world.width + Math.floor(first.x)
  world.tiles[cell] = { ...world.tiles[cell], island: 'northwest' }
  assert.match(explanation(), /Aucun congénère/)
  assert.equal(status().population, 1)
  world.tiles[cell] = { elevation: -1, biome: 'deep_water', island: null }
  assert.match(explanation(), /terre ferme/)
})

test('un groupe dense au plafond démographique produit une seule alerte collective', () => {
  const world = grassland()
  world.animals = Array.from({ length: 350 }, (_, i) => animal('rabbit', i + 1, 15.5))
  const founder = createFounder('human-1', 'Ayo', { x: 10.5, y: 5.5 }, () => 0.5)
  world.humans = [founder]
  const events: WorldEvent[] = []
  for (let tick = 0; tick < 40; tick++) {
    updateWildlife(world, 0.05, () => 0.5, event => events.push(event))
    world.elapsedSeconds += 0.05
  }
  assert.equal(world.animals.length, 350)
  assert.equal(events.length, 1)
  assert.equal(world.journal?.filter(entry => entry.message.includes('alarme')).length, 1)
  assert.ok(world.animals.every(a => a.logs?.length === 1))
})

test('un louveteau près de sa proie rejoint son parent puis chasse dès sa maturité', () => {
  const world = grassland(), pup = animal('wolf', 1, 15.5), parent = animal('wolf', 2, 19)
  parent.motion = { heading: 0, biteCooldown: 5, wanderRemaining: 3 }
  pup.age = 0
  pup.parentIds = [parent.id, 'animal-3']
  const prey = animal('rabbit', 4, 15.3)
  world.animals = [pup, parent, prey]
  updateWildlife(world, 0.05, () => 0.5)
  assert.ok(world.animals.includes(prey))
  assert.ok(pup.x > 15.5)
  pup.age = maturityAge('wolf') - 0.1 * TICK_SECONDS / SIMULATED_SECONDS_PER_YEAR
  pup.breedingReserve = 0.1
  updateWildlife(world, 0.05, () => 0.5)
  assert.ok(!world.animals.includes(prey))
  assert.ok(pup.hunger !== undefined && pup.hunger < 55, 'sa capture l’a nourri')
  assert.equal(pup.breedingReserve, 0.1, 'l’énergie du lapin a été entièrement absorbée par sa faim')
})

for (const [species, years] of [['rabbit', 6], ['deer', 16], ['wolf', 12]] as const) {
  test(`un ${speciesNames[species]} arrivé à son âge limite laisse sa dépouille avant toute reproduction`, () => {
    const world = grassland(), elder = animal(species, 7, 5), mate = animal(species, 8, 5)
    elder.age = years - 0.5 * TICK_SECONDS / SIMULATED_SECONDS_PER_YEAR
    elder.parentIds = ['animal-1', 'animal-2']
    elder.generation = 2
    world.animals = [elder, mate]
    if (species === 'wolf') world.animals.push(animal('deer', 9, 40), animal('rabbit', 10, 35))
    updateWildlife(world, 0.05, () => 0.5)
    assert.ok(!world.animals.includes(elder))
    assert.ok(!world.animals.some(a => a.parentIds?.includes(elder.id)))
    assert.deepEqual(world.remains?.map(body => [body.sourceId, body.species, body.x, body.y, body.decay]),
      [[elder.id, species, 5, 5.5, 0]])
    assert.deepEqual(world.familyArchive?.find(record => record.id === elder.id)?.parentIds, elder.parentIds)
    assert.ok(world.journal?.some(entry => entry.message.includes(individualLabel(elder)) && entry.message.includes('vieillesse')))
    updateWildlife(world, 0.05, () => 0.5)
    assert.equal(world.remains?.length, 1)
  })
}
