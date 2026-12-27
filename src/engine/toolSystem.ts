import { HIDE_EXTRACTION_ENERGY } from './constants'
import type { BerryKind, Human, PredatorSpecies, World } from '../types/simulation'
import type { CraftExperience, EntityExperience, ToolDecision } from './brain/AgentBrain'
import { logHuman } from './brain/cognitiveMemory'
import { observeWearingHide } from './brain/materialLearning'
import { hideMotiveNote } from './brain/describeThought'
import { animalNames } from './family'
import { recordIslandEvent } from './islandJournal'
import { hideWithinReach } from './remains'
import { breakBarkGuard, craftMaterialSources, equipNewHide, tearWornHide } from './materials'
import { eatBerryPortion, harvestBerry } from './systems/resourceSystem'

const weavingEffort = 6
const guardEffort = 8
const berryNames: Record<BerryKind, string> = { berry_safe: 'ambrée', berry_toxic: 'pourpre' }

function logTool(world: World, human: Human, phrase: string, at?: number): void {
  logHuman(human, phrase.charAt(0).toUpperCase() + phrase.slice(1))
  recordIslandEvent(world, 'human', `${human.name} ${phrase}`, human.id, at)
}

/** The outer bark guard takes the impact first; only the item actually struck is spent. */
export function interceptBite(world: World, human: Human, attacker: PredatorSpecies = 'wolf', at?: number): boolean {
  const name = animalNames[attacker].toLocaleLowerCase('fr-FR')
  if (human.barkGuard) {
    breakBarkGuard(world, human)
    logTool(world, human, `a évité une morsure de ${name} grâce à son brassard d’écorce, qui s’est brisé.`, at)
    return true
  }
  if (human.hide) {
    const species = human.hide
    tearWornHide(world, human)
    logTool(world, human, `a évité une morsure de ${name} grâce à sa peau de ${animalNames[species].toLocaleLowerCase('fr-FR')}, qui s’est déchirée.`, at)
    return true
  }
  return false
}

/** Recheck inventory, effort and the local environment when the brain's intent arrives. */
export function useTool(
  world: World, human: Human, decision: ToolDecision, random: () => number,
): CraftExperience | EntityExperience | undefined {
  if (human.health <= 0 || !world.humans.includes(human)) return
  const basket = human.basket
  if (decision.type === 'takeHide') {
    const effort = HIDE_EXTRACTION_ENERGY
    if (human.energy < effort || typeof decision.targetId !== 'string') return
    const body = hideWithinReach(world, human, decision.targetId)
    if (!body) return
    const technique = human.hideKnowledge
    const mastery = technique ? (technique.fluency ?? Math.max(0, technique.value)) * technique.confidence : 0
    const success = random() < 0.65 + 0.30 * mastery && Boolean(equipNewHide(world, human, body.species, body.sourceId))
    human.energy -= effort
    human.activity = 'acting'
    if (success) {
      body.hideTaken = true
      logTool(world, human, `a prélevé une peau de ${animalNames[body.species].toLocaleLowerCase('fr-FR')} et l’a passée sur ses épaules.${hideMotiveNote(human, decision.purpose)}`)
      observeWearingHide(world, human)
    } else {
      logTool(world, human, `a essayé de détacher une peau de ${animalNames[body.species].toLocaleLowerCase('fr-FR')}, sans y parvenir.`)
    }
    return { action: 'takeHide', kind: 'hide', position: { x: body.x, y: body.y },
      capacityGained: success ? 1 : 0, deltaEnergy: -effort, deltaHealth: 0, deltaHunger: 0 }
  }
  if (decision.type === 'weave' || decision.type === 'makeGuard') {
    const weaving = decision.type === 'weave'
    const effort = weaving ? weavingEffort : guardEffort
    if ((weaving ? !!basket : human.barkGuard) || human.energy < effort) return
    const source = craftMaterialSources(world, human)[weaving ? 'fiber' : 'branch']
    if (!source) return
    const technique = weaving ? human.craftKnowledge : human.guardKnowledge
    const mastery = technique ? (technique.fluency ?? Math.max(0, technique.value)) * technique.confidence : 0
    const success = random() < 0.45 + 0.45 * mastery
    human.energy -= effort
    human.activity = 'acting'
    if (success) source.location = { kind: 'carried', humanId: human.id, tool: weaving ? 'basket' : 'barkGuard' }
    if (weaving) {
      if (success) human.basket = {}
      logTool(world, human, success ? 'a tressé un panier avec des fibres végétales.' :
        'a essayé de tresser des fibres, qui se sont défaites.')
    } else {
      if (success) human.barkGuard = true
      logTool(world, human, success ? 'a confectionné un brassard d’écorce.' :
        'a essayé de façonner un brassard, sans parvenir à faire tenir l’écorce.')
    }
    return {
      action: decision.type, kind: weaving ? 'basket' : 'barkGuard', position: { x: human.x, y: human.y },
      capacityGained: success ? 1 : 0, deltaEnergy: -effort, deltaHealth: 0, deltaHunger: 0,
    }
  }

  if (!basket) return
  if (decision.type === 'storeBerry') {
    if (basket.berry !== undefined) return
    const portion = harvestBerry(world, human, decision.targetId)
    if (!portion) return
    basket.berry = portion
    human.activity = 'acting'
    logTool(world, human, `a mis une baie ${berryNames[portion]} dans son panier.`)
    return
  }

  const portion = basket.berry
  if (!portion) return
  delete basket.berry
  human.activity = 'acting'
  if (decision.type === 'discardStored') {
    logTool(world, human, `a jeté la baie ${berryNames[portion]} de son panier.`)
    return
  }
  const health = human.health, hunger = human.hunger, energy = human.energy
  eatBerryPortion(human, portion)
  const deltaHealth = human.health - health, deltaHunger = human.hunger - hunger
  const effect = deltaHealth < 0 ? ' et a perdu de la santé' : deltaHunger < 0 ? ' et a apaisé sa faim' : ''
  logTool(world, human, `a mangé la baie ${berryNames[portion]} de son panier${effect}.`)
  return { action: 'tasteStored', kind: portion, position: { x: human.x, y: human.y }, deltaHealth, deltaHunger, deltaEnergy: human.energy - energy }
}
