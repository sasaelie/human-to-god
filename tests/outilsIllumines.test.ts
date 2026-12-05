import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { updateChemistry } from '../src/engine/chemistry'
import { applyGodPower } from '../src/engine/godPowers'
import { createFounder } from '../src/engine/mapGenerator'
import { applyMaterialAction, availableCarryMass, depositMaterial, dropMaterialsAtDeath, materialMass } from '../src/engine/materials'
import { useImplement, workingImplement } from '../src/engine/implementUse'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'
import type { MaterialObject } from '../src/types/materials'
import type { World } from '../src/types/simulation'

const pos = { x: 7.5, y: 7.5 }
const brain = new NeuralLearningBrain()
const roll = () => 0.1
function field() {
  const human = createFounder('human-1', 'Ayo', pos, () => 0.7)
  Object.assign(human, { energy: 100, health: 100, age: 30, hunger: 0, thirst: 0 })
  const width = 17
  const world: World = { width, height: width, seed: 1, elapsedSeconds: 0, randomState: 1, maxGeneration: 1, nextHumanId: 2,
    tiles: Array.from({ length: width ** 2 }, () => ({ biome: 'grass', island: 'main', elevation: 0.3 })),
    islands: [{ id: 'main', name: 'Clairière', ...pos }, { id: 'northwest', name: 'Nord', x: 0.5, y: 0.5 },
      { id: 'southeast', name: 'Sud', x: 16.5, y: 16.5 }], humans: [human], animals: [], resources: [], objects: [],
    calendar: { version: 2, legacyUntil: 0 }, hydrologyVersion: 1, weatherControl: 'dry' }
  world.tiles[0].island = 'northwest'
  world.tiles.at(-1)!.island = 'southeast'
  assert.ok(applyGodPower(world, { power: 'illuminate', humanId: human.id }, roll).ok)
  return { world, human }
}

test('la première roche repérée mène au façonnage et la fiche indique pourquoi l’habitant la rejoint', () => {
  const { world, human } = field()
  const rock = depositMaterial(world, 'mineral', { x: 12.5, y: 7.5 }, 0.3)!
  const game = new SimulationEngine(world)
  game.advance(0.05)
  assert.match(human.thought!.text, /matière repérée/)
  assert.doesNotMatch(human.thought!.text, /souviens/)
  for (let second = 0; second < 8 && !rock.implement; second++) game.advance(1)
  assert.equal(rock.implement?.kind, 'scraper')
})

test('la vie autonome permet de façonner trois outils réels sans dupliquer leur matière ni occuper les deux mains', () => {
  const { world, human } = field()
  const pieces = ['branch', 'stone', 'mineral'].map(kind => depositMaterial(world, kind as 'branch'|'stone'|'mineral', pos)!)
  const serial = world.nextObjectId
  const free = availableCarryMass(world, human)
  const engine = new SimulationEngine(world)
  for (let i=0; i<10 && pieces.some(p => !p.implement); i++) engine.advance(1)
  assert.deepEqual(pieces.map(p => p.implement?.kind).sort(), ['huntingStaff','mallet','scraper'])
  assert.equal(world.nextObjectId, serial)
  assert.equal(world.objects?.length, 3)
  assert.ok(pieces.every(p => p.implement?.uses === 12 && p.location.kind === 'carried'))
  assert.ok(Math.abs(availableCarryMass(world,human) - (free - pieces.reduce((m,p) => m+materialMass(p),0))) < 0.00001)
  assert.ok(isValidWorld(structuredClone(world)))
  dropMaterialsAtDeath(world,human)
  assert.ok(pieces.every(p => p.location.kind === 'ground' && p.location.x === human.x && p.location.y === human.y && p.implement?.uses === 12))
})

test('le racloir réduit le coût du prélèvement réussi et garde sa matière après la dernière utilisation', () => {
  const { world, human } = field()
  const raw = depositMaterial(world, 'stone', pos)!
  applyDecision(world,human,{ type: 'craftImplement', kind: 'scraper', targetId: raw.id },brain,roll)
  assert.ok(raw.implement)
  raw.implement.uses = 1
  human.energy = 0.3
  world.remains = [{ ...pos, species: 'deer', sourceId: 'animal-4', decay: 0 }]
  assert.equal(perceive(world,human).meals?.bodyId, 'animal-4')
  applyDecision(world,human,{ type: 'cutMeat', targetId: 'stale' },brain,roll)
  assert.equal(raw.implement.uses, 1)
  applyDecision(world,human,{ type: 'cutMeat', targetId: 'animal-4' },brain,roll)
  assert.ok(world.remains[0].meatTaken)
  assert.ok(Math.abs(human.energy - 0.1) < 1e-8)
  assert.equal(raw.implement.uses, 0)
  assert.equal(raw.location.kind, 'ground')
  assert.equal(raw.parts[0].kind, 'stone')
  assert.equal(workingImplement(world,human,'scraper'), undefined)
})

test('un chasseur illuminé muni de son bâton poursuit un loup menaçant et laisse une dépouille, un renard qui fuit est épargné', () => {
  const { world,human } = field()
  const wood = depositMaterial(world, 'branch', pos)!
  applyDecision(world,human,{type:'craftImplement',kind:'huntingStaff',targetId:wood.id},brain,roll)
  const wolf = { ...pos, x:pos.x+3, kind:'predator' as const, species:'wolf' as const, id:'animal-1', health:20 }
  world.animals.push(wolf)
  const pursuit = brain.decide(perceive(world,human),roll)
  assert.ok(pursuit.type === 'move' && pursuit.targetId === wolf.id && pursuit.reason === 'approach')
  applyDecision(world,human,{type:'huntPredator',targetId:wolf.id,objectId:wood.id},brain,roll)
  assert.equal(wolf.health, 20)
  wolf.x=pos.x+0.6
  const attack = brain.decide(perceive(world,human),roll)
  assert.deepEqual(attack,{type:'huntPredator',targetId:wolf.id,objectId:wood.id})
  applyDecision(world,human,attack,brain,roll)
  assert.equal(wolf.health, 0)
  assert.equal(world.animals.length, 0)
  assert.equal(world.remains?.length,1)
  assert.match(world.familyArchive?.find(p=>p.id===wolf.id)?.death?.cause ?? '', /chasse/)
  assert.equal(wood.implement?.uses,11)
  applyDecision(world,human,attack,brain,roll)
  assert.equal(wood.implement?.uses,11)
  world.animals.push({...wolf, id:'animal-2',health:100,species:'fox'})
  const peaceful = brain.decide(perceive(world,human),roll)
  assert.notEqual(peaceful.type,'huntPredator')
  applyDecision(world,human,{type:'huntPredator',targetId:'animal-2',objectId:wood.id},brain,roll)
  assert.equal(world.animals[0].health,100)
})

test('les gestes périmés et les pierres à feu préservent les stocks sans octroyer de faux outil', () => {
  const { world,human } = field()
  const spark = depositMaterial(world,'stone',pos)!
  spark.parts[0].fireStone = true
  const craft = { type:'craftImplement', kind:'mallet', targetId:spark.id } as const
  applyDecision(world,human,craft,brain,roll)
  assert.equal(spark.implement,undefined)
  const rock = depositMaterial(world,'mineral',{x:0.5,y:1.5})!
  applyDecision(world,human,{...craft,targetId:rock.id},brain,roll)
  assert.equal(rock.implement,undefined)
  assert.equal(useImplement(world,human,'mallet'),false)
  assert.equal(human.energy,100)
})


test('la sauvegarde vérifie la matière, la masse et l’état physique de chaque outil', () => {
  const { world, human } = field()
  const piece = depositMaterial(world, 'branch', pos)!
  applyDecision(world, human, { type: 'craftImplement', kind: 'huntingStaff', targetId: piece.id }, brain, roll)
  assert.ok(piece.implement)
  assert.ok(isValidWorld(structuredClone(world)))

  function rejects(mutate: (object: MaterialObject) => void) {
    const copy = structuredClone(world)
    mutate(copy.objects![0])
    // Leave room for a valid second part identity so only the shape of the implement is tested.
    copy.nextObjectId = 3
    assert.equal(isValidWorld(copy), false)
  }
  rejects(object => { object.parts.push({ id: 'object-2', kind: 'branch', mass: 0.4 }) })
  rejects(object => { object.parts[0].kind = 'meat' })
  rejects(object => { object.parts[0].kind = 'charcoal' })
  rejects(object => { object.parts[0].mass = 0.01 })
  rejects(object => { object.parts[0].lit = true })
  rejects(object => {
    object.implement!.kind = 'scraper'
    Object.assign(object.parts[0], { kind: 'stone', fireStone: true })
  })
  rejects(object => { object.abrasion = 1 })
  rejects(object => {
    object.location = { kind: 'ground', ...pos }
    object.implement!.uses = 0
  })

  while (piece.implement.uses > 0) assert.ok(useImplement(world, human, 'huntingStaff'))
  assert.ok(isValidWorld(structuredClone(world)))
  assert.ok(applyMaterialAction(world, human, { gesture: 'take', targetId: piece.id }))
  assert.equal(piece.implement, undefined)
  assert.ok(isValidWorld(structuredClone(world)))
})

test('le bois d’un outil déposé peut chauffer puis se transformer en charbon sauvegardable', () => {
  const { world, human } = field()
  const piece = depositMaterial(world, 'branch', pos)!
  applyDecision(world, human, { type: 'craftImplement', kind: 'huntingStaff', targetId: piece.id }, brain, roll)
  assert.ok(applyMaterialAction(world, human, { gesture: 'drop', targetId: piece.id }))
  const cell = Math.floor(pos.y) * world.width + Math.floor(pos.x)
  world.fires = [{ cell, intensity: 1, fuel: 1 }]
  const air = { season: 'summer', weather: 'clear', temperature: 30 } as const
  updateChemistry(world, 2, air)
  assert.ok(piece.implement && piece.parts[0].heatExposure)
  assert.ok(isValidWorld(structuredClone(world)))
  updateChemistry(world, 3, air)
  assert.equal(piece.parts[0].kind, 'charcoal')
  assert.equal(piece.implement, undefined)
  assert.ok(isValidWorld(structuredClone(world)))
})
