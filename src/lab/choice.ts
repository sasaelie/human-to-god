import type { ProjectOffer, ProjectQuestion } from '../engine/illumination/projectObservation'
import type { Pursuit } from '../engine/illumination/mind'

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
