import type { NeuralContext, NeuralEpisode, NeuralKind, NeuralMemory } from '../../types/neural'
import type { Position } from '../../types/simulation'
import { survivalReward } from './survivalReward'
import type { Experience } from './AgentBrain'
import { materialGestures, materialPracticeKey, type MaterialPattern } from '../../types/materialPractice'
import { craftedImplementKinds, materialKinds as materials } from '../../types/materials'

export const SHORT_MEMORY_SECONDS = 24
export const MEDIUM_MEMORY_SECONDS = 300
const standardWindows = { short: SHORT_MEMORY_SECONDS, medium: MEDIUM_MEMORY_SECONDS } as const
const extendedWindows = { short: 2 * SHORT_MEMORY_SECONDS, medium: 2 * MEDIUM_MEMORY_SECONDS } as const
export function memoryWindows(illuminated = false) {
  return illuminated ? extendedWindows : standardWindows
}

const shortLimit = 8, mediumLimit = 16
const inputs = 6, hidden = 8
const inputStride = inputs + 1, outputStride = hidden + 1 // The last weight of each row is its bias.
const initialKinds = ['berry_safe', 'berry_toxic', 'prey', 'predator', 'human', 'fresh_water', 'salt_water',
  'basket', 'barkGuard', 'hide', 'rest'] as const satisfies readonly NeuralKind[]
const materialKinds: readonly NeuralKind[] = [...initialKinds, ...materialGestures]
const thermalKinds: readonly NeuralKind[] = [...materialKinds, 'coldExposure', 'heatExposure']
const mealKinds: readonly NeuralKind[] = [...thermalKinds, 'rawMeat', 'cookedMeat']
// Keep existing output rows in place when a saved brain encounters new kinds for the first time.
const kinds: readonly NeuralKind[] = [...mealKinds, ...craftedImplementKinds]
const weightLimit = 4
const clamp = (x: number, limit = 1): number => Math.max(-limit, Math.min(limit, x))

function emptyMemory(): NeuralMemory {
  // Distinct hidden features break symmetry. No connection to a subject exists until experience.
  const inputWeights = Array.from({ length: hidden * inputStride }, (_, i) => {
    let bits = Math.imul(i + 1, 0x85ebca6b)
    bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35)
    const jitter = ((bits >>> 0) / 4294967296 - 0.5) * 0.9
    return jitter + (i % inputStride === Math.floor(i / inputStride) % inputs ? 0.9 : 0)
  })
  return { version: 1, learned: 0, recent: [], retained: [], inputWeights,
    outputWeights: Array<number>(kinds.length * outputStride).fill(0) }
}

function features(context: NeuralContext): number[] {
  return [context.hunger / 50 - 1, context.energy / 50 - 1, context.thirst / 50 - 1,
    (context.wetness ?? 0) / 50 - 1, clamp(((context.temperature ?? 16) - 16) / 24),
    (context.canopyCover ?? 0) * 2 - 1]
}

function activate(memory: NeuralMemory, input: readonly number[]): number[] {
  const units: number[] = []
  for (let h = 0; h < hidden; h++) {
    const row = h * inputStride
    let sum = memory.inputWeights[row + inputs]
    for (let i = 0; i < inputs; i++) sum += memory.inputWeights[row + i] * input[i]
    units.push(Math.tanh(sum))
  }
  return units
}

function output(memory: NeuralMemory, units: readonly number[], row: number): number {
  if (row >= memory.outputWeights.length) return 0 // This output had no weights in the original save format.
  let sum = memory.outputWeights[row + hidden]
  for (let h = 0; h < hidden; h++) sum += memory.outputWeights[row + h] * units[h]
  return Math.tanh(sum)
}

/** Backpropagate the error only through the output that was actually experienced. */
function updateWeights(memory: NeuralMemory, sample: NeuralEpisode, rate: number): void {
  const input = features(sample.context), units = activate(memory, input)
  const row = kinds.indexOf(sample.kind) * outputStride
  const predicted = output(memory, units, row)
  const step = rate * (sample.reward - predicted) * (1 - predicted * predicted)
  for (let h = 0; h < hidden; h++) {
    const connection = memory.outputWeights[row + h]
    const hiddenStep = step * connection * (1 - units[h] * units[h])
    memory.outputWeights[row + h] = clamp(connection + step * units[h], weightLimit)
    const start = h * inputStride
    for (let i = 0; i < inputs; i++) {
      memory.inputWeights[start + i] = clamp(memory.inputWeights[start + i] + hiddenStep * input[i], weightLimit)
    }
    memory.inputWeights[start + inputs] = clamp(memory.inputWeights[start + inputs] + hiddenStep, weightLimit)
  }
  memory.outputWeights[row + hidden] = clamp(memory.outputWeights[row + hidden] + step, weightLimit)
}

function distanceSquared(input: readonly number[], context: NeuralContext): number {
  return featureDistance(input, features(context))
}

function featureDistance(input: readonly number[], other: readonly number[]): number {
  let distance = 0
  for (let i = 0; i < inputs; i++) distance += (input[i] - other[i]) ** 2
  return distance
}

const ageOf = (episode: NeuralEpisode, at: number) => at - episode.context.time
const accessible = (age: number, horizon: number) => age >= 0 && age <= horizon

function recall(memory: NeuralMemory, at: number, kind: NeuralKind, input: readonly number[], estimate: number): number {
  let total = 0, evidence = 0
  for (const sample of memory.recent) {
    const age = ageOf(sample, at)
    const horizon = memoryWindows(sample.illuminated).short
    if (sample.kind !== kind || !accessible(age, horizon)) continue
    const similarity = 1 / (1 + 3 * distanceSquared(input, sample.context)) ** 2
    const influence = similarity * (1 - age / horizon)
    total += influence * sample.reward
    evidence += influence
  }
  if (!evidence) return estimate
  return estimate + Math.min(evidence, 1) * 0.4 * (total / evidence - estimate)
}

/** Reuse the hidden activations for every alternative considered during the same decision. */
export function prepareNeuralPrediction(memory: NeuralMemory | undefined, context: NeuralContext): (kind: NeuralKind) => number {
  if (!memory?.learned) return () => 0
  const input = features(context), units = activate(memory, input), at = context.time
  const cache: Partial<Record<NeuralKind, number>> = {}
  return kind => {
    const existing = cache[kind]
    if (existing !== undefined) return existing
    const estimate = output(memory, units, kinds.indexOf(kind) * outputStride)
    const prediction = recall(memory, at, kind, input, estimate)
    cache[kind] = prediction
    return prediction
  }
}

export function predictNeuralValue(memory: NeuralMemory | undefined, context: NeuralContext, kind: NeuralKind): number {
  return prepareNeuralPrediction(memory, context)(kind)
}

function materialPattern(kind: unknown, material: unknown, otherMaterial: unknown): MaterialPattern | undefined {
  const gesture = materialGestures.find(value => value === kind)
  const first = materials.find(value => value === material)
  if (!gesture || !first) return
  if (gesture === 'rub' || gesture === 'join') {
    const second = materials.find(value => value === otherMaterial)
    if (second) return { gesture, material: first, otherMaterial: second }
  } else if (otherMaterial === undefined) return { gesture, material: first }
}

function sameSubject(first: NeuralEpisode, second: NeuralEpisode): boolean {
  return first.kind === second.kind && first.material === second.material && first.otherMaterial === second.otherMaterial
}

/** A material forecast must start from a real trial with the exact gesture and pieces.
 * The network can adjust for a change of bodily conditions, never supply the unobserved trial. */
export function predictMaterialOutcomes(memory: NeuralMemory, context: NeuralContext,
  alternatives?: readonly MaterialPattern[]): ReadonlyMap<string, number> | undefined {
  if (!memory.recent.some(sample => sample.material) && !memory.retained.some(sample => sample.material)) return
  const input = features(context), at = context.time
  const candidates = alternatives && new Set(alternatives.map(materialPracticeKey))
  let units: number[] | undefined
  const estimates = new Map<number, number>()
  const evidence = new Map<string, { weight: number; total: number }>()
  const add = (sample: NeuralEpisode, horizon: number, strength: number) => {
    const age = ageOf(sample, at)
    if (!sample.material || !accessible(age, horizon)) return
    const pattern = materialPattern(sample.kind, sample.material, sample.otherMaterial)
    if (!pattern) return
    const key = materialPracticeKey(pattern)
    if (candidates && !candidates.has(key)) return
    const observed = features(sample.context), distance = featureDistance(input, observed)
    const influence = strength * (1 - age / horizon) / (1 + 3 * distance) ** 2
    if (influence <= 0) return
    let reward = sample.reward
    if (distance > 0 && reward !== 0) {
      const row = kinds.indexOf(sample.kind) * outputStride
      let estimate = estimates.get(row)
      if (estimate === undefined) {
        estimate = output(memory, units ??= activate(memory, input), row)
        estimates.set(row, estimate)
      }
      const compared = output(memory, activate(memory, observed), row)
      reward = clamp(reward + clamp(estimate - compared, Math.min(0.2, Math.abs(reward))))
    }
    const previous = evidence.get(key)
    if (previous) { previous.weight += influence; previous.total += influence * reward }
    else evidence.set(key, { weight: influence, total: influence * reward })
  }
  for (const sample of memory.recent) add(sample, memoryWindows(sample.illuminated).short, 1)
  for (const sample of memory.retained) {
    if (!sample.material) continue
    const age = ageOf(sample, at)
    const duplicate = age >= 0 && age < memoryWindows(sample.illuminated).short && memory.recent.some(recent =>
      recent.illuminated === sample.illuminated && recent.context.time === sample.context.time &&
      recent.reward === sample.reward && sameSubject(recent, sample) &&
      distanceSquared(features(recent.context), sample.context) === 0)
    if (!duplicate) add(sample, memoryWindows(sample.illuminated).medium, 0.35)
  }
  if (!evidence.size) return
  return new Map([...evidence].map(([key, { weight, total }]) => [key, total / Math.max(weight, 1)]))
}

// A caller may pass a richer perception object. Keep only the six measured features and their date.
function copyContext({ time, hunger, energy, thirst, wetness, temperature, canopyCover }: NeuralContext): NeuralContext {
  const context: NeuralContext = { time, hunger, energy, thirst }
  if (wetness !== undefined) context.wetness = wetness
  if (temperature !== undefined) context.temperature = temperature
  if (canopyCover !== undefined) context.canopyCover = canopyCover
  return context
}

const copyEpisode = ({ kind, reward, context, position, material, otherMaterial, illuminated, reviewedAt }: NeuralEpisode): NeuralEpisode => ({
  kind, reward, ...(illuminated && { illuminated }), ...(reviewedAt !== undefined && { reviewedAt }), context: copyContext(context), ...(position && { position: { x: position.x, y: position.y } }),
  ...(material && { material }), ...(otherMaterial && { otherMaterial }),
})

export function cloneNeuralMemory(memory: NeuralMemory): NeuralMemory {
  return { ...memory, recent: memory.recent.map(copyEpisode), retained: memory.retained.map(copyEpisode),
    inputWeights: memory.inputWeights.slice(), outputWeights: memory.outputWeights.slice() }
}

/** Insert chronologically, including a sleep observation settled after another encounter. */
function insertEpisode(list: NeuralEpisode[], sample: NeuralEpisode, limit: number): void {
  const next = list.findIndex(prior => prior.context.time > sample.context.time)
  if (next < 0) list.push(sample)
  else list.splice(next, 0, sample)
  if (list.length > limit) list.shift()
}

export function trainNeuralMemory(previous: NeuralMemory | undefined, context: NeuralContext, experience: Experience, illuminated = false): NeuralMemory {
  const memory = previous ? cloneNeuralMemory(previous) : emptyMemory()
  const pattern = experience.action === 'manipulate' && materialPattern(experience.kind, experience.material, experience.otherMaterial)
  const sample: NeuralEpisode = { ...(illuminated && { illuminated: true }), context: copyContext(context), kind: experience.kind, reward: survivalReward(experience),
    position: { x: experience.position.x, y: experience.position.y },
    ...(pattern && { material: pattern.material, ...(pattern.otherMaterial && { otherMaterial: pattern.otherMaterial }) }) }
  if (!isNeuralContext(context) || !Number.isFinite(sample.reward)) return memory
  while (memory.outputWeights.length < kinds.length * outputStride) memory.outputWeights.push(0)
  const now = Math.max(context.time, memory.recent.at(-1)?.context.time ?? 0, memory.retained.at(-1)?.context.time ?? 0)
  memory.recent = memory.recent.filter(item => ageOf(item, now) <= memoryWindows(item.illuminated).short)
  memory.retained = memory.retained.filter(item => ageOf(item, now) <= memoryWindows(item.illuminated).medium)
  // Sleep has its own budget. A second of physical recovery must not trigger an extra rehearsal.
  if (experience.action !== 'rest' && memory.retained.length) updateWeights(memory, memory.retained[memory.learned % memory.retained.length], 0.065)
  updateWeights(memory, sample, illuminated ? 0.27 : 0.18)
  memory.learned = Math.min(Number.MAX_SAFE_INTEGER, memory.learned + 1)
  if (ageOf(sample, now) <= memoryWindows(illuminated).short) insertEpisode(memory.recent, sample, shortLimit)
  if (ageOf(sample, now) <= memoryWindows(illuminated).medium) {
    // Keep distinct situations and outcomes instead of filling the replay set with identical meals.
    const input = features(context)
    const equivalent = memory.retained.findIndex(item => sameSubject(item, sample) &&
      Math.abs(item.reward - sample.reward) < 0.12 && distanceSquared(input, item.context) < 0.3)
    if (equivalent < 0 || memory.retained[equivalent].context.time <= sample.context.time) {
      if (equivalent >= 0) memory.retained.splice(equivalent, 1)
      insertEpisode(memory.retained, copyEpisode(sample), mediumLimit)
    }
  }
  return memory
}

export function neuralMemoryCounts(memory: NeuralMemory | undefined, at: number): { short: number; medium: number; long: number } {
  const count = (list: NeuralEpisode[] | undefined, horizon: 'short' | 'medium') =>
    list?.reduce((n, item) => n + Number(accessible(ageOf(item, at), memoryWindows(item.illuminated)[horizon])), 0) ?? 0
  return { short: count(memory?.recent, 'short'), medium: count(memory?.retained, 'medium'),
    long: memory?.learned ?? 0 }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function between(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function isNeuralContext(value: unknown, at = Infinity): value is NeuralContext {
  return record(value) && between(value.time, 0, at) && between(value.hunger, 0, 100) &&
    between(value.energy, 0, 100) && between(value.thirst, 0, 100) &&
    (value.wetness === undefined || between(value.wetness, 0, 100)) &&
    (value.temperature === undefined || between(value.temperature, -100, 100)) &&
    (value.canopyCover === undefined || between(value.canopyCover, 0, 1))
}

function weights(value: unknown, size: number): boolean {
  if (!Array.isArray(value) || value.length !== size) return false
  for (let i = 0; i < size; i++) if (!between(value[i], -weightLimit, weightLimit)) return false
  return true
}

function episodes(value: unknown, limit: number, at: number, allowIlluminated: boolean, inside?: (point: Position) => boolean, retained = false): boolean {
  if (!Array.isArray(value) || value.length > limit) return false
  let last = 0
  for (const item of value as unknown[]) {
    if (!record(item) || !kinds.some(kind => kind === item.kind) || !isNeuralContext(item.context, at) ||
      (item.illuminated !== undefined && (!allowIlluminated || item.illuminated !== true)) ||
      item.context.time < last || !between(item.reward, -1, 1)) return false
    if (item.reviewedAt !== undefined && (!retained || item.kind === 'rest' ||
        !between(item.reviewedAt, item.context.time, Math.min(at, item.context.time + memoryWindows(!!item.illuminated).medium)))) return false
    if ((item.material !== undefined || item.otherMaterial !== undefined) &&
        !materialPattern(item.kind, item.material, item.otherMaterial)) return false
    const point = item.position
    if (point !== undefined && (!record(point) || !between(point.x, 0, Infinity) || !between(point.y, 0, Infinity) ||
      (inside && !inside({ x: point.x, y: point.y })))) return false
    last = item.context.time
  }
  return true
}

export function isNeuralMemory(value: unknown, at = Infinity, inside?: (point: Position) => boolean, allowIlluminated = true): value is NeuralMemory {
  return record(value) && value.version === 1 && between(value.learned, 0, Number.MAX_SAFE_INTEGER) &&
    Number.isInteger(value.learned) && episodes(value.recent, Math.min(shortLimit, value.learned), at, allowIlluminated, inside) &&
    episodes(value.retained, Math.min(mediumLimit, value.learned), at, allowIlluminated, inside, true) && weights(value.inputWeights, hidden * inputStride) &&
    (weights(value.outputWeights, kinds.length * outputStride) || [initialKinds, materialKinds, thermalKinds, mealKinds].some(legacy =>
      weights(value.outputWeights, legacy.length * outputStride) &&
      [...value.recent as NeuralEpisode[], ...value.retained as NeuralEpisode[]].every(sample => legacy.some(kind => kind === sample.kind))))
}

// A review may improve the fitted value for a context. It may never change the sample itself.
export function longTermEstimate(memory: NeuralMemory, sample: NeuralEpisode): number {
  return output(memory, activate(memory, features(sample.context)), kinds.indexOf(sample.kind) * outputStride)
}

export function eligibleEpisode(memory: NeuralMemory, since: number, now: number): number {
  let index = -1, best = 0.015
  const samples = memory.retained
  for (let i = samples.length - 1; i >= 0; i--) {
    const sample = samples[i], age = ageOf(sample, now)
    const limit = memoryWindows(sample.illuminated).medium
    if (sample.kind === 'rest' || sample.reviewedAt !== undefined || sample.context.time >= since ||
        !accessible(age, limit)) continue
    // An outcome superseded by a contrary result under similar conditions is not reinforced.
    const input = features(sample.context)
    if (samples.some((other, j) => j > i && sameSubject(other, sample) &&
        sample.reward * other.reward < 0 && distanceSquared(input, other.context) < 0.3)) continue
    const surprise = Math.abs(sample.reward - longTermEstimate(memory, sample))
    const priority = surprise * (1 - 0.5 * age / limit)
    if (priority > best) { best = priority; index = i }
  }
  return index
}

/** Weaker than a real trial. The caller supplies a private copy and only takes back the weights. */
export function reactivateEpisode(memory: NeuralMemory, index: number): void {
  const sample = memory.retained[index]
  if (sample && sample.kind !== 'rest' && sample.reviewedAt === undefined) updateWeights(memory, sample, 0.085)
}

export function validWeightsOf(next: NeuralMemory, original: NeuralMemory): boolean {
  return weights(next.inputWeights, original.inputWeights.length) && weights(next.outputWeights, original.outputWeights.length)
}

export function isNeuralKind(value: unknown): value is NeuralKind {
  return kinds.some(kind => kind === value)
}
