import type { Human, Position, World } from '../types/simulation'
import { dangerPressure, minimumDangerPressure } from './brain/perceivedDanger'
import { recent, SIGHTING_SECONDS, WARNING_SECONDS } from './brain/collectiveChoice'
import { frightLevel } from './apparitionExperience'
import { canEnterCave, caveAt, caveOccupancy, shelteredCave } from './caves'
import { DECISION_SECONDS, HYDRATION, PHYSIOLOGY } from './constants'
import { cellAt, isFlooded } from './disasterTerrain'
import { biologicalAge } from './humanLife'
import { logHuman } from './islandJournal'
import { canSeeAcrossRelief } from './sight'
import { SIGHT_RADIUS } from './systems/perceptionIndex'
import { traversableFraction } from './terrainMovement'
import { hasReachedAge } from './time'

export interface MeetingOpportunity {
  targetId: string
  distance: number
  invited: boolean
}

const isAdult = (human: Human): boolean => hasReachedAge(biologicalAge(human), PHYSIOLOGY.adultAge)

function ready(human: Human, at: number): boolean {
  return isAdult(human) && human.activity !== 'sleeping' && human.reproductionCooldown === 0 &&
    human.health > PHYSIOLOGY.reproductionMinHealth && human.energy > PHYSIOLOGY.reproductionMinEnergy &&
    human.hunger < PHYSIOLOGY.reproductionMaxHunger && (human.thirst ?? HYDRATION.initialThirst) < PHYSIOLOGY.reproductionMaxThirst &&
    human.slowRemaining <= 0 && Math.abs(human.thermalLoad ?? 0) < 18 && (human.smokeLoad ?? 0) < 0.16 &&
    frightLevel(human, at) < 0.2
}

function related(a: Human, b: Human): boolean {
  return !!(a.parentIds?.includes(b.id) || b.parentIds?.includes(a.id) ||
    a.parentIds?.some(id => b.parentIds?.includes(id)))
}

function signalled(human: Human, targetId: string, at: number): boolean {
  const signal = human.courtship
  return !!signal && signal.targetId === targetId && at >= signal.at &&
    at - signal.at <= DECISION_SECONDS + 1e-8 && human.health >= signal.healthAtChoice
}

function safeLocation(world: World, human: Human): boolean {
  const cell = cellAt(world, human)
  return !isFlooded(world, cell) &&
    !world.fires?.some(fire => fire.cell === cell && fire.intensity > 0 && fire.fuel > 0)
}

function landPath(world: World, observer: Human, target: Position): boolean {
  const island = world.tiles[cellAt(world, observer)]?.island
  return !!island && traversableFraction(world, observer, target, tile => tile.island === island &&
    tile.biome !== 'deep_water' && tile.biome !== 'shallow_water') === 1
}

function noticesDanger(world: World, human: Human, at: number): boolean {
  // A painful encounter or a neighbour's warning identifies a place. A species name alone conveys no danger.
  const sight = human.cooperation?.sighting, warning = human.cooperation?.warning
  for (const [cue, lifetime] of [[sight, SIGHTING_SECONDS], [warning, WARNING_SECONDS]] as const) {
    if (cue && recent(cue.at, at, lifetime) && cue.strength > 0 &&
        Math.hypot(cue.x - human.x, cue.y - human.y) <= 2 + 5 * cue.strength && landPath(world, human, cue)) return true
  }
  const known = human.knowledge.predator
  const evidence = -known.value * known.confidence
  if (evidence <= 0) return false
  return world.animals.some(animal => {
    if (animal.kind !== 'predator' || (animal.health ?? 100) <= 0) return false
    const distance = Math.hypot(animal.x - human.x, animal.y - human.y)
    return distance <= SIGHT_RADIUS && dangerPressure(evidence, human.dna.caution, human.health, distance) > minimumDangerPressure &&
      canSeeAcrossRelief(world, human, animal) && landPath(world, human, animal)
  })
}

function possibleApproach(world: World, human: Human, peer: Human, distance: number): boolean {
  if (peer === human || !isAdult(peer) || peer.activity === 'sleeping' || peer.health <= 0 ||
      related(human, peer) || distance > SIGHT_RADIUS) return false
  if (!canEnterCave(world, human, peer)) return false
  const shelter = shelteredCave(world, human)
  if (distance > PHYSIOLOGY.reproductionRadius && shelter && caveAt(world, peer.x, peer.y)?.id !== shelter.id) return false
  return landPath(world, human, peer)
}

/** The observer knows their own needs and can see a gesture, not a neighbour's private gauges. */
export function meetingOpportunity(world: World, human: Human, visiblePeers: readonly Human[]): MeetingOpportunity | undefined {
  if (!visiblePeers.length || !ready(human, world.elapsedSeconds) || !safeLocation(world, human) || noticesDanger(world, human, world.elapsedSeconds)) return
  let best: MeetingOpportunity | undefined
  for (const peer of visiblePeers) {
    const distance = Math.hypot(peer.x - human.x, peer.y - human.y)
    const invited = signalled(peer, human.id, world.elapsedSeconds)
    if (best && (best.invited && !invited || best.invited === invited && distance >= best.distance)) continue
    if (possibleApproach(world, human, peer, distance)) best = { targetId: peer.id, distance, invited }
  }
  return best
}

export function approachPartner(world: World, human: Human, peer: Human | undefined, at: number): boolean {
  const distance = peer ? Math.hypot(peer.x - human.x, peer.y - human.y) : Infinity
  if (!peer || !signalled(human, peer.id, at) || !ready(human, at) || !safeLocation(world, human) ||
      !possibleApproach(world, human, peer, distance) || !canSeeAcrossRelief(world, human, peer) || noticesDanger(world, human, at)) {
    cancelCourtship(human)
    return false
  }
  if (distance > PHYSIOLOGY.reproductionRadius) {
    human.activity = 'acting'
    human.moveDirection = { x: (peer.x - human.x) / distance, y: (peer.y - human.y) / distance }
  } else {
    human.activity = 'idle'
    delete human.moveDirection
  }
  return true
}

export function beginCourtship(world: World, human: Human, targetId: string): void {
  const peer = world.humans.find(candidate => candidate.id === targetId)
  const previous = human.courtship?.targetId
  human.courtship = { targetId, at: world.elapsedSeconds, healthAtChoice: human.health }
  if (approachPartner(world, human, peer, world.elapsedSeconds) && previous !== targetId && peer) {
    logHuman(human, `Manifeste à ${peer.name} son envie de se rapprocher.`, world)
  }
}

export function cancelCourtship(human: Human): void {
  delete human.courtship
  delete human.moveDirection
  if (human.activity === 'acting') human.activity = 'idle'
}

export function canHaveChildHere(world: World, first: Human, second: Human, at: number): boolean {
  if (!signalled(first, second.id, at) || !signalled(second, first.id, at) ||
      !ready(first, at) || !ready(second, at)) return false
  const distance = Math.hypot(first.x - second.x, first.y - second.y)
  if (distance > PHYSIOLOGY.reproductionRadius || !possibleApproach(world, first, second, distance) ||
      !canSeeAcrossRelief(world, first, second) || !canSeeAcrossRelief(world, second, first) ||
      !safeLocation(world, first) || !safeLocation(world, second) || noticesDanger(world, first, at) || noticesDanger(world, second, at)) return false
  const nursery = caveAt(world, first.x, first.y)
  return !nursery || caveOccupancy(world, nursery) < nursery.capacity
}
