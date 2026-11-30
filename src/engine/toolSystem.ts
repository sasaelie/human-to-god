import type { BerryKind, Human, World } from '../types/simulation'
import type { CraftExperience, EntityExperience, ToolDecision } from './brain/AgentBrain'
import { logHuman } from './brain/cognitiveMemory'
import { isBurned } from './fireSystem'
import { recordIslandEvent } from './islandJournal'
import { eatBerryPortion, harvestBerry } from './systems/resourceSystem'

const weavingEffort = 6
const guardEffort = 8
const berryNames: Record<BerryKind, string> = { berry_safe: 'ambrée', berry_toxic: 'pourpre' }

export function hasForestMaterials(world: World, human: Human): boolean {
  const x = Math.floor(human.x), y = Math.floor(human.y)
  if (x < 0 || x >= world.width || y < 0 || y >= world.height) return false
  const cell = y * world.width + x
  const tile = world.tiles[cell]
  return tile?.biome === 'forest' && !tile.freshwater && !isBurned(world, cell)
}

function logTool(world: World, human: Human, phrase: string): void {
  logHuman(human, phrase.charAt(0).toUpperCase() + phrase.slice(1))
  recordIslandEvent(world, 'human', `${human.name} ${phrase}`, human.id)
}

/** An equipped guard is spent only after an attack actually reaches its owner. */
export function interceptBite(world: World, human: Human): boolean {
  if (!human.barkGuard) return false
  delete human.barkGuard
  logTool(world, human, 'a évité une morsure de loup grâce à son brassard d’écorce, qui s’est brisé.')
  return true
}

/** Recheck inventory, effort and the local environment when the brain's intent arrives. */
export function useTool(
  world: World, human: Human, decision: ToolDecision, random: () => number,
): CraftExperience | EntityExperience | undefined {
  if (human.health <= 0 || !world.humans.includes(human)) return
  const basket = human.basket
  if (decision.type === 'weave' || decision.type === 'makeGuard') {
    const weaving = decision.type === 'weave'
    const effort = weaving ? weavingEffort : guardEffort
    if ((weaving ? !!basket : human.barkGuard) || human.energy < effort || !hasForestMaterials(world, human)) return
    const technique = weaving ? human.craftKnowledge : human.guardKnowledge
    const mastery = technique ? Math.max(0, technique.value) * technique.confidence : 0
    const success = random() < 0.45 + 0.45 * mastery
    human.energy -= effort
    human.activity = 'acting'
    if (weaving) {
      if (success) human.basket = {}
      logTool(world, human, success ? 'a tressé un panier avec des fibres végétales.' :
        'a essayé de tresser des fibres, qui se sont défaites.')
    } else {
      if (success) human.barkGuard = true
      logTool(world, human, success ? 'a confectionné un brassard d’écorce.' :
        'a essayé de confectionner un brassard, mais l’écorce s’est fendue.')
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
  const health = human.health, hunger = human.hunger
  eatBerryPortion(human, portion)
  const deltaHealth = human.health - health, deltaHunger = human.hunger - hunger
  const effect = deltaHealth < 0 ? ' et a perdu de la santé' : deltaHunger < 0 ? ' et a apaisé sa faim' : ''
  logTool(world, human, `a mangé la baie ${berryNames[portion]} de son panier${effect}.`)
  return { action: 'tasteStored', kind: portion, position: { x: human.x, y: human.y }, deltaHealth, deltaHunger }
}
