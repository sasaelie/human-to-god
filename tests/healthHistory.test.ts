import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { applyInjury, applyIntervalInjury, injuryBetween, injuryDuring, restoreHealth } from '../src/engine/bodyHealth'
import { recordIntention } from '../src/engine/illumination/mind'
import { considerPrayer, groundWord, revealFrench } from '../src/engine/language'
import { generateWorld } from '../src/engine/mapGenerator'
import { leaveRemains } from '../src/engine/remains'
import { perceive } from '../src/engine/systems/interactionSystem'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { isValidWorld } from '../src/storage/validateWorld'

test('les dégâts cumulés distinguent la cause dominante du dernier coup, qui ne dépasse pas le reste de santé', () => {
  const w = generateWorld(413), h = w.humans[0]
  applyInjury(h, 93.69, 'cold')
  applyInjury(h, 5.55, 'hunger')
  const last = applyInjury(h, 25, 'bite')
  assert.ok(Math.abs(last - 0.76) < 1e-8)
  assert.equal(applyInjury(h, 25, 'bite'), 0)
  assert.equal(restoreHealth(h, 50), 0)
  leaveRemains(w, h, 'des suites d’une morsure')
  w.humans.shift()
  const balance = w.familyArchive!.find(p => p.id === h.id)!.death!.healthHistory!
  assert.equal(balance.losses.bite, last)
  assert.equal(balance.finalLoss, last)
  assert.equal(balance.losses.cold, 93.69)
  assert.notStrictEqual(balance.losses, h.healthHistory!.losses)
  assert.ok(isValidWorld(JSON.parse(JSON.stringify(w))))
  balance.losses.bite = -1
  assert.ok(!isValidWorld(w))
})

test('doses simultanées, soin et fraction du dernier instant restent comptés une seule fois', () => {
  const w = generateWorld(32), h = w.humans[0]
  h.health = 12
  const doses = [injuryDuring('de froid', 2, 0, 10, 'cold'), injuryDuring('de faim', 1, 1, 10, 'hunger')]
  applyIntervalInjury(h, doses, injuryBetween(doses, h.health, 0, 2), 0)
  assert.equal(h.health, 7)
  restoreHealth(h, 2)
  const impact = injuryBetween(doses, h.health, 2, 10)
  assert.ok(Math.abs(impact.at - 5) < 1e-7)
  applyIntervalInjury(h, doses, impact, 2)
  assert.equal(h.health, 0)
  assert.equal(h.healthHistory!.healed, 2)
  assert.ok(Math.abs(h.healthHistory!.losses.cold! - 10) < 1e-7)
  assert.ok(Math.abs(h.healthHistory!.losses.hunger! - 4) < 1e-7)
})

test('le moteur relie les pertes réelles du corps à son bilan et à sa sauvegarde', () => {
  const w = generateWorld(379)
  const h = w.humans[0]
  Object.assign(h, { hunger: 100, thirst: 100, thermalLoad: -90, health: 47 })
  const g = new SimulationEngine(w)
  g.advance(0.5)
  const history = h.healthHistory!
  assert.ok(history.losses.cold! > 0 && history.losses.hunger! > 0 && history.losses.thirst! > 0)
  const sum = Object.values(history.losses).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(47 - h.health - sum) < 1e-9)
  assert.ok(isValidWorld(w))
})

test('la prière tient compte des dangers du corps et des mots réellement acquis', () => {
  const w = generateWorld(72), [h, other] = w.humans
  h.belief = { source: 'revelation', confidence: 1 }
  revealFrench(w, h)
  const say = (load: number) => {
    delete h.language!.prayer
    Object.assign(h, { thermalLoad: load, health: 50, hunger: 76, energy: 55 })
    considerPrayer(w, h)
    return w.humans[0].language?.prayer
  }
  assert.equal(say(-100)?.concept, 'cold')
  assert.equal(say(100)?.concept, 'heat')
  h.language!.words = h.language!.words.filter(entry => entry.concept !== 'cold')
  assert.equal(say(-100)?.concept, 'pain')
  h.language!.words = h.language!.words.filter(entry => entry.concept !== 'pain')
  assert.equal(say(-100), undefined)
  groundWord(w, other, { action: 'exposure', kind: 'coldExposure', position: other, deltaDiscomfort: 6, deltaHealth: 0, deltaHunger: 0 })
  const word = other.language!.words.find(term => term.concept === 'cold')
  assert.equal(word?.source, 'invented')
  assert.ok(!word?.playerWord)
  considerPrayer(w, other)
  assert.equal(other.language?.prayer, undefined)
})

test('seule une tâche engagée, suspendue puis réellement reprise est annoncée comme telle', () => {
  const w = generateWorld(432), h = w.humans[0]
  h.illuminatedAtAge = h.age
  const view = perceive(w, h)
  const work = { camp: { cell: 200 }, thought: 'Je rassemble le bois.' }
  const drink = { survival: { need: 'water' as const, since: 0 }, thought: 'Je vais boire.' }
  const step = (intention: typeof work | typeof drink) => {
    recordIntention(h, view, { type: 'idle' }, intention, '')
    return h.illuminationMind!.thought!
  }
  assert.equal(step(work), work.thought)
  assert.match(step(drink), /laisse de côté le foyer.*boire/)
  assert.equal(step(drink), drink.thought)
  assert.match(step(work), /reprends le foyer/)
  step(drink)
  assert.equal(step({ ...work, camp: { cell: 201 } }), work.thought)
})
