import type { Animal, Human } from '../types/simulation'
import { DECISION_SECONDS, TICK_SECONDS, WILDLIFE } from '../engine/constants'
import { grazedAt, observedStep } from '../engine/systems/wildlifeSystem'

export type HumanPose = 'stand' | 'walk' | 'run' | 'sleep' | 'drink' | 'eat' | 'reach' | 'work' | 'seated'
export type AnimalPose = 'stand' | 'walk' | 'run' | 'chase' | 'feed' | 'graze' | 'drink' | 'rest'
export interface Frame<Pose> { pose: Pose; left: boolean; frame: number }

export const angle = (frame: number) => frame * Math.PI / 6

/** World time is the only clock. The displayed pose stays still on pause, including while panning. */
export class ActorMotion {
  private at = 0
  private seconds = 0
  private animate = false
  private fast = false
  private readonly facing = new WeakMap<Human, boolean>()

  advance(at: number, speed: number, reducedMotion: boolean, scale: number) {
    if (speed > 0) this.fast = speed >= 10
    const dt = at - this.at
    if (dt > 0 && speed > 0 && !this.fast) this.seconds += dt / speed
    this.at = at
    this.animate = !this.fast && !reducedMotion && scale >= 5
  }

  private phase(id: string, cycles: number, still: number): number {
    if (!this.animate) return still
    // Offset neighbours without drawing from the simulation's random stream.
    return (Math.floor(this.seconds * 12 * cycles) + id.charCodeAt(id.length - 1) * 5) % 12
  }

  human(human: Human, seated: boolean): Frame<HumanPose> {
    const action = human.lastAction
    const elapsed = action ? this.at - action.at : 0
    let left = this.facing.get(human) ?? false
    let pose: HumanPose = 'stand'
    if (seated) pose = 'seated'
    else if (human.activity === 'sleeping') pose = 'sleep'
    else if (action && elapsed >= 0 && elapsed <= DECISION_SECONDS + 1e-6) {
      if (action.kind === 'move' && action.distance > 0 && action.state !== 'refused') {
        if (Math.abs(action.direction.x) > .08) {
          left = action.direction.x < 0
          this.facing.set(human, left)
        }
        if (action.state === 'walking') pose = action.distance / Math.max(TICK_SECONDS, elapsed) >= 1.85 ? 'run' : 'walk'
      } else if (action.kind === 'contact' && action.state === 'performed' && action.consumption) {
        const source = action.consumption.source
        pose = source === 'fresh_water' || source === 'salt_water' ? 'drink' : 'eat'
      } else if (action.kind === 'manipulate' && action.effect?.success) {
        const gesture = action.action.gesture
        pose = gesture === 'take' || gesture === 'drop' || gesture === 'detach' ? 'reach' : 'work'
      } else if (action.kind === 'work' && action.state === 'performed' && action.effect !== 'unsuccessful' &&
          action.effect !== 'landed' && action.effect !== 'waiting' && action.effect !== 'paddled' &&
          action.effect !== 'paddleInterrupted' && action.effect !== 'embarked') pose = 'work'
    }
    const frame = pose === 'walk' || pose === 'run' ? this.phase(human.id, pose === 'run' ? 1.65 : 1.08, 2) :
      pose === 'work' || pose === 'reach' || pose === 'drink' || pose === 'eat' ?
        (this.animate ? Math.min(11, Math.floor(elapsed * 12 / DECISION_SECONDS)) : 6) : 0
    return { pose, left, frame }
  }

  animal(animal: Animal): Frame<AnimalPose> {
    const tickStart = this.at - TICK_SECONDS
    const step = observedStep(animal, tickStart)
    const speed = (step?.distance ?? 0) / TICK_SECONDS
    const left = Math.cos(animal.motion?.heading ?? 0) < 0
    const pose: AnimalPose = animal.bodyActivity === 'drinking' ? 'drink' :
      animal.bodyActivity === 'resting' ? 'rest' :
      step?.chasing ? 'chase' : speed > WILDLIFE.patrolSpeed + .01 ? 'run' :
      grazedAt(animal, tickStart) ? (step ? 'graze' : 'feed') : step ? 'walk' : 'stand'
    const frame = pose === 'rest' ? 0 : pose === 'run' || pose === 'chase' ? this.phase(animal.id, 1.65, 2) :
      pose === 'walk' ? this.phase(animal.id, .98, 2) :
      pose === 'stand' ? Math.floor(this.phase(animal.id, .32, 0) / 3) * 3 : this.phase(animal.id, .67, 0)
    return { pose, frame, left }
  }
}
