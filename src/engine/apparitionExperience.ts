import { survivalReward } from './brain/survivalReward'
import { HYDRATION, RESOURCES, WILDLIFE } from './constants'
import { GUIDE_SITE_RADIUS, type ApparitionMemory } from '../types/apparitionMemory'
import type { DivineApparition, Human, Position, World } from '../types/simulation'
import type { AgentBrain, EntityExperience, WaterExperience } from './brain/AgentBrain'
import { logHuman } from './islandJournal'
import { traversableFraction } from './terrainMovement'

const sight = 7
const frightHalfLife = 18
const repeatInterval = 10
export const GUIDE_MEMORY_SECONDS = 60
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)

export function frightLevel(human: Pick<Human, 'apparitionMemory'>, at: number): number {
  const fright = human.apparitionMemory?.fright
  if (!fright || at < fright.at) return 0
  const level = fright.strength * Math.pow(0.5, (at - fright.at) / frightHalfLife)
  return level >= 0.015 ? level : 0
}

/** The observer has to be awake and see the messenger itself; the indicated place may be unfamiliar. */
function visibleSigns(world: World, human: Human) {
  let dread: DivineApparition | undefined, angel: DivineApparition | undefined
  let dreadDistance = sight, angelDistance = sight
  if (human.health > 0 && human.activity !== 'sleeping') for (const sign of world.apparitions ?? []) {
    if (world.elapsedSeconds < sign.appearedAt || world.elapsedSeconds >= sign.expiresAt) continue
    const range = distance(human, sign)
    if (range > (sign.kind === 'dread' ? dreadDistance : angelDistance)) continue
    if (sign.kind === 'dread') { dread = sign; dreadDistance = range }
    else if (sign.destination) { angel = sign; angelDistance = range }
  }
  return { dread, dreadDistance, angel }
}

/** Build the perception without side effects. Committing it is part of a live decision only. */
export function apparitionPerception(world: World, human: Human, commit = false): ApparitionMemory | undefined {
  const previous = human.apparitionMemory
  if ((!previous && !world.apparitions?.length) || human.activity === 'sleeping' || human.health <= 0) return
  const now = world.elapsedSeconds
  const { dread, dreadDistance, angel } = visibleSigns(world, human)
  let fright = previous?.fright, guide = previous?.guide
  if (dread && (!fright || dread.id !== fright.sourceId || now - fright.at >= repeatInterval)) {
    const startle = (0.25 + 0.75 * (1 - dreadDistance / sight)) * (0.42 + 0.58 * human.dna.caution)
    const residual = frightLevel(human, now)
    const sameSource = fright?.sourceId === dread.id
    if (sameSource || startle >= residual) {
      fright = { sourceId: dread.id, x: dread.x, y: dread.y, at: now,
        strength: sameSource ? Math.min(1, residual + (1 - residual) * startle) : startle }
      if (commit && (!sameSource || !residual)) logHuman(human, 'A sursauté en voyant une silhouette inquiétante.', world)
    }
  }
  if (angel?.destination && (angel.id !== guide?.sourceId || angel.destination.x !== guide.x ||
      angel.destination.y !== guide.y || now - guide.at > GUIDE_MEMORY_SECONDS)) {
    guide = { sourceId: angel.id, ...angel.destination, at: now, response: 'noticed' }
    if (commit) logHuman(human, 'A vu une silhouette ailée indiquer un endroit.', world)
  }
  if (!fright && !guide && !previous?.guideTrust) return
  if (commit && (fright !== previous?.fright || guide !== previous?.guide)) {
    human.apparitionMemory = { ...previous, ...(fright && { fright }), ...(guide && { guide }) }
  }
  const strength = fright && frightLevel({ apparitionMemory: { fright } }, now)
  return { ...(fright && strength && { fright: { ...fright, strength } }),
    ...(guide && now - guide.at <= GUIDE_MEMORY_SECONDS && { guide: { ...guide } }),
    ...(previous?.guideTrust && { guideTrust: { ...previous.guideTrust } }) }
}

/** A decision to follow a gesture moves the person normally. Each subsequent step needs a new intent. */
export function followGuide(world: World, human: Human, sourceId: string, stepChoice?: Readonly<Position>): void {
  const guide = human.apparitionMemory?.guide
  if (!guide || guide.sourceId !== sourceId || world.elapsedSeconds - guide.at > GUIDE_MEMORY_SECONDS ||
      (guide.response !== 'noticed' && guide.response !== 'declined' && guide.response !== 'followed')) return
  const range = distance(human, guide)
  if (range > GUIDE_SITE_RADIUS) {
    const heading = stepChoice ?? { x: guide.x - human.x, y: guide.y - human.y }
    const length = Math.hypot(heading.x, heading.y)
    if (!Number.isFinite(length) || !length || (guide.x - human.x) * heading.x + (guide.y - human.y) * heading.y <= 0) return
    const direction = { x: heading.x / length, y: heading.y / length }
    const step = { x: human.x + direction.x, y: human.y + direction.y }
    if (traversableFraction(world, human, step) < 1) return
    human.moveDirection = direction
    human.activity = 'acting'
  }
  if (guide.response === 'followed') return
  guide.response = 'followed'
  logHuman(human, 'A choisi de vérifier le lieu indiqué par la silhouette ailée.', world)
}

export function declineGuide(world: World, human: Human): void {
  const guide = human.apparitionMemory?.guide
  if (guide?.response !== 'noticed' || world.elapsedSeconds - guide.at > GUIDE_MEMORY_SECONDS) return
  guide.response = 'declined'
  logHuman(human, 'A poursuivi son activité au lieu de suivre le signe pour le moment.', world)
}

/** Attribute only an on-site, personally tested outcome to a suggestion the observer chose to follow. */
export function assessGuidance(world: World, human: Human, experience: EntityExperience | WaterExperience, brain: AgentBrain): void {
  const memory = human.apparitionMemory, guide = memory?.guide
  if (!memory || !guide || guide.response !== 'followed' || world.elapsedSeconds - guide.at > GUIDE_MEMORY_SECONDS ||
      (experience.action !== 'taste' && experience.action !== 'hunt' && experience.action !== 'drink') ||
      distance(experience.position, guide) > GUIDE_SITE_RADIUS) return
  const reach = experience.action === 'drink' ? HYDRATION.drinkRadius : experience.action === 'hunt' ? WILDLIFE.contactRange : RESOURCES.eatRadius
  if (distance(human, experience.position) > reach) return
  const result = survivalReward(experience)
  guide.response = result > 0 ? 'helped' : result < 0 ? 'hurt' : 'neutral'
  if (result !== 0) {
    const learned = brain.learn({ ...(memory.guideTrust ?? { value: 0, confidence: 0 }) },
      { ...experience, position: { ...experience.position } })
    if (learned && Number.isFinite(learned.value) && Number.isFinite(learned.confidence)) {
      memory.guideTrust = { value: Math.max(-1, Math.min(1, learned.value)),
        confidence: Math.max(0, Math.min(1, learned.confidence)) }
    }
  }
  const text = result > 0 ? 'A trouvé un soulagement en essayant sur le lieu indiqué.'
    : result < 0 ? 'A éprouvé un effet pénible en essayant sur le lieu indiqué.' : 'A essayé sur le lieu indiqué sans ressentir de changement.'
  logHuman(human, text, world)
}
