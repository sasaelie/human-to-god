import { effectiveCuriosity } from './cognition'
import type { AnimalSpecies, Human, Position, World } from '../../types/simulation'
import type { PrintShape, TrailMark } from '../../types/sensoryMemory'
import type { MaterialObject } from '../../types/materials'
import type { AgentDecision, AgentPerception, PerceivedEntity } from './AgentBrain'
import { nearbyTracks } from '../tracks'
import { caveSmokeAt, clearerCaveAir } from '../caveSmoke'
import { canSeeAcrossRelief } from '../sight'
import { cellAt } from '../disasterTerrain'
import { isExposedGround } from '../groundSurface'
import { traversableFraction } from '../terrainMovement'
import { materialMass } from '../materials'
import { refused, type WorkRefusal, type WorkResult } from '../workResult'
import { logHuman } from '../islandJournal'

const range = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const dateSpot = (world: World, spot: Position) => ({ x: spot.x, y: spot.y, at: world.elapsedSeconds })
const shapeOf: Record<AnimalSpecies, PrintShape> = {
  rabbit: 'longFeet', deer: 'hoof', ibex: 'hoof', beaver: 'webbed', wolf: 'pads', fox: 'pads',
}
export type VisiblePrint = Omit<TrailMark, 'at'>
const localPrint = ({ x, y, shape, condition, heading }: TrailMark): VisiblePrint => ({ x, y, shape, condition, heading })
const sameVisiblePrint = (a: VisiblePrint, b: VisiblePrint) => a.x === b.x && a.y === b.y && a.heading === b.heading && a.shape === b.shape
const samePrint = (a: TrailMark, b: TrailMark) => a.at === b.at && a.x === b.x && a.y === b.y
const center = (world: World, cell: number) => ({ x: cell % world.width + 0.5, y: Math.floor(cell / world.width) + 0.5 })
const closeFlame = (world: World, point: Position, distance: number) => world.fires?.some(fire =>
  fire.hearth && fire.fuel > 0 && fire.intensity > 0 && range(center(world, fire.cell), point) <= distance)
const visible = (world: World, from: Position, to: Position) => range(from, to) <= 12 && canSeeAcrossRelief(world, from, to)
const wholeBranch = (piece: MaterialObject) => piece.parts.length === 1 && piece.parts[0].kind === 'branch' &&
  !piece.parts[0].fragmentOf && !piece.location.tool && !piece.implement

/** An actual encounter, observed once while awake. The claim is specific to this hearth. */
export function observeHearthEncounters(world: World): void {
  for (const wolf of world.animals) {
    const event = wolf.fireEncounter
    if (wolf.species !== 'wolf' || !event || event.at !== world.elapsedSeconds || event.source !== 'hearth' ||
        !event.towardHumanId || !closeFlame(world, event, 0.8)) continue
    const target = world.humans.find(person => person.id === event.towardHumanId)
    if (!target || target.health <= 0) continue
    for (const human of world.humans) {
      if (human.health <= 0 || human.activity === 'sleeping' || range(human, target) > 3 || range(human, event) > 5 ||
          !visible(world, human, wolf) || !visible(world, human, event)) continue
      const memory = human.sensoryMemory ??= {}
      const prior = memory.refuge
      const repeated = !!prior && range(prior, event) < 1
      if (repeated && prior.at === event.at) continue
      const trust = repeated ? prior.trust : 0
      memory.refuge = { ...dateSpot(world, event), trust: trust + (1 - trust) * 0.45 }
      const gesture = event.reaction === 'hesitate' ? 'ralenti' : event.reaction === 'retreat' ? 'reculé' : 'fait un détour'
      logHuman(human, `A vu un loup s’approcher, puis, près de ce foyer, l’a vu changer d’allure : il a ${gesture}.`, world)
    }
  }
}

export function reviseHearthAfterBite(world: World, human: Human): void {
  const prior = human.sensoryMemory?.refuge
  if (!prior || range(human, prior) > 2.6 || !closeFlame(world, prior, 0.8)) return
  prior.trust += (-1 - prior.trust) * 0.65
  prior.at = world.elapsedSeconds
  logHuman(human, 'Le loup a pu le mordre tout près de ce foyer. Se méfie davantage de cette protection.', world)
}

export interface LocalSenses {
  print?: VisiblePrint
  persisting?: boolean
  trailValue?: number
  refuge?: { step?: Position; revealed: boolean }
  air?: { direction: Position; pressure: number; recalled: boolean }
  wood?: { id: string; spot: Position; inReach: boolean }
}

function observedMarks(world: World, human: Human): TrailMark[] {
  return nearbyTracks(world, human).map(mark => ({ x: mark.x, y: mark.y, at: mark.at, heading: mark.heading,
    shape: shapeOf[mark.species], condition: mark.strength > 0.52 ? 'sharp' : 'worn' }))
}

const progress = (mark: TrailMark, from: Position, to: Position) =>
  (to.x - from.x) * Math.cos(mark.heading) + (to.y - from.y) * Math.sin(mark.heading)

function preyAlongTrack(world: World, human: Human, mark: TrailMark): boolean {
  return world.animals.some(animal => animal.kind === 'prey' && (animal.health ?? 100) > 0 && shapeOf[animal.species] === mark.shape &&
    progress(mark, mark, animal) >= 0.5 && visible(world, human, animal))
}

/** Resolve an attempt after real movement; merely looking at a print cannot grant tracking knowledge. */
export function assessSensoryExperience(world: World, human: Human): void {
  const memory = human.sensoryMemory, trial = memory?.trial
  if (trial && !trial.finished) {
    const elapsed = world.elapsedSeconds - trial.at
    const followed = progress(trial.mark, trial.from, human) >= 0.65
    const found = followed && preyAlongTrack(world, human, trial.mark)
    if (found || elapsed >= 5) {
      trial.finished = true
      if (followed) {
        const notes = memory.tracks ??= {}
        const pattern = notes[trial.mark.shape] ??= {}
        const previous = pattern[trial.mark.condition] ?? 0
        pattern[trial.mark.condition] = previous + 0.5 * ((found ? 1 : -0.65) - previous)
        logHuman(human, found ? 'Après avoir suivi ces empreintes, a aperçu une proie dans la direction des traces.' :
          'A suivi les empreintes, puis a perdu la piste sans apercevoir de proie.', world)
      }
    }
  }
  const load = human.smokeLoad ?? 0
  if (!load && !memory?.breath) return
  const prior = memory?.breath
  const local = caveSmokeAt(world, human.x, human.y, human)
  if (!prior && load < 0.06) return
  const notes = human.sensoryMemory ??= {}
  const breath = notes.breath ??= { load: 0 }
  const last = breath.load
  breath.load = load
  if (human.activity === 'sleeping') return
  if (load >= 0.09 && local > 0.14 && load > last && closeFlame(world, human, 2.7)) {
    if (!breath.choking || range(breath.choking, human) > 1 || world.elapsedSeconds - breath.choking.at > 25) {
      breath.choking = dateSpot(world, human)
      logHuman(human, 'Près du feu, la fumée lui a rendu la respiration pénible.', world)
    }
  } else if (breath.choking && last > load && last >= 0.055 && local < 0.10 && range(breath.choking, human) >= 1.15) {
    if (!breath.clearer || range(breath.clearer, human) > 1.5 || world.elapsedSeconds - breath.clearer.at > 25) {
      breath.clearer = dateSpot(world, human)
      logHuman(human, 'À cet endroit, en retrouvant un air plus clair, a senti sa respiration s’apaiser.', world)
    }
  }
}

export function noteBranchDeposit(world: World, human: Human, id: string): void {
  const piece = world.objects?.find(item => item.id === id)
  if (!piece || !wholeBranch(piece) || piece.location.kind !== 'ground' || !closeFlame(world, piece.location, 1)) return
  const memory = human.sensoryMemory ??= {}
  const breath = memory.breath ??= { load: human.smokeLoad ?? 0 }
  breath.fedAt = dateSpot(world, piece.location)
}

function rememberedRefuge(world: World, human: Human, nearby: readonly PerceivedEntity[], steps: readonly Position[]): LocalSenses['refuge'] {
  const lesson = human.sensoryMemory?.refuge
  const wolf = nearby.find(entity => entity.species === 'wolf' && range(entity, human) <= 7)
  if (!wolf) return
  let prior: Position | undefined = lesson
  if (lesson && lesson.trust / (1 + (world.elapsedSeconds - lesson.at) / 900) < 0.18) return
  if (!prior && human.illuminatedAtAge !== undefined) {
    const hearth = world.fires?.find(fire => fire.hearth && visible(world, human, center(world, fire.cell)))
    if (hearth) prior = center(world, hearth.cell)
  }
  if (!prior || range(human, prior) > 9) return
  if (!visible(world, human, prior) || !closeFlame(world, prior, 0.8)) return
  const distanceToWolf = range(human, wolf), distanceToFire = range(human, prior)
  if (distanceToWolf < 1.6) return
  if (distanceToFire <= 2 && cellAt(world, prior) !== cellAt(world, human)) return { revealed: !lesson }
  let best: Position | undefined, gain = 0
  for (const step of steps) {
    const next = { x: human.x + step.x, y: human.y + step.y }
    if (range(next, wolf) < distanceToWolf - 0.1 || world.fires?.some(fire => fire.cell === cellAt(world, next))) continue
    const improvement = distanceToFire - range(next, prior)
    if (improvement > gain) { gain = improvement; best = step }
  }
  return best && { step: { ...best }, revealed: !lesson }
}

export function perceiveSenses(world: World, human: Human, nearby: readonly PerceivedEntity[], steps: readonly Position[],
  held: readonly MaterialObject[]): LocalSenses {
  const memory = human.sensoryMemory, trial = memory?.trial
  const result: LocalSenses = {}
  if (trial && !trial.finished && world.elapsedSeconds - trial.at < 5) {
    result.print = localPrint(trial.mark)
    result.persisting = true
  } else {
    const currentMark = observedMarks(world, human).find(mark => (!trial || !samePrint(mark, trial.mark)) &&
      !nearby.some(animal => animal.kind === 'prey' && animal.species && shapeOf[animal.species] === mark.shape))
    if (currentMark) result.print = localPrint(currentMark)
  }
  if (result.print) result.trailValue = memory?.tracks?.[result.print.shape]?.[result.print.condition] ?? 0
  result.refuge = rememberedRefuge(world, human, nearby, steps)
  const load = human.smokeLoad ?? 0
  if (load >= 0.055 && caveSmokeAt(world, human.x, human.y, human) >= 0.04) {
    const memoryOfAir = memory?.breath?.clearer
    const localHeading = clearerCaveAir(world, human)
    if (localHeading) result.air = { direction: localHeading, pressure: load, recalled: false }
    else if (memoryOfAir && range(human, memoryOfAir) > 0.8 && traversableFraction(world, human, memoryOfAir) === 1) {
      result.air = { direction: { x: memoryOfAir.x - human.x, y: memoryOfAir.y - human.y }, pressure: load, recalled: true }
    }
  }
  const branch = held.find(wholeBranch)
  if (branch) {
    const place = woodTrialSite(world, human)
    if (typeof place !== 'string') result.wood = { id: branch.id, spot: { x: place.x, y: place.y }, inReach: range(human, place) <= 1.65 }
  }
  return result
}

function woodTrialSite(world: World, human: Human): Position | WorkRefusal {
  const breath = human.sensoryMemory?.breath, place = breath?.clearer
  if (!breath?.fedAt || !breath.choking || !place || breath.fedAt.at > breath.choking.at ||
      breath.choking.at - breath.fedAt.at > 60 || range(breath.fedAt, breath.choking) >= 2.8 ||
      place.at < breath.choking.at || world.elapsedSeconds - place.at > 900) return 'unavailable'
  if (range(human, place) > 9) return 'outOfReach'
  if (!visible(world, human, place) || traversableFraction(world, human, place) !== 1) return 'blocked'
  const cell = cellAt(world, place)
  if (!isExposedGround(world, cell) || caveSmokeAt(world, place.x, place.y) >= 0.15) return 'unsafe'
  if (world.objects?.some(piece => piece.location.kind === 'ground' && wholeBranch(piece) && cellAt(world, piece.location) === cell)) return 'occupied'
  return place
}

export function beginTrail(world: World, human: Human, mark: VisiblePrint): boolean {
  const last = human.sensoryMemory?.trial
  if (last && !last.finished && sameVisiblePrint(last.mark, mark)) return world.elapsedSeconds - last.at < 5
  const actual = observedMarks(world, human).find(visibleMark => sameVisiblePrint(visibleMark, mark))
  if (!actual || (last && samePrint(last.mark, actual)) || preyAlongTrack(world, human, actual)) return false
  const memory = human.sensoryMemory ??= {}
  memory.trial = { mark: actual, from: { x: human.x, y: human.y }, at: world.elapsedSeconds }
  logHuman(human, actual.condition === 'sharp' ? 'Essaie de suivre la direction des empreintes bien dessinées.' :
    'Essaie de suivre des empreintes aux contours effacés.')
  return true
}

export function resolveVentilatedWood(world: World, human: Human, id: string): WorkResult {
  if (human.health <= 0 || !world.humans.includes(human)) return refused('unavailable')
  const piece = world.objects?.find(item => item.id === id)
  if (!piece) return refused('unavailable')
  if (piece.location.kind !== 'carried' || piece.location.humanId !== human.id) return refused('notHeld')
  if (!wholeBranch(piece)) return refused('incompatible')
  const site = woodTrialSite(world, human)
  if (typeof site === 'string') return refused(site)
  if (range(human, site) > 1.65) return refused('outOfReach')
  piece.location = { kind: 'ground', x: site.x, y: site.y }
  human.activity = 'acting'
  logHuman(human, 'A déposé sa branche là où sa respiration s’était apaisée après la fumée du foyer.', world)
  const breath = human.sensoryMemory?.breath
  if (breath) delete breath.fedAt
  noteBranchDeposit(world, human, id)
  return { state: 'performed', effect: 'woodVentilated', massKg: materialMass(piece) }
}

export function placeRememberedWood(world: World, human: Human, id: string): void {
  resolveVentilatedWood(world, human, id)
}

type SensoryStep = (desired: Position, reason: Extract<AgentDecision, { type: 'move' }>['reason']) => AgentDecision
export function sensoryOptions(view: AgentPerception, appetite: number, steer: SensoryStep) {
  const options: { decision: AgentDecision; score: number; trialWeight: number }[] = []
  const senses = view.senses
  if (!senses) return options
  const mark = senses.print
  if (mark) {
    const curiosity = effectiveCuriosity(view.dna, view.illuminated)
    const reliability = senses.trailValue ?? 0
    const direction = { x: Math.cos(mark.heading), y: Math.sin(mark.heading) }
    const step = steer(direction, 'followPrint')
    if (step.type === 'move' && step.direction.x * direction.x + step.direction.y * direction.y > 0.35) {
      options.push({ decision: { ...step, print: mark }, score: senses.persisting ? 0.69 :
        Math.max(0, reliability) * (0.32 + appetite) + curiosity * 0.13 * (1 - Math.abs(reliability)),
        trialWeight: (0.14 + curiosity) * (1 + Math.min(0, reliability)) })
    }
  }
  if (senses.air) options.push({ decision: steer(senses.air.direction, 'seekClearAir'),
    score: Math.min(2, senses.air.pressure * (5 + view.dna.caution)), trialWeight: 0.1 * senses.air.pressure })
  if (senses.wood) {
    const { id, spot, inReach } = senses.wood
    const step = inReach ? { type: 'placeVentilatedWood' as const, targetId: id } :
      steer({ x: spot.x - view.x, y: spot.y - view.y }, 'seekWoodSite')
    options.push({ decision: step, score: 0.27 + Math.min(0.75, Math.max(0, -(view.thermalLoad ?? 0)) / 65), trialWeight: 0 })
  }
  return options
}
