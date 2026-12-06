import { isExposedGround } from '../src/engine/groundSurface'
import { requestMeeting } from './courtshipFixture'
import { depositMaterial } from '../src/engine/materials'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { TICK_SECONDS } from '../src/engine/constants'
import { frenchWords, wordbookLimit } from '../src/engine/language'
import { decayMemories } from '../src/engine/brain/cognitiveMemory'
import type { MapPower } from '../src/engine/godPowers'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { tryHuntPrey } from '../src/engine/systems/wildlifeSystem'
import { readTeachingKnowledge, teachingCatalog, teachingKinds, type TeachingKind } from '../src/engine/teaching'
import type { Position, World, WorldEvent } from '../src/types/simulation'

const seed = 42091
const still: AgentBrain = { decide: () => ({ type: 'idle' }), learn: previous => ({ ...previous }) }

function clearing(): World {
  const world = generateWorld(seed)
  world.width = world.height = 16
  world.tiles = Array.from({ length: 256 }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 }))
  world.humans.length = 1
  world.humans[0].x = 4.5
  world.humans[0].y = 4.5
  world.animals.length = 0
  world.resources.length = 0
  return world
}

function at(engine: SimulationEngine, power: Exclude<MapPower, 'illuminate'>, point: Position) {
  return engine.usePower({ power, point: { x: point.x, y: point.y }, radius: 0.25 })
}

test('l’Illumination transmet en un geste les savoirs et les cinq mots sans inventer des essais ni toucher les voisins', () => {
  const world = generateWorld(seed), [human, peer] = world.humans
  const engine = new SimulationEngine(world, still)
  engine.setSpeed(0)
  const events: WorldEvent[] = []
  engine.subscribeEvents(event => events.push(event))
  const otherBefore = structuredClone(peer)
  human.spatialMemory.push({ kind: 'water', x: human.x, y: human.y, strength: 0.8, timestamp: world.elapsedSeconds })
  const personalPlaces = structuredClone(human.spatialMemory)
  human.knowledge.prey.hungerRelief = 0.7
  human.age = 0
  const command = { power: 'illuminate', humanId: human.id } as const
  assert.ok(engine.usePower(command).ok)
  assert.equal(human.illuminatedAtAge, 0)
  assert.equal(human.belief?.source, 'revelation')
  assert.equal(human.knowledge.prey.hungerRelief, 0.7)
  for (const kind of teachingKinds) {
    assert.equal(readTeachingKnowledge(human, kind).value, teachingCatalog[kind].value)
    assert.equal(readTeachingKnowledge(human, kind).confidence, 1)
  }
  assert.ok(Object.values(frenchWords).every(word => human.language?.words.some(known => known.word === word && known.playerWord)))
  assert.deepEqual(human.spatialMemory, personalPlaces)
  assert.equal(human.neuralMemory, undefined)
  assert.equal(human.materialKnowledge, undefined)
  assert.equal(world.journal?.filter(entry => entry.humanId === human.id && entry.category === 'divine').length, 1)
  assert.deepEqual(events, [{ kind: 'teaching', humanId: human.id, from: { x: human.x, y: human.y } }])
  assert.deepEqual(otherBefore, peer)
  const after = structuredClone(world)
  assert.equal(engine.usePower(command).ok, false)
  assert.deepEqual(world, after)
  assert.equal(engine.usePower({ ...command, humanId: 'absent' }).ok, false)
  assert.equal(events.length, 1)
})

test('l’Illumination fonctionne dans un archipel ancien au lexique plein et garde sa mémoire spatiale plus longtemps', () => {
  const world = generateWorld(seed), [human, peer] = world.humans
  world.wordbook = Array.from({ length: wordbookLimit }, (_, i) => ({
    word: 'ka' + String.fromCharCode(97 + Math.floor(i / 26), 97 + i % 26), concept: 'water',
  }))
  human.language = { words: [{ concept: 'pain', word: 'eau', source: 'taught', confidence: 1, playerWord: true }] }
  const memory = { kind: 'food' as const, x: human.x, y: human.y, timestamp: 0, strength: 1 }
  human.spatialMemory = [{ ...memory }]
  peer.spatialMemory = [{ ...memory }]
  assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
  assert.equal(world.wordbook.length, wordbookLimit)
  assert.equal(human.language.words.find(entry => entry.word === 'eau')?.concept, 'water')
  decayMemories(human, 120)
  decayMemories(peer, 120)
  assert.ok(human.spatialMemory[0].strength > peer.spatialMemory[0].strength)
})

test('rassasié au premier repas, un illuminé reconnaît ensuite ce que la baie apportera à son corps', () => {
  for (const stored of [false, true]) {
    const world = clearing(), human = world.humans[0], brain = new NeuralLearningBrain()
    world.objects = []
    world.remains = []
    Object.assign(human, { hunger: 0, thirst: 0, energy: 35 })
    world.resources.push({ id: 'resource-1', kind: 'berry_safe', x: human.x, y: human.y, regrowthRemaining: 0 })
    applyDecision(world, human, { type: 'interact', targetId: 'resource-1' }, brain, () => 0.99)
    const personal = structuredClone(human.neuralMemory)
    assert.ok(personal)
    assert.equal(human.knowledge.berry_safe.hungerRelief, undefined)
    assert.ok(human.knowledge.berry_safe.energyRelief)
    Object.assign(human, { hunger: 100, thirst: 0, energy: 100, health: 2 })
    assert.equal(perceive(world, human).knowledge.berry_safe.hungerRelief, undefined)
    assert.ok(new SimulationEngine(world).usePower({ power: 'illuminate', humanId: human.id }).ok)
    if (stored) human.basket = { berry: 'berry_safe' }
    else world.resources.push({ id: 'resource-2', kind: 'berry_safe', x: human.x, y: human.y, regrowthRemaining: 0 })

    // Resume exactly the state produced by the previous release, with no relief of hunger on record.
    const saved = structuredClone(world), recipient = saved.humans[0], engine = new SimulationEngine(saved)
    const view = perceive(saved, recipient)
    assert.ok(view.knowledge.berry_safe.hungerRelief)
    assert.equal(view.knowledge.berry_safe.energyRelief, 0)
    assert.equal(view.waterKnowledge?.fresh_water.thirstRelief, 0)
    assert.ok(view.knowledge.prey.hungerRelief)
    assert.equal(recipient.knowledge.berry_safe.hungerRelief, undefined)
    assert.deepEqual(recipient.neuralMemory, personal)
    engine.advance(0.25)
    assert.ok(recipient.health > 0 && recipient.hunger < 66)
    if (stored) assert.equal(recipient.basket?.berry, undefined)
    else assert.ok(saved.resources[1].regrowthRemaining > 0)
  }
})

test('la révélation anticipe des assemblages visibles et permet de quitter un foyer sans vécu inventé', () => {
  const world = clearing(), human = world.humans[0], engine = new SimulationEngine(world)
  world.objects = []
  const wood = depositMaterial(world, 'branch', human, 0.4), rock = depositMaterial(world, 'stone', human, 0.28)
  assert.ok(wood && rock)
  wood.location = { kind: 'carried', humanId: human.id }
  rock.location = { kind: 'carried', humanId: human.id }
  world.fires = [{ cell: Math.floor(human.y) * world.width + Math.floor(human.x), intensity: 1, fuel: 1 }]
  const before = perceive(world, human)
  assert.equal(before.anticipatedRelief, undefined)
  assert.equal(before.materialOptions?.find(option => option.gesture === 'join')?.revealedChange, undefined)
  assert.ok(engine.usePower({ power: 'illuminate', humanId: human.id }).ok)
  const seen = perceive(world, human)
  assert.equal(seen.materialOptions?.find(option => option.gesture === 'join')?.revealedChange, false)
  const choice = new LocalLearningBrain().decide(seen, () => 0.99)
  assert.ok(choice.type === 'move' && choice.reason === 'anticipateExposure')
  assert.equal(human.neuralMemory, undefined)
  assert.equal(human.materialKnowledge, undefined)
})

test('les pouvoirs créent leurs entités au point touché, y compris en pause', () => {
  const world = clearing()
  const engine = new SimulationEngine(world, still)
  engine.setSpeed(0)
  const points = [
    { x: 6.25, y: 6.125 }, { x: 8.25, y: 6.125 },
    { x: 10.25, y: 6.125 }, { x: 12.25, y: 6.125 },
  ]
  const powers = ['spawn_human', 'spawn_prey', 'spawn_predator', 'spawn_food'] as const
  for (const [index, power] of powers.entries()) assert.ok(at(engine, power, points[index]).ok)

  const human = world.humans[1]
  const prey = world.animals.find(animal => animal.kind === 'prey')
  const wolf = world.animals.find(animal => animal.kind === 'predator')
  assert.ok(prey && wolf)
  const plant = world.resources[0]
  assert.equal(plant.kind, 'berry_safe')
  assert.equal(plant.regrowthRemaining, 0)
  for (const [index, entity] of [human, prey, wolf, plant].entries()) {
    assert.deepEqual({ x: entity.x, y: entity.y }, points[index])
  }
  assert.ok(Object.values(human.dna).every(trait => trait >= 0.1 && trait <= 1))
  assert.ok(Object.values(human.knowledge).every(item => item.confidence === 0 && item.value === 0))
  assert.deepEqual(human.spatialMemory, [])
  assert.equal(at(engine, 'inspect', human).humanId, human.id)
  assert.equal(engine.advance(10), 0)
  assert.equal(world.elapsedSeconds, 0)
  const stats = engine.getStats()
  assert.deepEqual([stats.population, stats.prey, stats.predators, stats.ripePlants], [2, 1, 1, 1])
})

test('les deux îlots générés accueillent humains, faune, baies et sources', () => {
  const world = generateWorld(seed)
  const engine = new SimulationEngine(world, still)
  engine.setSpeed(0)
  for (const id of ['northwest', 'southeast'] as const) {
    const island = world.islands.find(candidate => candidate.id === id)
    assert.ok(island)
    // The islet may already have a stream through its centre. Choose two neighbouring dry cells.
    const index = world.tiles.findIndex((tile, cell) => {
      const east = world.tiles[cell + 1]
      return tile.island === id && isExposedGround(world, cell) && cell % world.width < world.width - 1 &&
        east?.island === id && isExposedGround(world, cell + 1) &&
        !world.resources.some(plant => Math.floor(plant.y) * world.width + Math.floor(plant.x) === cell)
    })
    assert.ok(index >= 0)
    const point = { x: index % world.width + 0.5, y: Math.floor(index / world.width) + 0.5 }
    const founder = at(engine, 'spawn_human', point)
    assert.ok(founder.ok && founder.humanId)
    assert.equal(at(engine, 'inspect', point).humanId, founder.humanId)
    for (const power of ['spawn_prey', 'spawn_predator', 'spawn_food'] as const) {
      assert.ok(at(engine, power, point).ok)
    }
    const entities = [...world.animals, ...world.resources].filter(entity => entity.x === point.x && entity.y === point.y)
    assert.deepEqual(entities.map(entity => entity.kind).sort(), ['berry_safe', 'predator', 'prey'])

    const spring = { x: point.x + 1, y: point.y }
    assert.ok(at(engine, 'spawn_spring', spring).ok)
    assert.equal(world.tiles[index + 1].freshwater, 'spring')
    assert.equal(at(engine, 'spawn_spring', spring).ok, false)
  }
})

test('eau salée, eau douce et points hors carte refusent les créations sans modifier le monde', () => {
  const world = clearing()
  world.tiles[0] = { biome: 'deep_water', island: null, elevation: -1 }
  world.tiles[1] = { biome: 'shallow_water', island: null, elevation: -0.1 }
  world.tiles[2] = { biome: 'grass', island: 'southeast', elevation: 0.4, freshwater: 'lake' }
  world.tiles[3] = { biome: 'grass', island: 'northwest', elevation: 0.4, freshwater: 'river' }
  const engine = new SimulationEngine(world, still)
  const before = structuredClone(world)
  for (const x of [0.5, 1.5, 2.5, 3.5, -1, world.width]) {
    for (const power of ['spawn_human', 'spawn_prey', 'spawn_predator', 'spawn_food', 'spawn_spring'] as const) {
      assert.equal(at(engine, power, { x, y: 0.5 }).ok, false)
    }
  }
  assert.equal(engine.usePower({ power: 'teach', humanId: 'absent', kind: 'predator' }).ok, false)
  assert.deepEqual(world, before)
})

test('une révélation modifie le seul humain ciblé et émet un événement à sa position', () => {
  const world = clearing()
  const engine = new SimulationEngine(world, still)
  at(engine, 'spawn_human', { x: 8.5, y: 4.5 })
  const [other, pupil] = world.humans
  const otherBefore = structuredClone(other)
  const events: WorldEvent[] = []
  const unsubscribe = engine.subscribeEvents(event => events.push(event))
  for (const [kind, value] of [['berry_safe', 1], ['berry_toxic', -1], ['prey', 1], ['predator', -1]] as const) {
    assert.ok(engine.usePower({ power: 'teach', humanId: pupil.id, kind }).ok)
    assert.deepEqual(pupil.knowledge[kind], { confidence: 1, value })
  }
  assert.ok(pupil.logs.length > 0 && pupil.logs.length <= 10)
  assert.deepEqual(pupil.knowledge.human, { confidence: 0, value: 0 })
  assert.deepEqual(other, otherBefore)
  assert.equal(events.length, 4)
  for (const event of events) {
    assert.equal(event.kind, 'teaching')
    assert.equal(event.humanId, pupil.id)
    assert.deepEqual(event.from, { x: pupil.x, y: pupil.y })
  }
  unsubscribe()
  at(engine, 'smite', pupil)
  assert.equal(events.length, 4)
  assert.equal(at(engine, 'inspect', pupil).humanId, undefined)
  assert.equal(engine.usePower({ power: 'teach', humanId: pupil.id, kind: 'prey' }).ok, false)
})

test('les six leçons sur l’eau, le repos et les techniques changent le savoir ciblé, même en pause', () => {
  const world = clearing(), pupil = world.humans[0]
  delete pupil.waterKnowledge // An older world may have no water table yet.
  const engine = new SimulationEngine(world, still)
  engine.setSpeed(0)
  const events: WorldEvent[] = []
  engine.subscribeEvents(event => events.push(event))
  const before = structuredClone(pupil)
  const newKinds = ['fresh_water', 'salt_water', 'rest', 'basket', 'barkGuard', 'hide'] as const
  for (const kind of newKinds) {
    assert.deepEqual(readTeachingKnowledge(pupil, kind), { value: 0, confidence: 0 })
    const result = engine.usePower({ power: 'teach', humanId: pupil.id, kind })
    assert.ok(result.ok)
    assert.equal(result.message, world.journal?.at(-1)?.message)
    assert.equal(world.journal?.at(-1)?.category, 'divine')
    assert.match(pupil.logs.at(-1) ?? '', /A appris par révélation/)
  }
  const view = perceive(world, pupil)
  const benefit = { value: 1, confidence: 1 }
  assert.deepEqual(view.waterKnowledge, { fresh_water: benefit, salt_water: { value: -1, confidence: 1 } })
  for (const entry of [view.restKnowledge, view.craftKnowledge, view.guardKnowledge, view.hideKnowledge]) {
    assert.deepEqual(entry, benefit)
  }
  assert.equal(teachingKinds.length, 10)
  assert.equal(events.length, newKinds.length)
  assert.ok(events.every(event => event.kind === 'teaching' && event.humanId === pupil.id))
  assert.deepEqual(pupil.knowledge, before.knowledge)
  assert.deepEqual([pupil.health, pupil.thirst, pupil.energy, pupil.activity],
    [before.health, before.thirst, before.energy, before.activity])
  assert.deepEqual([pupil.basket, pupil.barkGuard, pupil.hide], [undefined, undefined, undefined])
  assert.equal(engine.advance(10), 0)
})

test('en pause, les dix savoirs d’une révélation atteignent une personne en un seul événement', () => {
  const world = clearing(), pupil = world.humans[0]
  const engine = new SimulationEngine(world, still)
  engine.setSpeed(0)
  at(engine, 'spawn_human', { x: pupil.x + 1, y: pupil.y })
  const before = structuredClone(world)
  const events: WorldEvent[] = []
  engine.subscribeEvents(event => {
    events.push(event)
    for (const kind of teachingKinds) {
      assert.deepEqual(readTeachingKnowledge(pupil, kind), { value: teachingCatalog[kind].value, confidence: 1 })
    }
  })

  const result = engine.usePower({ power: 'teach', humanId: pupil.id, kinds: [...teachingKinds, 'rest', 'basket'] })
  assert.ok(result.ok)
  assert.match(result.message, /10 savoirs par révélation/)
  assert.deepEqual(events, [{ kind: 'teaching', humanId: pupil.id, from: { x: pupil.x, y: pupil.y } }])
  assert.equal(world.journal?.length, (before.journal?.length ?? 0) + 1)
  assert.equal(world.journal?.at(-1)?.message, result.message)
  const lesson = pupil.logs.at(-1) ?? ''
  for (const kind of teachingKinds) assert.equal(lesson.split(teachingCatalog[kind].name).length, 2)
  assert.equal(pupil.logs.length, before.humans[0].logs.length + 2)
  assert.deepEqual(pupil.belief, { confidence: 0.8, source: 'revelation' })
  assert.deepEqual(world.humans[1], before.humans[1])
  assert.deepEqual([pupil.hide, pupil.barkGuard, pupil.basket], [undefined, undefined, undefined])
  assert.deepEqual([pupil.health, pupil.thirst, pupil.energy, pupil.activity],
    [before.humans[0].health, before.humans[0].thirst, before.humans[0].energy, before.humans[0].activity])
  assert.equal(engine.advance(10), 0)
})

test('une sélection vide ou partiellement invalide ne modifie aucun savoir et ne laisse aucune trace', () => {
  const world = clearing(), pupil = world.humans[0], engine = new SimulationEngine(world, still)
  const before = structuredClone(world), events: WorldEvent[] = []
  engine.subscribeEvents(event => events.push(event))
  const invalid = 'inconnu' as TeachingKind
  for (const kinds of [[], ['basket', invalid, 'hide']] as const) {
    assert.equal(engine.usePower({ power: 'teach', humanId: pupil.id, kinds }).ok, false)
  }
  assert.equal(engine.usePower({ power: 'teach', humanId: 'absent', kinds: teachingKinds }).ok, false)
  assert.deepEqual(world, before)
  assert.deepEqual(events, [])
})

test('une liste réduite à un seul savoir reste identique à la révélation historique', () => {
  const world = clearing(), otherWorld = structuredClone(world)
  const engine = new SimulationEngine(world, still), other = new SimulationEngine(otherWorld, still)
  const humanId = world.humans[0].id
  for (let attempt = 0; attempt < 2; attempt++) {
    const single = engine.usePower({ power: 'teach', humanId, kind: 'rest' })
    const batch = other.usePower({ power: 'teach', humanId, kinds: ['rest', 'rest'] })
    assert.deepEqual(batch, single)
    assert.deepEqual(otherWorld, world)
  }
  assert.equal(world.humans[0].logs.filter(line => line.includes('présence divine')).length, 1)
})

test('les statistiques comptent chaque savoir pratique des humains vivants, quelle que soit son origine', () => {
  const world = clearing(), pupil = world.humans[0]
  const engine = new SimulationEngine(world, still)
  const neighbour = at(engine, 'spawn_human', { x: 8.5, y: 4.5 })
  assert.ok(neighbour.ok && neighbour.humanId)
  const other = world.humans[1]
  other.restKnowledge = { value: 0.4, confidence: 0.1 }
  other.guardKnowledge = { value: 0, confidence: 0 }
  assert.deepEqual(engine.getStats().practicalHolders, { rest: 1, basket: 0, barkGuard: 0, hide: 0 })
  assert.ok(engine.usePower({ power: 'teach', humanId: pupil.id, kinds: ['rest', 'basket', 'barkGuard', 'hide'] }).ok)
  assert.deepEqual(engine.getStats().practicalHolders, { rest: 2, basket: 1, barkGuard: 1, hide: 1 })
  assert.ok(at(engine, 'smite', pupil).ok)
  assert.deepEqual(engine.getStats().practicalHolders, { rest: 1, basket: 0, barkGuard: 0, hide: 0 })
})

test('la vannerie enseignée modifie un essai réel et un échec peut encore nuancer ce savoir', () => {
  const world = clearing(), pupil = world.humans[0]
  const engine = new SimulationEngine(world), brain = new LocalLearningBrain()
  const cell = Math.floor(pupil.y) * world.width + Math.floor(pupil.x)
  const weave = (roll: number) => applyDecision(world, pupil, { type: 'weave' }, brain, () => roll)
  assert.ok(engine.usePower({ power: 'teach', humanId: pupil.id, kind: 'basket' }).ok)
  const originalEnergy = pupil.energy
  weave(0)
  assert.equal(pupil.basket, undefined, 'la leçon ne remplace pas les fibres')
  assert.equal(pupil.energy, originalEnergy)
  world.tiles[cell].biome = 'forest'
  depositMaterial(world, 'fiber', pupil)
  weave(0.99)
  assert.equal(pupil.basket, undefined)
  assert.ok(pupil.craftKnowledge && pupil.craftKnowledge.value < 1, 'l’échec modifie la valeur apprise')
  assert.ok(pupil.energy < originalEnergy)
  weave(0.5)
  assert.deepEqual(pupil.basket, {}, 'la technique permet de tresser le panier à un tirage qui échoue pour un novice')
})

test('la foudre retire réellement une proie, un loup et une plante épuisée', () => {
  const world = clearing()
  const engine = new SimulationEngine(world, still)
  const human = world.humans[0]
  at(engine, 'spawn_prey', { x: human.x + 0.75, y: human.y })
  at(engine, 'spawn_predator', { x: human.x - 0.75, y: human.y })
  at(engine, 'spawn_food', { x: human.x, y: human.y + 2 })
  const oldPrey = world.animals[0]
  const wolf = world.animals[1]
  const plant = world.resources[0]
  plant.regrowthRemaining = 10
  const events: WorldEvent[] = []
  engine.subscribeEvents(event => events.push(event))
  for (const target of [oldPrey, wolf, plant]) assert.ok(at(engine, 'smite', target).ok)
  assert.deepEqual(events.map(event => event.kind), ['lightning', 'lightning', 'lightning'])
  assert.equal(world.animals.length, 0)
  assert.equal(world.resources.length, 0)
  assert.equal(tryHuntPrey(world, human, oldPrey, () => 0), false)
  engine.advance(11)
  assert.equal(human.health, 100)
  assert.equal(world.resources.length, 0)
  assert.ok(at(engine, 'spawn_prey', oldPrey).ok)
  assert.notEqual(world.animals[0].id, oldPrey.id)
  assert.equal(tryHuntPrey(world, human, oldPrey, () => 0), false)
})

test('les naissances et les créations divines utilisent des identifiants distincts', () => {
  const world = clearing()
  const engine = new SimulationEngine(world, still)
  const first = world.humans[0]
  at(engine, 'spawn_human', { x: first.x + 0.8, y: first.y })
  const second = world.humans[1]
  for (const adult of [first, second]) {
    adult.health = adult.energy = 100
    adult.age = 25
    adult.hunger = adult.reproductionCooldown = 0
    engine.usePower({ power: 'teach', humanId: adult.id, kind: 'berry_toxic' })
  }
  requestMeeting(world, first, second)
  first.nextDecisionAt = second.nextDecisionAt = world.elapsedSeconds + 1
  engine.advance(TICK_SECONDS)
  const child = world.humans[2]
  assert.ok(child)
  assert.deepEqual(child.parentIds, [first.id, second.id])
  assert.ok(Object.values(child.knowledge).every(item => item.confidence === 0 && item.value === 0))
  const oldIds = world.humans.map(human => human.id)
  at(engine, 'spawn_human', { x: 10.5, y: 10.5 })
  assert.equal(new Set([...oldIds, world.humans[3].id]).size, 4)
})

test('découverte, transmission et danger reflètent une récolte, une rencontre et une morsure', () => {
  const local = new LocalLearningBrain()
  const world = clearing()
  const engine = new SimulationEngine(world, {
    decide(view) {
      const ripe = view.nearby.find(entity => entity.kind === 'berry_safe' && entity.inReach)
      return ripe ? { type: 'interact', targetId: ripe.id } : { type: 'idle' }
    },
    learn: (previous, experience) => local.learn(previous, experience),
  })
  const donor = world.humans[0]
  donor.hunger = 90
  donor.dna.sociability = 1
  at(engine, 'spawn_food', { x: donor.x + 0.5, y: donor.y })
  const events: WorldEvent[] = []
  engine.subscribeEvents(event => events.push(event))
  engine.advance(TICK_SECONDS)
  assert.ok(donor.knowledge.berry_safe.confidence > 0)
  assert.ok(events.some(event => event.kind === 'discovery' && event.humanId === donor.id))

  at(engine, 'spawn_human', { x: donor.x + 1, y: donor.y })
  const pupil = world.humans[1]
  engine.usePower({ power: 'teach', humanId: donor.id, kind: 'predator' })
  engine.advance(2)
  assert.ok(pupil.knowledge.predator.confidence > 0 && pupil.knowledge.predator.confidence < 1)
  const transfer = events.find(event => event.kind === 'transmission')
  assert.ok(transfer)
  assert.equal(transfer.humanId, pupil.id)
  assert.deepEqual(transfer.from, { x: donor.x, y: donor.y })
  assert.deepEqual(transfer.to, { x: pupil.x, y: pupil.y })

  at(engine, 'spawn_predator', { x: donor.x - 0.25, y: donor.y })
  for (let i = 0; i < 8 / TICK_SECONDS && donor.health === 100; i++) engine.advance(TICK_SECONDS)
  assert.equal(donor.health, 75)
  const danger = events.find(event => event.kind === 'danger')
  assert.ok(danger)
  assert.equal(danger.humanId, donor.id)
  assert.deepEqual(danger.from, { x: donor.x, y: donor.y })
})

test('deux sprites superposés respectent l’identifiant touché, même si la cible disparaît', () => {
  const world = clearing()
  const engine = new SimulationEngine(world, still)
  const human = world.humans[0]
  at(engine, 'spawn_prey', human)
  const prey = world.animals[0]
  const strike = { power: 'smite', point: { x: human.x, y: human.y }, radius: 1, targetId: prey.id } as const
  assert.equal(engine.usePower({ ...strike, power: 'inspect', targetId: human.id }).humanId, human.id)
  assert.ok(engine.usePower(strike).ok)
  assert.equal(world.animals.length, 0)
  assert.equal(engine.usePower(strike).ok, false)
  assert.equal(world.humans.length, 1)
  assert.equal(human.health, 100)
})
