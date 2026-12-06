import type { Animal, Position, World } from '../types/simulation'
import { logAnimal, predatorHunger } from './animalSociety'
import { burningBranches } from './hearth'
import { canSeeAcrossRelief } from './sight'
import { worldYearsAt } from './time'
import { healthPointsLost, logInjury } from './islandJournal'

type Encounter = NonNullable<Animal['fireEncounter']>
type Flame = Position & { cueId: string; source: Encounter['source']; intensity: number }
const bucketSize = 8

/** The radii are game parameters. An animal perceives the light before knowing how badly it can hurt. */
const caution: Record<Animal['species'], number> = {
  rabbit: 2.45, deer: 2.6, beaver: 1.8, ibex: 2.1, fox: 1.8, wolf: 1.65,
}

export function remainingBurnMemory(world: World, animal: Animal): number {
  const injury = animal.fireInjury
  if (!injury) return 0
  const yearsSinceBurn = worldYearsAt(world) - worldYearsAt(world, injury.at)
  return injury.strength * Math.exp(-Math.max(0, yearsSinceBurn) / 4)
}

export function rememberAnimalBurn(world: World, animal: Animal, damage: number, spot: Position = animal, at = world.elapsedSeconds): void {
  if (!(damage > 0)) return
  const previous = remainingBurnMemory(world, animal)
  const strength = 1 - (1 - Math.max(previous, 0.28)) * Math.exp(-damage / 18)
  if (!animal.fireInjury || at - animal.fireInjury.at > 5) {
    logInjury(world, animal, `A été brûlé au contact des flammes et a perdu ${healthPointsLost(damage)}.`, at)
  }
  animal.fireInjury = { at, strength, spot: { x: spot.x, y: spot.y } }
}

/** The flame is visible now. A familiar burn site can sharpen the response to that particular cue. */
function familiarityOfBurnSite(animal: Animal, flame: Position): number {
  const spot = animal.fireInjury?.spot
  if (!spot) return 0
  return Math.max(0, 1 - ((spot.x - flame.x) ** 2 + (spot.y - flame.y) ** 2) / 1.1 ** 2)
}

function bin(x: number, y: number, columns: number): number { return y * columns + x }

/** Index luminous sources once per wildlife step. A moving torch uses its carrier's current location. */
export function indexFlames(world: World) {
  const columns = Math.ceil(world.width / bucketSize)
  const bins = new Map<number, Flame[]>()
  function add(flame: Flame) {
    const key = bin(Math.floor(flame.x / bucketSize), Math.floor(flame.y / bucketSize), columns)
    const group = bins.get(key)
    if (group) group.push(flame)
    else bins.set(key, [flame])
  }
  for (const fire of world.fires ?? []) {
    if (!(fire.intensity > 0 && fire.fuel > 0)) continue
    const source = fire.hearth ? 'hearth' : 'wildfire'
    add({ x: fire.cell % world.width + 0.5, y: Math.floor(fire.cell / world.width) + 0.5,
      cueId: source + '-' + fire.cell, source, intensity: fire.intensity })
  }
  let carriers: Map<string, Position> | undefined
  for (const object of burningBranches(world)) {
    if (!object.parts.some(part => part.lit)) continue
    const location = object.location
    if (location.kind === 'carried') carriers ??= new Map(world.humans.map(human => [human.id, human]))
    const spot = location.kind === 'ground' ? location : carriers?.get(location.humanId)
    if (spot) add({ x: spot.x, y: spot.y, cueId: object.id, source: 'torch', intensity: 0.6 })
  }
  return { columns, bins }
}
export type FlameIndex = ReturnType<typeof indexFlames>

interface FireResponse { cue: Flame; reaction: Encounter['reaction']; heading: number; clearance: number }

/** A risky approach can turn into a short pause, a detour or an immediate retreat. Receding fire
 * does not interrupt an unrelated action. Hunger and a more urgent chase can narrow the detour. */
export function responseToFlames(world: World, animal: Animal, index: FlameIndex, heading: number, escaping: boolean): FireResponse | undefined {
  if (!index.bins.size) return
  const learned = remainingBurnMemory(world, animal)
  const urgency = animal.kind === 'predator' ? Math.max(0, predatorHunger(animal) - 55) / 90 : 0
  const bx = Math.floor(animal.x / bucketSize), by = Math.floor(animal.y / bucketSize)
  let strongest = -Infinity, selected: FireResponse | undefined
  for (let y = Math.max(0, by - 1); y <= by + 1; y++) {
    for (let x = Math.max(0, bx - 1); x <= Math.min(index.columns - 1, bx + 1); x++) {
      const flames = index.bins.get(bin(x, y, index.columns))
      if (!flames) continue
      for (const cue of flames) {
        const dx = cue.x - animal.x, dy = cue.y - animal.y
        const squared = dx * dx + dy * dy
        if (squared > 49) continue
        const light = (cue.source === 'wildfire' ? 1.35 : cue.source === 'torch' ? 0.85 : 1) * Math.sqrt(cue.intensity)
        const recalled = learned * (2.8 + 0.65 * familiarityOfBurnSite(animal, cue))
        const clearance = Math.max(0.75, (caution[animal.species] + recalled - urgency - (escaping ? 0.75 : 0)) * light)
        const distance = Math.sqrt(squared)
        const margin = clearance - distance
        const bearing = squared > 1e-8 ? Math.atan2(dy, dx) : heading
        const toward = Math.cos(heading - bearing)
        if (margin < -0.75 || (toward <= 0.05 && margin < 0.6)) continue
        if (margin <= strongest || !canSeeAcrossRelief(world, animal, cue)) continue
        strongest = margin
        const prior = animal.fireEncounter
        const same = prior?.cueId === cue.cueId && world.elapsedSeconds - prior.at < 7
        const pause = !same || (prior.reaction === 'hesitate' && world.elapsedSeconds - prior.at < 0.35)
        const retreat = margin >= 0.6 || (learned > 0.32 && margin >= 0)
        const reaction = retreat ? 'retreat' : !escaping && pause ? 'hesitate' : 'circle'
        // Choose the side that still makes progress towards the previous goal.
        const side = Math.sin(heading - bearing) >= 0 ? 1 : -1
        const detour = bearing + side * (Math.PI / 2 + (margin > 0 ? 0.17 : -0.12))
        selected = { cue, clearance, reaction, heading: retreat ? bearing + Math.PI : detour }
      }
    }
  }
  return selected
}

/** Report an observable change once per encounter stage. An observation does not train burn memory. */
export function recordFireResponse(world: World, animal: Animal, answer: FireResponse, towardHumanId?: string): void {
  const { cue, reaction } = answer, previous = animal.fireEncounter
  if (previous?.cueId === cue.cueId && world.elapsedSeconds - previous.at < 7 &&
      (previous.reaction === reaction || (previous.reaction !== 'hesitate' && world.elapsedSeconds - previous.at < 1))) return
  animal.fireEncounter = { at: world.elapsedSeconds, x: cue.x, y: cue.y, cueId: cue.cueId, source: cue.source, reaction,
    ...(towardHumanId && { towardHumanId }) }
  const subject = cue.source === 'hearth' ? 'le feu de camp' : cue.source === 'torch' ? 'la branche enflammée' : 'les flammes de l’incendie'
  const text = reaction === 'hesitate' ? 'A marqué un arrêt en voyant ' + subject :
    reaction === 'circle' ? 'A fait un détour en voyant ' + subject : 'S’est écarté en voyant ' + subject
  const memory = remainingBurnMemory(world, animal)
  const reason = memory < 0.28 ? '.' : familiarityOfBurnSite(animal, cue) > 0.5
    ? ' près de l’endroit où les flammes l’avaient brûlé.' : ' après une brûlure passée.'
  logAnimal(animal, text + reason)
}
