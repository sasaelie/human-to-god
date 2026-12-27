import type { ProjectOffer, ProjectQuestion } from '../engine/illumination/projectObservation'
import type { Pursuit } from '../engine/illumination/mind'
export type { ProjectScores } from '../engine/illumination/strategy'

const goals: Record<Pursuit, string> = {
  workshop: 'Make a tool', hut: 'Build a hut', canoe: 'Build a canoe', conversation: 'Talk to a neighbour',
  courtship: 'Meet a partner', exploration: 'Explore nearby', survey: 'Explore for resources',
  shelter: 'Prepare shelter', experiment: 'Try a material',
}

export const projectLabel: Record<Pursuit, string> = {
  workshop: 'Outillage', hut: 'Cabane', canoe: 'Pirogue', conversation: 'Discussion',
  courtship: 'Rencontre', exploration: 'Exploration', survey: 'Prospection', shelter: 'Abri', experiment: 'Essai de matière',
}

function describe(option: ProjectOffer): string {
  const time = option.seconds === undefined ? '' : ', ' + Math.ceil(option.seconds) + 's'
  const risk = option.riskSeconds ? ', danger ' + Math.ceil(option.riskSeconds) + 's' : ''
  const discovery = option.novelty ? ', ' + Math.round(option.novelty) + ' new cells' : ''
  return goals[option.pursuit] + (option.action === 'move' ? ' (walk)' : '') + time + risk + discovery
}

/** One option and its owner's experience with that goal. No slot label or local verdict. */
export function relevanceText(q: ProjectQuestion, option: ProjectOffer): string {
  const memory = q.memories?.find(entry => entry.pursuit === option.pursuit)
  let recall = 'No record.'
  if (memory) {
    const trend = memory.value > 0 ? 'positive' : memory.value < 0 ? 'negative' : 'neutral'
    recall = memory.attempts + (memory.attempts === 1 ? ' try.' : ' tries.') +
      ' Last: ' + memory.last + '. Overall ' + trend + '.' + (memory.reviewed ? ' Reviewed in sleep.' : '')
  }
  const feeling = q.thermal <= -18 ? 'Cold' : q.thermal >= 18 ? 'Hot' : 'Mild'
  return '<|im_start|>system\nYou survive on an island.<|im_end|>\n<|im_start|>user\n' +
    feeling + '. Health ' + q.health + ', energy ' + q.energy + ', hunger ' + q.hunger + ', thirst ' + q.thirst +
    '. Food ' + q.food + ', water ' + q.water + '.\nGoal: ' + describe(option) + '. ' + recall +
    '\nHow is this survival plan? Answer Good or Bad.<|im_end|>\n<|im_start|>assistant\nVerdict:'
}

/** Two-token softmax. This is relative language-model support, not a probability of success. */
export function projectUtility(good: number, bad: number): number | null {
  if (!Number.isFinite(good) || !Number.isFinite(bad)) return null
  return 1 / (1 + Math.exp(bad - good))
}

/** Use the official chat template. No identity, names, world, player text or local answer. */
export function questionText(q: ProjectQuestion, reverse: boolean): string {
  const [a, b] = q.options
  return '<|im_start|>system\nChoose the better survival project. Reply A or B.<|im_end|>\n<|im_start|>user\n' +
    'Health ' + q.health + ', energy ' + q.energy + ', hunger ' + q.hunger + ', thirst ' + q.thirst +
    ', cold(-)/heat(+) ' + q.thermal + '. Food ' + q.food + ', water ' + q.water + '.\n' +
    'A. ' + describe(reverse ? b : a) + '\nB. ' + describe(reverse ? a : b) +
    '<|im_end|>\n<|im_start|>assistant\n'
}

export type Vote = 0 | 1 | null

export function rank(a: number, b: number): Vote {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null
  return a > b ? 0 : 1
}

export function consistent(first: Vote, reversed: Vote): Vote {
  if (first === null || reversed === null || first === reversed) return null
  return first
}
