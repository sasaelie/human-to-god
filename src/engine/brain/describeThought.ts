import type { AgentDecision, AgentPerception, PerceivedEntity } from './AgentBrain'
import type { MaterialAction } from '../../types/materials'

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

/** A player-facing interpretation of the actual intent. It teaches the agent nothing. */
export function describeThought(view: AgentPerception, decision: AgentDecision): string {
  switch (decision?.type) {
    case 'followHint': return 'J’ai envie de vérifier l’endroit que cette silhouette a indiqué.'
    case 'manipulate': return materialThoughts[decision.action.gesture]
    case 'move': {
      if (decision.reason === 'startled') return 'Cet endroit me fait encore peur. Je vais prendre mes distances.'
      if (decision.reason === 'regroup') return 'Je me rapproche d’une personne en qui j’ai confiance en m’éloignant du danger.'
      if (decision.reason === 'recall') return 'Je retourne vers un lieu dont je me souviens.'
      if (decision.reason === 'explore') return 'Je vais voir ce qu’il y a par là.'
      const target = view.nearby.find(entity => entity.id === decision.targetId)
      if (decision.reason === 'avoid') return target ? `Je prends mes distances avec ${subjects[target.kind]}.`
        : 'Je m’éloigne de cet endroit qui m’inquiète.'
      return target ? `Je me dirige vers ${subjects[target.kind]}.` : 'Je vais dans cette direction.'
    }
    case 'interact': {
      const target = view.nearby.find(entity => entity.id === decision.targetId)
      if (!target) return 'Je cherche ce que je voulais examiner.'
      const attempt = attempts[target.kind]
      if ((target.kind === 'salt_water' || target.kind === 'fresh_water') && (view.thirst ?? 0) >= 60) {
        return `J’ai soif. ${attempt}`
      }
      if ((target.kind === 'berry_safe' || target.kind === 'berry_toxic' || target.kind === 'prey') && view.hunger >= 60) {
        return `J’ai faim. ${attempt}`
      }
      return attempt
    }
    case 'warnPeer': return 'Je vais montrer à cette personne où la morsure a eu lieu.'
    case 'rally': return 'Je vais essayer un geste commun avec les autres.'
    case 'sleep': return view.energy < 40 ? 'Je manque d’énergie. Je vais dormir.' : 'Je vais essayer de dormir ici.'
    case 'weave': return 'Je vais essayer de tresser ces fibres.'
    case 'makeGuard': return 'Je vais essayer de façonner cette écorce.'
    case 'takeHide': return 'Je vais essayer de prendre cette peau.'
    case 'storeBerry': return 'Je vais mettre une baie dans mon panier.'
    case 'eatStored': return 'Je vais goûter la baie que j’ai gardée.'
    case 'discardStored': return 'Je vais vider mon panier.'
    case 'idle': return 'Je reste ici pour le moment.'
    default: return 'J’hésite.'
  }
}
