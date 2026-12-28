import type { WorkEffect, WorkOutcome, WorkRefusal } from '../workResult'
import type { AgentDecision, AgentPerception, HideMotive, PerceivedEntity } from './AgentBrain'
import type { Human } from '../../types/simulation'
import type { MaterialAction } from '../../types/materials'
import type { ActionOutcome } from '../actionOutcome'
import { materialNames } from '../materials'
import { sleepThreshold } from '../vitals'

const subjects: Record<PerceivedEntity['kind'], string> = {
  berry_safe: 'les baies ambrées', berry_toxic: 'les baies pourpres',
  human: 'cette personne', predator: 'cet animal', prey: 'cet animal',
  fresh_water: 'ce point d’eau', salt_water: 'ce point d’eau',
}

const attempts: Record<PerceivedEntity['kind'], string> = {
  berry_safe: 'Je vais goûter une baie ambrée.', berry_toxic: 'Je vais goûter une baie pourpre.',
  human: 'Je vais à la rencontre de cette personne.', predator: 'Je vais observer cet animal de près.',
  prey: 'Je vais essayer d’attraper cet animal.',
  fresh_water: 'Je vais boire ici.', salt_water: 'Je vais boire ici.',
}

const materialThoughts: Record<MaterialAction['gesture'], string> = {
  take: 'Je vais essayer de ramasser cet objet.',
  drop: 'Je vais poser cet objet ici.',
  detach: 'Je vais essayer de détacher un morceau de ce que je touche.',
  rub: 'Je vais frotter ces deux surfaces l’une contre l’autre.',
  join: 'Je vais essayer de faire tenir ces deux pièces ensemble.',
  wear: 'Je vais essayer de porter cette peau sur les épaules.',
}

export function hideMotiveNote(human: Human, purpose?: HideMotive | 'shelter'): string {
  if (purpose === 'imitation') return human.materialKnowledge?.some(entry => entry.gesture === 'wear' &&
    entry.material === 'hide' && entry.source === 'observation') ? ' Essaie le geste vu chez un autre habitant.' : ''
  if (purpose === 'warmthTrial') return ' A froid et essaie de voir si cette peau peut le réchauffer.'
  if (purpose !== 'warmth') return ''
  if (human.illuminatedAtAge !== undefined) return ' S’appuie sur le savoir reçu par illumination pour se couvrir.'
  return human.hideWarmth?.confidence && human.hideWarmth.value > 0 ? ' Se rappelle avoir eu moins froid en se couvrant.' : ''
}

/** A player-facing interpretation of the actual intent. It teaches the agent nothing. */
export function describeThought(view: AgentPerception, decision: AgentDecision, plannedThought?: string): string {
  const purpose = 'purpose' in decision ? decision.purpose : undefined
  const witnessed = purpose === 'imitation' && view.materialKnowledge?.some(entry => entry.gesture === 'wear' &&
    entry.material === 'hide' && entry.source === 'observation')
  const motive = witnessed ? 'J’ai vu quelqu’un se couvrir avec une peau. ' :
    purpose === 'warmthTrial' && (view.thermalLoad ?? 0) < 0 ? 'J’ai froid. Je veux voir si cette peau peut me réchauffer. ' :
      purpose === 'warmth' && view.illuminated ? 'L’illumination m’a appris qu’une peau pouvait atténuer mon froid. ' :
        purpose === 'warmth' && view.hideWarmth?.confidence && view.hideWarmth.value > 0 ? 'Je me rappelle avoir eu moins froid en portant une peau. ' : ''
  switch (decision?.type) {
    case 'workTree': return decision.job === 'fell' ? 'Je reprends la coupe de cet arbre.' :
      'Je débite le tronc tombé pour pouvoir en transporter le bois.'
    case 'speak': return 'Je vais adresser quelques mots à cette personne.'
    case 'buildHut': return 'Je vais apporter cette matière au chantier de la cabane.'
    case 'craftImplement': return 'Je vais travailler cette pièce pour en faire un outil.'
    case 'huntPredator': return 'Je vais tenter de chasser le prédateur qui menace cet endroit.'
    case 'canoe': return 'Je m’occupe de la pirogue et de ma traversée.'
    case 'setHearthPiece': return 'Je vais placer cette pièce au foyer.'
    case 'court': return view.courtship?.invited ? 'Je vais répondre à son geste et me rapprocher.' : 'J’ai envie de me rapprocher de cette personne.'
    case 'followHint': return 'J’ai envie de vérifier l’endroit que cette silhouette a indiqué.'
    case 'manipulate':
      if (decision.purpose === 'warmth' || decision.purpose === 'warmthTrial' || decision.purpose === 'imitation') {
        return motive + materialThoughts[decision.action.gesture]
      }
      if (decision.purpose === 'shelter') {
        if (view.illuminated && plannedThought) return plannedThought.slice(0, 240)
        const gesture = materialThoughts[decision.action.gesture]
        if (view.shelter?.source === 'revelation') return `L’illumination m’a appris comment me mettre à couvert. ${gesture}`
        if (view.shelter?.source === 'experience') return `Mon assemblage m’a déjà protégé des précipitations. ${gesture}`
        return gesture
      }
      if (plannedThought && (decision.action === view.implement?.preparation ||
          (view.illuminated && (decision.action.gesture === 'take' || decision.action.gesture === 'rub' || decision.action.gesture === 'join')))) return plannedThought.slice(0, 240)
      return materialThoughts[decision.action.gesture]
    case 'placeVentilatedWood': return 'Je vais essayer de poser le bois là où je respirais mieux.'
    case 'cutMeat': return 'Je vais essayer de prélever un morceau sur cette dépouille.'
    case 'placeByFire': return 'Je vais poser ce morceau près des flammes.'
    case 'eatMeat': {
      const piece = view.meals?.portions.find(p => p.id === decision.targetId)
      return piece ? `Je vais goûter ce morceau de viande ${piece.stage === 'cooked' ? 'cuite' : 'crue'}.`
        : 'Je cherche le morceau de viande que je voulais goûter.'
    }
    case 'move': {
      if (decision.reason === 'examineMaterial' && decision.materialSite) {
        const material = materialNames[decision.materialSite.kind]
        return decision.materialSite.recalled ? `Je retourne voir la matière que j’ai repérée ici (${material}).` :
          `Je me rapproche pour examiner ce que j’aperçois (${material}).`
      }
      if (decision.reason === 'followPrint') return view.senses?.trailValue && view.senses.trailValue > 0
        ? 'Des marques comme celles-ci m’ont déjà mené vers un animal. Je vais suivre leur direction.'
        : 'Ces marques vont dans cette direction. Je vais voir où elles mènent.'
      if (decision.reason === 'seekClearAir') return view.senses?.air?.recalled ? 'J’ai du mal à respirer. Je retourne là où cela s’était calmé.' :
        'La fumée me gêne. Je vais essayer le côté où l’air est plus clair.'
      if (decision.reason === 'seekRefuge') return view.senses?.refuge?.revealed ? 'Je vais essayer de garder ce foyer entre le loup et moi.' : 'Le loup approche. Je retourne près du foyer où j’en ai vu un hésiter.'
      if (decision.reason === 'seekWoodSite') return 'J’emporte le bois vers l’endroit où je respirais mieux.'
      if (decision.reason === 'seekMeal') return 'J’ai faim. Je me dirige vers le morceau de viande que je vois.'
      if (decision.reason === 'seekCookingFire') return 'Je vais approcher ce morceau des flammes.'
      if (decision.reason === 'seekHide') return decision.purpose ?
        `${motive}Je vais vers la peau que j’aperçois.` : 'Je vais examiner la peau que j’aperçois.'
      const discomfort = (view.thermalLoad ?? 0) < 0 ? 'froid' : 'chaud'
      if (decision.reason === 'anticipateExposure') return 'D’après ce que je vois ici, mon corps sera moins exposé dans cette direction.'
      if (decision.reason === 'thermalRecall') return `J’ai ${discomfort}. Je retourne vers un endroit où je me sentais mieux.`
      if (decision.reason === 'thermalAvoid') return `J’ai ${discomfort}. Ici, cette sensation s’est aggravée. Je vais essayer ailleurs.`
      if (decision.reason === 'startled') return 'Cet endroit me fait encore peur. Je vais prendre mes distances.'
      if (decision.reason === 'regroup') return 'Je me rapproche d’une personne en qui j’ai confiance en m’éloignant du danger.'
      if (decision.reason === 'recall' && decision.recalledResource) {
        if (decision.recalledResource === 'prey') return 'J’ai faim. Je retourne là où j’ai vu du gibier pour voir s’il y en a encore.'
        if (decision.recalledResource === 'meat') return 'Je me souviens avoir vu de la viande ici. Je vais vérifier son état.'
        const water = decision.recalledResource === 'fresh_water' || decision.recalledResource === 'salt_water'
        return water ? 'J’ai soif. Je retourne vérifier le point d’eau que j’ai aperçu.' :
          'J’ai faim. Je retourne voir si les baies que j’ai aperçues sont encore là.'
      }
      if (decision.reason === 'recall') return 'Je retourne vers un lieu dont je me souviens.'
      if (decision.reason === 'explore') {
        const intention = plannedThought ?? 'Je vais voir ce qu’il y a par là.'
        return (decision.recalledPassage ? 'J’ai déjà essayé l’autre passage. ' + intention : intention).slice(0, 240)
      }
      const target = view.nearby.find(entity => entity.id === decision.targetId)
      if (decision.reason === 'avoid' && decision.escapeTrial === 'continue') {
        return 'Je maintiens mieux l’écart par ici. Je garde cette direction.'
      }
      if (decision.reason === 'avoid' && decision.escapeTrial === 'try') {
        return 'Je n’arrive pas à distancer cet animal. Je tente une autre direction.'
      }
      if (decision.reason === 'avoid' && target?.impact) return 'Cet animal a brisé ma protection. Je prends mes distances.'
      if (decision.reason === 'avoid') return target ? `Je prends mes distances avec ${subjects[target.kind]}.`
        : 'Je m’éloigne de cet endroit qui m’inquiète.'
      if (!view.illuminated && decision.reason === 'approach' && (view.thirst ?? 0) >= 46 &&
          (target?.kind === 'fresh_water' || target?.kind === 'salt_water')) return 'J’ai soif. Je m’approche de ce point d’eau.'
      return target ? `Je me dirige vers ${subjects[target.kind]}.` : plannedThought?.slice(0, 240) ?? 'Je vais dans cette direction.'
    }
    case 'interact': {
      const target = view.nearby.find(entity => entity.id === decision.targetId)
      if (!target) return 'Je cherche ce que je voulais examiner.'
      const equipment = target.kind === 'prey' ? view.implement?.huntingLabel : undefined
      const attempt = equipment ? `Je vais essayer d’attraper cet animal avec ce que je tiens (${equipment}).` : attempts[target.kind]
      const learned = target.kind === 'salt_water' || target.kind === 'fresh_water'
        ? view.waterKnowledge?.[target.kind] : view.knowledge[target.kind]
      if (!view.illuminated && (view.thirst ?? 0) >= 60 && (target.kind === 'fresh_water' || target.kind === 'salt_water') &&
          !learned?.confidence) return 'J’ai soif. Je vais essayer de boire ici.'
      if (learned && learned.value > 0) {
        if (view.hunger >= 60 && learned.hungerRelief) return `J’ai faim. ${attempt}`
        if ((view.thirst ?? 0) >= 60 && learned.thirstRelief) return `J’ai soif. ${attempt}`
        if (view.energy <= 40 && learned.energyRelief) return `Je manque d’énergie. ${attempt}`
        if (view.health <= 40 && learned.healthRelief) return `Je me sens mal. ${attempt}`
      }
      return attempt
    }
    case 'defend': {
      const equipment = view.implement?.heldId === decision.objectId ? view.implement?.defenseLabel : undefined
      return equipment ? `Cet animal est tout près. Je vais essayer de me défendre avec ce que je tiens (${equipment}).`
        : 'Cet animal est tout près. Je vais essayer de me défendre.'
    }
    case 'warnPeer': return decision.predatorId ? 'Je vais signaler le loup que je vois à cette personne.' : 'Je vais montrer à cette personne où la morsure a eu lieu.'
    case 'rally': return 'Je vais essayer un geste commun avec les autres.'
    case 'sleep': return (view.sleepDebt ?? 0) >= sleepThreshold.start ? 'Je manque de sommeil. Je vais dormir ici.' :
      view.energy < 40 ? 'Je manque d’énergie. Je vais dormir.' : 'Je vais essayer de dormir ici.'
    case 'weave': return 'Je vais essayer de tresser ces fibres.'
    case 'makeGuard': return 'Je vais essayer de façonner cette écorce.'
    case 'takeHide': return decision.purpose ?
      `${motive}Je vais essayer de prélever cette peau pour la porter.` : 'Je vais essayer de prendre cette peau.'
    case 'storeBerry': return 'Je vais mettre une baie dans mon panier.'
    case 'eatStored': return view.basket?.berry ? 'Je vais goûter la baie que j’ai gardée.' : 'Je cherche si j’ai de quoi manger.'
    case 'discardStored': return 'Je vais vider mon panier.'
    case 'idle': return decision.reason === 'guardHearth' ? (view.senses?.refuge?.revealed ? 'Je surveille le loup près du foyer.' : 'Le loup est proche. Je vais rester près du feu où j’en ai vu un hésiter.') : decision.reason === 'mealCooking' ? 'Je vais attendre près du morceau qui chauffe.'
      : decision.reason === 'thermalRelief'
      ? 'Je vais rester ici un moment pour voir si mon corps récupère.'
      : 'Je reste ici pour le moment.'
    default: return 'J’hésite.'
  }
}

const refusalMessages: Record<WorkRefusal, string> = {
  unavailable: 'Je ne peux plus faire ce geste ici.',
  outOfReach: 'C’est trop loin pour ce geste.',
  notHeld: 'Je n’ai pas ce qu’il me faut en main.',
  incompatible: 'Cette pièce ne convient pas à cette étape.',
  unsafe: 'Je ne peux pas travailler ici en sécurité.',
  occupied: 'La place est déjà occupée.',
  exhausted: 'Il me manque de l’énergie.',
  complete: 'Cette étape est déjà terminée.',
  blocked: 'Le passage est bloqué.',
  capacity: 'Je n’ai plus assez de place.',
}

const workMessages: Record<WorkEffect, string> = {
  frameAdded: 'La charpente a avancé.', coverAdded: 'La couverture a avancé.', hutReady: 'La cabane est terminée.',
  treeCut: 'L’entaille a progressé.', treeFelled: 'L’arbre est tombé.', billetSplit: 'J’ai débité du bois.',
  equipped: 'J’ai façonné et équipé l’outil.', hearthWood: 'Le bois est posé au foyer.', hearthStone: 'La pierre est posée au foyer.',
  portionCut: 'J’ai prélevé une portion.', placedByFire: 'J’ai déposé la viande près du feu.',
  woodVentilated: 'J’ai posé le bois à l’endroit mieux ventilé.',
  hullWood: 'J’ai ajouté du bois à la coque.', hullFiber: 'J’ai ajouté des fibres à la coque.',
  hullShaped: 'La coque a pris forme.', hullReady: 'La pirogue est prête.', embarked: 'Je suis à bord.',
  paddling: 'Je pagaie.', paddled: 'J’ai avancé sur l’eau.', paddleInterrupted: 'J’ai avancé, puis le passage s’est fermé.',
  landed: 'J’ai rejoint la rive.', waiting: 'Je reste sur place.',
  basketMade: 'Le panier est prêt.', guardMade: 'J’ai mis le brassard.', hideWorn: 'Je porte la peau.',
  unsuccessful: 'J’ai dépensé de l’énergie sans réussir le geste.',
  stored: 'La baie est dans le panier.', discarded: 'J’ai vidé mon panier.',
}

function describeWork(result: WorkOutcome): string {
  if (result.state === 'refused') return refusalMessages[result.reason]
  const message = workMessages[result.effect]
  if (result.massKg !== undefined) return message + ' (' + Math.round(result.massKg * 1000) + ' g)'
  if (result.progress !== undefined && result.progress < 1) return message + ' (' + Math.floor(result.progress * 100) + ' %)'
  return message
}

/** Describe only effects already measured by the resolver. */
export function describeActionOutcome(outcome: Readonly<ActionOutcome> | undefined): string | undefined {
  if (!outcome) return
  if (outcome.kind === 'work') return describeWork(outcome)
  if (outcome.kind === 'move') {
    if (outcome.state === 'blocked') return outcome.distance > 0 ? 'J’ai avancé, puis le passage s’est bloqué.' : 'Le passage est bloqué.'
    if (outcome.state === 'refused') return 'Je n’ai pas pu prendre ce chemin.'
    if (outcome.state === 'arrived') return 'J’ai atteint le point visé par ce déplacement.'
    return
  }
  if (outcome.kind === 'manipulate') {
    if (!outcome.effect) return 'Je n’ai pas pu effectuer ce geste.'
    return outcome.effect.success ? undefined : 'J’ai essayé. Rien n’a changé dans la matière.'
  }
  const effect = outcome.consumption
  if (!effect) return outcome.state === 'refused' ? 'Je n’ai pas pu effectuer ce geste.' : undefined
  const drank = effect.source === 'fresh_water' || effect.source === 'salt_water'
  const consequences: string[] = []
  if (effect.deltaHunger < 0) consequences.push('ma faim a diminué')
  if (effect.deltaThirst < 0) consequences.push('ma soif a diminué')
  if (effect.deltaThirst > 0) consequences.push('ma soif a augmenté')
  if (effect.deltaEnergy > 0) consequences.push('j’ai repris des forces')
  if (effect.deltaHealth < 0) consequences.push('j’ai perdu de la santé')
  const effectText = consequences.join(', ')
  return `J’ai ${drank ? 'bu' : 'mangé'}.${effectText ? ` ${effectText[0].toLocaleUpperCase('fr-FR')}${effectText.slice(1)}.` : ''}`
}

export function withActionFeedback(thought: string, outcome?: string): string {
  if (!outcome) return thought.slice(0, 240)
  const available = 239 - outcome.length
  const start = thought.length > available ? `${thought.slice(0, available - 1).trimEnd()}…` : thought
  return `${start} ${outcome}`
}
