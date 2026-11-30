import type { Animal, GodPower, Human, KnowledgeKind, Position, Resource, WeatherControl, World, WorldEvent } from '../types/simulation'
import { logHuman } from './brain/cognitiveMemory'
import { extinguishAtSpring, igniteFromLightning } from './fireSystem'
import { addSpring } from './hydrology'
import { createFounder } from './mapGenerator'

export type MapPower = Exclude<GodPower, 'teach' | 'weather'>
export type TeachingKind = Exclude<KnowledgeKind, 'human'>
type MapCommand = { power: MapPower; point: Position; radius: number; targetId?: string; terrainOnly?: boolean }
export type GodCommand = MapCommand | { power: 'teach'; humanId: string; kind: TeachingKind } |
  { power: 'weather'; mode: WeatherControl }
export type GodResult = { ok: boolean; message: string; humanId?: string; event?: WorldEvent }

type Entity = Human | Animal | Resource
const founderNames = ['Kael', 'Naïa', 'Ayo', 'Asha', 'Oran', 'Maï', 'Tarek', 'Ina', 'Yuna', 'Noam', 'Alma', 'Sol']
const lessons = {
  berry_safe: { value: 1, text: 'les baies ambre sont comestibles' },
  berry_toxic: { value: -1, text: 'les baies pourpres sont toxiques' },
  prey: { value: 1, text: 'les proies peuvent nourrir les humains' },
  predator: { value: -1, text: 'les loups sont dangereux' },
} as const satisfies Record<TeachingKind, { value: number; text: string }>

const positionOf = ({ x, y }: Position): Position => ({ x, y })

/** Older worlds may have entity IDs without a stored allocation counter. */
function nextSerial(entities: readonly Entity[], prefix: string, counter = 1): number {
  let next = Math.max(1, Number.isSafeInteger(counter) ? counter : 1)
  for (const entity of entities) {
    if (!entity.id.startsWith(prefix)) continue
    const used = Number(entity.id.slice(prefix.length))
    if (Number.isSafeInteger(used)) next = Math.max(next, used + 1)
  }
  return next
}

function targetAt(world: World, command: MapCommand): Entity | undefined {
  // In a tie, the entity painted last is on top. A renderer may also supply its exact hit.
  const groups = command.power === 'inspect' ? [world.humans] : [world.resources, world.animals, world.humans]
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

function smite(world: World, impact: Position, target?: Entity): GodResult {
  const fire = igniteFromLightning(world, impact)
  const event: WorldEvent = { kind: 'lightning', from: positionOf(impact) }
  if (!target) {
    const tile = impact.x >= 0 && impact.x < world.width && impact.y >= 0 && impact.y < world.height
      ? world.tiles[Math.floor(impact.y) * world.width + Math.floor(impact.x)] : undefined
    const message = fire ? 'La foudre frappe la végétation et attise un foyer.' :
      !tile || tile.freshwater || tile.island === null ? 'La foudre frappe la surface de l’eau.' :
        'La foudre frappe le sol.'
    return { ok: true, message, event }
  }
  let name: string
  if (target.kind === 'human') {
    name = target.name
    event.humanId = target.id
    target.health = 0
    world.humans.splice(world.humans.indexOf(target), 1)
  } else if (target.kind === 'prey' || target.kind === 'predator') {
    name = target.kind === 'prey' ? 'La proie' : 'Le loup'
    world.nextAnimalId ??= nextSerial(world.animals, 'animal-')
    world.animals.splice(world.animals.indexOf(target), 1)
  } else {
    name = 'Le buisson'
    world.nextResourceId ??= nextSerial(world.resources, 'resource-')
    world.resources.splice(world.resources.indexOf(target), 1)
  }
  return {
    ok: true, message: fire ? `${name} a disparu sous la foudre. La végétation brûle.` : `${name} a disparu sous la foudre.`,
    ...(event.humanId ? { humanId: event.humanId } : {}),
    event,
  }
}

/** Divine interventions take effect even when the simulation clock is paused. */
export function applyGodPower(world: World, command: GodCommand, random: () => number): GodResult {
  if (command.power === 'weather') {
    if (command.mode !== 'natural' && command.mode !== 'wet' && command.mode !== 'dry') {
      return { ok: false, message: 'Cette intervention météorologique est inconnue.' }
    }
    world.weatherControl = command.mode
    const message = command.mode === 'natural' ? 'Le temps suit de nouveau le cycle naturel.' :
      command.mode === 'wet' ? 'Les précipitations s’installent sur l’archipel.' : 'Le ciel se dégage sur l’archipel.'
    return { ok: true, message }
  }
  if (command.power === 'teach') {
    const human = world.humans.find(candidate => candidate.id === command.humanId && candidate.health > 0)
    if (!human) return { ok: false, message: 'Cet humain n’est plus sur l’île.' }
    if (!Object.hasOwn(lessons, command.kind)) return { ok: false, message: 'Ce savoir ne peut pas être révélé.' }
    const lesson = lessons[command.kind]
    human.knowledge[command.kind] = { value: lesson.value, confidence: 1 }
    human.nextDecisionAt = world.elapsedSeconds
    logHuman(human, `A appris par révélation que ${lesson.text}.`)
    return {
      ok: true, humanId: human.id, message: `${human.name} sait désormais que ${lesson.text}.`,
      event: { kind: 'teaching', from: positionOf(human), humanId: human.id },
    }
  }

  const { x, y } = command.point
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, message: 'Position inconnue.' }
  if (command.power === 'inspect' || command.power === 'smite') {
    if (!Number.isFinite(command.radius) || command.radius < 0) return { ok: false, message: 'Zone de sélection invalide.' }
    const inside = x >= 0 && x < world.width && y >= 0 && y < world.height
    const target = command.terrainOnly || (command.power === 'smite' && !inside && command.targetId === undefined)
      ? undefined : targetAt(world, command)
    if (command.power === 'inspect') {
      return target?.kind === 'human'
        ? { ok: true, humanId: target.id, message: `Vous observez ${target.name}.` }
        : { ok: false, message: 'Touchez un humain pour ouvrir sa fiche.' }
    }
    if (command.targetId !== undefined && !command.terrainOnly && !target) {
      return { ok: false, message: 'Cette cible a disparu.' }
    }
    return smite(world, target ?? command.point, target)
  }

  const tile = x >= 0 && x < world.width && y >= 0 && y < world.height
    ? world.tiles[Math.floor(y) * world.width + Math.floor(x)] : undefined
  if (tile?.island !== 'main' || tile.biome === 'deep_water' || tile.biome === 'shallow_water') {
    return { ok: false, message: 'Touchez la terre ferme de l’île principale.' }
  }
  if (command.power === 'spawn_spring') {
    if (!addSpring(world, command.point)) return { ok: false, message: 'Choisissez un terrain sans eau sur l’île principale.' }
    extinguishAtSpring(world, command.point)
    return { ok: true, message: 'Une source d’eau douce jaillit.' }
  }
  if (tile.freshwater) return { ok: false, message: 'Touchez un terrain sec de l’île principale.' }
  if (command.power === 'spawn_human') {
    const serial = nextSerial(world.humans, 'human-', world.nextHumanId)
    const human = createFounder(`human-${serial}`, founderNames[(serial - 1) % founderNames.length], { x, y }, random)
    world.humans.push(human)
    world.nextHumanId = serial + 1
    return { ok: true, humanId: human.id, message: `${human.name} apparaît sur l’île.` }
  }
  if (command.power === 'spawn_food') {
    const serial = nextSerial(world.resources, 'resource-', world.nextResourceId)
    world.resources.push({ id: `resource-${serial}`, kind: 'berry_safe', x, y, regrowthRemaining: 0 })
    world.nextResourceId = serial + 1
    return { ok: true, message: 'Un buisson de baies ambre a poussé.' }
  }

  const serial = nextSerial(world.animals, 'animal-', world.nextAnimalId)
  const id = `animal-${serial}`
  if (command.power === 'spawn_prey') {
    const species = random() < 0.5 ? 'rabbit' : 'deer'
    world.animals.push({ id, kind: 'prey', species, x, y })
    world.nextAnimalId = serial + 1
    return { ok: true, message: species === 'rabbit' ? 'Un lapin apparaît.' : 'Un cerf apparaît.' }
  }
  world.animals.push({ id, kind: 'predator', species: 'wolf', x, y })
  world.nextAnimalId = serial + 1
  return { ok: true, message: 'Un loup apparaît.' }
}
