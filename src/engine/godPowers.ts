import type { Animal, BerryKind, GodPower, Human, Position, PredatorSpecies, PreySpecies, Resource, TreeSize, TreeSpecies, WeatherControl, World, WorldEvent } from '../types/simulation'
import { logHuman } from './brain/cognitiveMemory'
import { fallingAsteroid, lightningSurge, summonTsunami } from './disasters'
import { placeApparition } from './divinePresence'
import { cellAt, isFlooded } from './disasterTerrain'
import { nextSerial } from './entityIds'
import { isPredatorSpecies, isPreySpecies } from '../types/simulation'
import { animalNames, archiveDeath, individualLabel, remainsLabel } from './family'
import { inspectTree, plantTree, stopTreeGrowth } from './forest'
import { materialLabel, moveGroundObject } from './materials'
import { placeMeatFromRemains } from './cooking'
import { extinguishAtSpring, igniteFromLightning } from './fireSystem'
import { addSpring, isDryIslandTile } from './hydrology'
import { createFounder } from './mapGenerator'
import { leaveRemains } from './remains'
import { applyLanguageCommand, revealFrench, type LanguageCommand } from './language'
import { illuminateKnowledge, revealKnowledge, teachingCatalog, type TeachingKind } from './teaching'

export type MapPower = Exclude<GodPower, 'teach' | 'weather'>
export const chargeablePowers = ['smite', 'asteroid', 'tsunami'] as const satisfies readonly MapPower[]
export type ChargeablePower = typeof chargeablePowers[number]
export function isChargeablePower(power: MapPower): power is ChargeablePower {
  return chargeablePowers.some(candidate => candidate === power)
}

export type { TeachingKind } from './teaching'
type MapCommand = { charge?: number; destination?: Position; point: Position; radius: number; targetId?: string; terrainOnly?: boolean; treeSpecies?: TreeSpecies; treeSize?: TreeSize; berryKind?: BerryKind } & (
  | { power: 'spawn_prey'; species?: PreySpecies }
  | { power: 'spawn_predator'; species?: PredatorSpecies }
  | { power: Exclude<MapPower, 'illuminate'>; species?: never }
)
type TeachCommand = { power: 'teach'; humanId: string } & (
  { kind: TeachingKind } | { kinds: readonly TeachingKind[] }
)
export type GodCommand = MapCommand | TeachCommand | LanguageCommand | { power: 'illuminate'; humanId: string } | { power: 'weather'; mode: WeatherControl }
export type GodResult = { ok: boolean; message: string; humanId?: string; animalId?: string; plantId?: string; remainsId?: string; objectId?: string; poolId?: string; apparitionId?: string; event?: WorldEvent }

type Entity = Human | Animal | Resource
const founderNames = ['Kael', 'Naïa', 'Ayo', 'Asha', 'Oran', 'Maï', 'Tarek', 'Ina', 'Yuna', 'Noam', 'Alma', 'Sol']
const subjectList = new Intl.ListFormat('fr', { type: 'conjunction' })

const positionOf = ({ x, y }: Position): Position => ({ x, y })

function targetAt(world: World, command: MapCommand): Entity | undefined {
  // In a tie, the entity painted last is on top. A renderer may also supply its exact hit.
  const groups = [world.resources, world.animals, world.humans]
  let found: Entity | undefined
  let closest = command.radius
  for (const group of groups) {
    for (const entity of group) {
      if (entity.kind === 'human' && entity.health <= 0) continue
      if (command.targetId !== undefined) {
        if (entity.id === command.targetId) return entity
        continue
      }
      const distance = Math.hypot(entity.x - command.point.x, entity.y - command.point.y)
      if (distance <= closest) {
        closest = distance
        found = entity
      }
    }
  }
  return found
}

function directSmite(world: World, impact: Position, target?: Entity): GodResult {
  const wetPool = world.brinePools?.some(pool => pool.waterKg > 0 &&
    Math.floor(pool.x) === Math.floor(impact.x) && Math.floor(pool.y) === Math.floor(impact.y))
  const fire = !wetPool && igniteFromLightning(world, impact)
  const event: WorldEvent = { kind: 'lightning', from: positionOf(impact) }
  if (!target) {
    const tile = impact.x >= 0 && impact.x < world.width && impact.y >= 0 && impact.y < world.height
      ? world.tiles[Math.floor(impact.y) * world.width + Math.floor(impact.x)] : undefined
    const message = fire ? 'La foudre frappe la végétation et attise un foyer.' :
      wetPool || !tile || isFlooded(world, Math.floor(impact.y) * world.width + Math.floor(impact.x)) || tile.freshwater || tile.island === null ? 'La foudre frappe la surface de l’eau.' :
        'La foudre frappe le sol.'
    return { ok: true, message, event }
  }
  let message: string
  if (target.kind === 'human') {
    message = `La foudre a tué ${target.name}.`
    event.humanId = target.id
    target.health = 0
    world.humans.splice(world.humans.indexOf(target), 1)
    leaveRemains(world, target, 'sous la foudre')
  } else if (target.kind === 'prey' || target.kind === 'predator') {
    message = `La foudre a tué le ${animalNames[target.species].toLocaleLowerCase('fr-FR')}.`
    world.animals.splice(world.animals.indexOf(target), 1)
    leaveRemains(world, target)
  } else {
    message = 'Le buisson a disparu sous la foudre.'
    world.nextResourceId ??= nextSerial(world.resources, 'resource-')
    world.resources.splice(world.resources.indexOf(target), 1)
    archiveDeath(world, target)
  }
  return {
    ok: true, message: fire ? `${message} La végétation brûle.` : message,
    ...(event.humanId ? { humanId: event.humanId } : {}),
    event,
  }
}

function smite(world: World, point: Position, target: Entity | undefined, charge = 0): GodResult {
  const result = directSmite(world, point, target)
  if (charge > 0) {
    lightningSurge(world, point, charge)
    if (result.event) result.event.charge = charge
  }
  return result
}

function teach(world: World, command: TeachCommand): GodResult {
  const human = world.humans.find(candidate => candidate.id === command.humanId && candidate.health > 0)
  if (!human) return { ok: false, message: 'Cet humain n’est plus sur l’île.' }
  const requested = 'kinds' in command ? command.kinds : [command.kind]
  if (!Array.isArray(requested) || !requested.length) {
    return { ok: false, message: 'Choisissez au moins un savoir à transmettre.' }
  }
  const kinds = [...new Set<TeachingKind>(requested)]
  if (kinds.some(kind => typeof kind !== 'string' || !Object.hasOwn(teachingCatalog, kind))) {
    return { ok: false, message: 'Ce savoir ne peut pas être révélé.' }
  }

  for (const kind of kinds) revealKnowledge(human, kind)
  human.nextDecisionAt = world.elapsedSeconds
  if (human.belief?.source !== 'revelation') {
    human.belief = { confidence: Math.max(0.8, human.belief?.confidence ?? 0), source: 'revelation' }
    logHuman(human, 'A ressenti une présence divine lors de la révélation.')
  }

  let message: string
  if (kinds.length === 1) {
    const { lesson } = teachingCatalog[kinds[0]]
    logHuman(human, `A appris par révélation que ${lesson}.`)
    message = `${human.name} sait désormais que ${lesson} (confiance 100 %).`
  } else {
    const names = subjectList.format(kinds.map(kind => teachingCatalog[kind].name))
    const received = `reçu ${kinds.length} savoirs par révélation (${names}).`
    logHuman(human, `A ${received}`)
    message = `${human.name} a ${received} Confiance 100 %.`
  }
  return {
    ok: true, humanId: human.id, message,
    event: { kind: 'teaching', from: positionOf(human), humanId: human.id },
  }
}

/** Divine interventions take effect even when the simulation clock is paused. */
export function applyGodPower(world: World, command: GodCommand, random: () => number): GodResult {
  if (command.power === 'illuminate') {
    const human = world.humans.find(candidate => candidate.id === command.humanId && candidate.health > 0)
    if (!human) return { ok: false, message: 'Cet humain n’est plus sur l’île.' }
    if (human.illuminatedAtAge !== undefined) return { ok: false, message: `${human.name} a déjà reçu l’Illumination.` }
    illuminateKnowledge(human)
    revealFrench(world, human)
    human.nextDecisionAt = world.elapsedSeconds
    logHuman(human, 'A reçu l’Illumination et compris les lois de l’île, les usages des matières et les mots du joueur.')
    return { ok: true, humanId: human.id, message: `${human.name} a reçu l’Illumination. Son vieillissement est suspendu pour 200 ans.`,
      event: { kind: 'teaching', from: positionOf(human), humanId: human.id } }
  }
  if (command.power === 'teach_word' || command.power === 'teach_french' ||
      command.power === 'interpret_word' || command.power === 'answer_prayer') {
    return applyLanguageCommand(world, command)
  }
  if (command.power === 'weather') {
    if (command.mode !== 'natural' && command.mode !== 'wet' && command.mode !== 'dry') {
      return { ok: false, message: 'Cette intervention météorologique est inconnue.' }
    }
    world.weatherControl = command.mode
    const message = command.mode === 'natural' ? 'Le temps suit de nouveau le cycle naturel.' :
      command.mode === 'wet' ? 'Les précipitations s’installent sur l’archipel.' : 'Le ciel se dégage sur l’archipel.'
    return { ok: true, message }
  }
  if (command.power === 'teach') return teach(world, command)

  const { x, y } = command.point
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, message: 'Position inconnue.' }
  if (command.power === 'move_object') {
    const object = world.objects?.find(item => item.id === command.targetId)
    const cell = cellAt(world, command.point)
    const inPool = world.brinePools?.some(pool => pool.waterKg > 0 && cellAt(world, pool) === cell)
    if (!isDryIslandTile(world.tiles[cell]) || isFlooded(world, cell) || inPool) {
      return { ok: false, message: 'Touchez un sol émergé pour y déposer l’objet.' }
    }
    if (!object) {
      const body = world.remains?.find(item => item.sourceId === command.targetId)
      if (!body) return { ok: false, message: 'Cet objet n’est plus au sol.' }
      const portion = placeMeatFromRemains(world, body, command.point)
      if (!portion) return { ok: false, message: 'Cette dépouille ne fournit plus de viande fraîche.' }
      return { ok: true, objectId: portion.id, message: 'Une portion de viande fraîche a été prélevée et déposée.' }
    }
    if (object.location.kind !== 'ground') return { ok: false, message: 'Cet objet n’est plus au sol.' }
    moveGroundObject(world, object, command.point)
    return { ok: true, objectId: object.id, message: `Objet déposé · ${materialLabel(object)}.` }
  }
  if (command.power === 'asteroid') return fallingAsteroid(world, command.point, command.charge ?? 0.5)
  if (command.power === 'tsunami') return summonTsunami(world, command.point, command.charge ?? 0.5)
  if (command.power === 'spawn_angel' || command.power === 'spawn_dread') {
    return placeApparition(world, command.power === 'spawn_angel' ? 'angel' : 'dread', command.point, command.destination)
  }
  if (command.power === 'smite' && command.charge !== undefined &&
      (!Number.isFinite(command.charge) || command.charge < 0 || command.charge > 1)) {
    return { ok: false, message: 'Intensité de foudre invalide.' }
  }
  if (command.power === 'inspect' || command.power === 'smite') {
    if (!Number.isFinite(command.radius) || command.radius < 0) return { ok: false, message: 'Zone de sélection invalide.' }
    const inside = x >= 0 && x < world.width && y >= 0 && y < world.height
    const target = command.terrainOnly || (command.power === 'smite' && !inside && command.targetId === undefined)
      ? undefined : targetAt(world, command)
    if (command.power === 'inspect') {
      if (target?.kind === 'human') return { ok: true, humanId: target.id, message: `Vous observez ${target.name}.` }
      if (target?.kind === 'prey' || target?.kind === 'predator') {
        return { ok: true, animalId: target.id, message: `Vous observez ${individualLabel(target)}.` }
      }
      if (target) return { ok: true, plantId: target.id, message: `Vous observez ${individualLabel(target)}.` }
      if (command.targetId) {
        const apparition = world.apparitions?.find(item => item.id === command.targetId && item.expiresAt > world.elapsedSeconds)
        if (apparition) return { ok: true, apparitionId: apparition.id, message: 'Vous observez une apparition.' }
        const object = world.objects?.find(item => item.id === command.targetId && item.location.kind === 'ground')
        if (object) return { ok: true, objectId: object.id, message: `Objet observé · ${materialLabel(object)}.` }
        const pool = world.brinePools?.find(item => item.id === command.targetId)
        if (pool) return { ok: true, poolId: pool.id, message: 'Vous observez le bassin côtier.' }
      }
      const body = command.targetId && world.remains?.find(body => body.sourceId === command.targetId)
      if (body) return { ok: true, remainsId: body.sourceId, message: `Dépouille de ${remainsLabel(body)}.` }
      if (command.targetId?.startsWith('tree-')) {
        const tree = inspectTree(world, command.targetId)
        if (tree) return { ok: true, plantId: tree.id, message: `Vous observez ${tree.label}.` }
      }
      return { ok: false, message: 'Touchez un individu ou une dépouille pour ouvrir sa fiche.' }
    }
    if (!target && !command.terrainOnly && command.targetId?.startsWith('tree-')) {
      const tree = inspectTree(world, command.targetId)
      if (tree) return smite(world, tree, undefined, command.charge)
    }
    if (command.targetId !== undefined && !command.terrainOnly && !target) {
      return { ok: false, message: 'Cette cible a disparu.' }
    }
    return smite(world, target ?? command.point, target, command.charge)
  }

  if (command.power === 'spawn_spring') {
    if (!addSpring(world, command.point)) return { ok: false, message: 'Pour créer une source, touchez la terre ferme.' }
    stopTreeGrowth(world, Math.floor(y) * world.width + Math.floor(x))
    extinguishAtSpring(world, command.point)
    return { ok: true, message: 'Une source d’eau douce jaillit.' }
  }
  const tile = x >= 0 && x < world.width && y >= 0 && y < world.height
    ? world.tiles[Math.floor(y) * world.width + Math.floor(x)] : undefined
  if (!isDryIslandTile(tile)) return { ok: false, message: 'Touchez un terrain sec sur l’une des trois îles.' }
  if (command.power === 'spawn_tree') {
    const planted = plantTree(world, command.point, command.treeSpecies ?? 'oak', command.treeSize ?? 'adult')
    return planted.id ? { ok: true, plantId: planted.id, message: planted.message } : { ok: false, message: planted.message }
  }
  if (command.power === 'spawn_human') {
    const serial = nextSerial(world.humans, 'human-', world.nextHumanId, world.remains)
    const human = createFounder(`human-${serial}`, founderNames[(serial - 1) % founderNames.length], { x, y }, random)
    world.humans.push(human)
    world.nextHumanId = serial + 1
    return { ok: true, humanId: human.id, message: `${human.name} apparaît sur l’île.` }
  }
  if (command.power === 'spawn_food') {
    const kind = command.berryKind ?? 'berry_safe'
    if (kind !== 'berry_safe' && kind !== 'berry_toxic') return { ok: false, message: 'Cette espèce de baies est inconnue.' }
    const serial = nextSerial(world.resources, 'resource-', world.nextResourceId)
    world.resources.push({ id: `resource-${serial}`, kind, x, y, regrowthRemaining: 0 })
    world.nextResourceId = serial + 1
    return { ok: true, message: kind === 'berry_safe' ? 'Un buisson de baies ambre a poussé.' : 'Un buisson de baies pourpres a poussé.' }
  }

  const serial = nextSerial(world.animals, 'animal-', world.nextAnimalId, world.remains)
  const id = `animal-${serial}`
  if (command.power === 'spawn_prey') {
    if (command.species !== undefined && !isPreySpecies(command.species)) return { ok: false, message: 'Cette espèce ne correspond pas à une proie.' }
    const species = command.species ?? (random() < 0.5 ? 'rabbit' : 'deer')
    world.animals.push({ id, kind: 'prey', species, x, y })
    world.nextAnimalId = serial + 1
    return { ok: true, message: `Un ${animalNames[species].toLocaleLowerCase('fr-FR')} apparaît.` }
  }
  if (command.species !== undefined && !isPredatorSpecies(command.species)) return { ok: false, message: 'Cette espèce ne correspond pas à un prédateur.' }
  const species = command.species ?? 'wolf'
  world.animals.push({ id, kind: 'predator', species, x, y })
  world.nextAnimalId = serial + 1
  return { ok: true, message: `Un ${animalNames[species].toLocaleLowerCase('fr-FR')} apparaît.` }
}
