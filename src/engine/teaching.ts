import type { Human, Knowledge, PracticalKind } from '../types/simulation'
import { readKnowledge, writeKnowledge, type LearningKind } from './brain/waterKnowledge'

const practicalFields = {
  rest: 'restKnowledge',
  basket: 'craftKnowledge',
  barkGuard: 'guardKnowledge',
  hide: 'hideKnowledge',
} as const satisfies Record<PracticalKind, keyof Human>

export const practicalKinds = Object.keys(practicalFields) as readonly PracticalKind[]
export type TeachingKind = Exclude<LearningKind, 'human'> | PracticalKind

export const teachingCatalog = {
  berry_safe: { name: 'Baies ambrées', lesson: 'les baies ambre sont comestibles', value: 1 },
  berry_toxic: { name: 'Baies pourpres', lesson: 'les baies pourpres sont toxiques', value: -1 },
  prey: { name: 'Proies', lesson: 'les proies peuvent nourrir les humains', value: 1 },
  predator: { name: 'Loups', lesson: 'les loups sont dangereux', value: -1 },
  fresh_water: { name: 'Eau douce', lesson: 'boire de l’eau douce apaise la soif', value: 1 },
  salt_water: { name: 'Eau salée', lesson: 'boire de l’eau de mer aggrave la soif', value: -1 },
  rest: { name: 'Repos', lesson: 'dormir permet de reprendre des forces', value: 1 },
  basket: { name: 'Vannerie', lesson: 'des fibres tressées forment un panier pour transporter une baie', value: 1 },
  barkGuard: { name: 'Travail de l’écorce', lesson: 'porter un brassard d’écorce peut protéger d’une morsure de loup', value: 1 },
  hide: { name: 'Usage des peaux', lesson: 'porter la peau d’un animal mort peut protéger d’une morsure', value: 1 },
} as const satisfies Record<TeachingKind, { name: string; lesson: string; value: -1 | 1 }>

export const teachingKinds = Object.keys(teachingCatalog) as readonly TeachingKind[]
const unknown = Object.freeze({ value: 0, confidence: 0 })

function isPractical(kind: TeachingKind): kind is PracticalKind {
  return Object.hasOwn(practicalFields, kind)
}

export function readTeachingKnowledge(human: Human, kind: TeachingKind): Readonly<Knowledge> {
  return isPractical(kind) ? human[practicalFields[kind]] ?? unknown : readKnowledge(human, kind)
}

export function revealKnowledge(human: Human, kind: TeachingKind): void {
  const entry = { value: teachingCatalog[kind].value, confidence: 1 }
  if (isPractical(kind)) human[practicalFields[kind]] = entry
  else writeKnowledge(human, kind, entry)
}

/** Semantic knowledge is given explicitly. No location, neural episode or personal trial is invented. */
export function illuminateKnowledge(human: Human): void {
  for (const kind of teachingKinds) {
    const insight = { ...readTeachingKnowledge(human, kind), value: teachingCatalog[kind].value, confidence: 1 }
    if (kind === 'basket' || kind === 'barkGuard') insight.fluency = 1
    if (isPractical(kind)) human[practicalFields[kind]] = insight
    else writeKnowledge(human, kind, insight)
  }
  human.knowledge.human = { ...human.knowledge.human, confidence: 1 }
  human.belief = { confidence: 1, source: 'revelation' }
  if (human.exploration || human.resourceSightings?.length) {
    const mind = human.illuminationMind ??= {}
    if (human.exploration) {
      if (human.exploration.terrain.length) mind.terrain ??= human.exploration.terrain
      if (human.exploration.visits.length) {
        mind.visited ??= human.exploration.visits.slice(-16).map(({ x, y }) => ({ x, y }))
      }
    }
    const landmarks = mind.landmarks ??= []
    for (const site of human.resourceSightings ?? []) {
      if (site.checkedEmptyAt !== undefined || (site.kind !== 'fresh_water' && site.kind !== 'berry_safe')) continue
      const kind = site.kind === 'fresh_water' ? 'water' : 'food'
      if (landmarks.filter(place => place.kind === kind).length < 6) {
        landmarks.push({ kind, at: site.seenAt, x: site.x, y: site.y })
      }
    }
    delete human.exploration
    delete human.resourceSightings
  }
  human.illuminatedAtAge = human.age
}
