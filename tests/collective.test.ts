import { alternativeRetreat, recordRetreat } from '../src/engine/brain/retreat'
import { WILDLIFE } from '../src/engine/constants'
import { travelClock } from '../src/engine/bodyMotion'
import { validSensoryMemory } from '../src/types/sensoryMemory'
import { describeThought } from '../src/engine/brain/describeThought'
import { readyToMeet } from '../src/engine/humanCourtship'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentBrain, Experience } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { observeWolfBites, resolveJointDisplays } from '../src/engine/collective'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial } from '../src/engine/materials'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { applyDecision, learnFromBites, perceive } from '../src/engine/systems/interactionSystem'
import { updateWildlife } from '../src/engine/systems/wildlifeSystem'
import type { Human, Tile, World } from '../src/types/simulation'

const local = new LocalLearningBrain()
const high = () => 0.99
const low = () => 0.01

function clearing(): World {
  const size = 22
  return {
    width: size, height: size, seed: 1, randomState: 127, elapsedSeconds: 0, humans: [], resources: [], nextHumanId: 1,
    animals: [{ id: 'wolf', kind: 'predator', species: 'wolf', x: 9.5, y: 8.5, hunger: 90 }],
    tiles: Array.from({ length: size * size }, (): Tile => ({ biome: 'grass', elevation: 0.3, island: 'main' })),
    islands: [{ id: 'main', name: 'Clairière', x: 11, y: 11 }], maxGeneration: 1,
  }
}

function resident(world: World, name: string, x: number, y = 8.5): Human {
  const human = createFounder(`human-${world.nextHumanId++}`, name, { x, y }, () => 0.6)
  human.dna.sociability = 1
  human.energy = 100
  world.humans.push(human)
  return human
}

function bite(world: World, brain: AgentBrain = local) {
  const bites = updateWildlife(world, 0.05, low)
  learnFromBites(world, bites, brain)
  observeWolfBites(world, bites, brain)
  return bites
}

test('seuls les témoins éveillés qui voient la victime et le loup apprennent des dégâts réellement subis', () => {
  const world = clearing()
  const victim = resident(world, 'Ayla', 9.7)
  const witness = resident(world, 'Jo', 7.5)
  const asleep = resident(world, 'Tao', 7.5, 9.5)
  asleep.activity = 'sleeping'
  const far = resident(world, 'Lia', 19.5)
  const across = resident(world, 'Kael', 12.5)
  for (let y = 0; y < world.height; y++) world.tiles[y * world.width + 11] = { island: null, biome: 'deep_water', elevation: -1 }
  const seen: Experience[] = []
  const recorder: AgentBrain = {
    decide: () => ({ type: 'idle' }),
    learn(previous, experience) { seen.push(experience); return local.learn(previous, experience) },
  }
  assert.equal(bite(world, recorder)[0].damage, 25)
  assert.equal(victim.health, 75)
  const observation = seen.find(sample => sample.action === 'witnessBite')
  assert.ok(observation?.action === 'witnessBite')
  assert.equal(observation.observedDamage, 25)
  assert.equal(observation.deltaHealth, 0)
  assert.equal(witness.health, 100)
  assert.ok(witness.knowledge.predator.value < 0 && witness.knowledge.predator.confidence > 0)
  assert.ok(witness.knowledge.predator.confidence < victim.knowledge.predator.confidence)
  for (const other of [asleep, far]) assert.equal(other.knowledge.predator.confidence, 0)
  assert.ok(across.knowledge.predator.confidence > 0, 'la rive opposée peut voir la morsure')
  assert.ok(witness.logs.some(line => line.includes(victim.name)))
  // Give an unbitten, isolated person the same sensory input with or without the observed experience.
  world.humans = [witness]
  const experienced = perceive(world, witness)
  const ignore = { ...experienced, cooperation: undefined, spatialMemory: [], knowledge: {
    ...experienced.knowledge, predator: { value: 0, confidence: 0 },
  } }
  const before = local.decide(ignore, high), after = local.decide(experienced, high)
  assert.ok(before.type === 'move' && before.direction.x > 0)
  assert.ok(after.type === 'move' && after.direction.x < 0)
})

test('une interception n’est pas une preuve de blessure pour les voisins', () => {
  const world = clearing()
  const victim = resident(world, 'Ayla', 9.7)
  const witness = resident(world, 'Jo', 7.5)
  victim.barkGuard = true
  const hits = bite(world)
  assert.equal(hits[0].intercepted, true)
  assert.equal(hits[0].damage, 0)
  assert.equal(witness.cooperation, undefined)
  assert.equal(witness.knowledge.predator.confidence, 0)
})

test('perdre sa protection signale un contact avec cet individu, sans inventer de blessure ni de savoir sur son espèce', () => {
  for (const gear of ['barkGuard', 'hide'] as const) {
    const world = clearing()
    const person = resident(world, 'Ayo', 10)
    if (gear === 'hide') person.hide = 'rabbit'
    else person.barkGuard = true
    const wolf = world.animals[0]
    const other = { ...wolf, id: 'autre', x: 10.3, y: 9.1 }
    assert.ok(readyToMeet(world, person))
    person.nextDecisionAt = 0.9
    const [hit] = bite(world)
    assert.ok(hit.intercepted)
    assert.equal(person[gear], undefined)
    assert.equal(person.health, 100)
    assert.equal(person.healthHistory, undefined)
    assert.deepEqual(person.knowledge.predator, { value: 0, confidence: 0 })
    assert.equal(person.cooperation?.sighting, undefined)
    assert.equal(person.nextDecisionAt, 0)
    world.animals.push(other)
    const view = perceive(world, person)
    const strength = view.nearby.find(v => v.id === wolf.id)?.impact
    assert.ok(strength && strength > 0)
    assert.equal(view.nearby.find(v => v.id === other.id)?.impact, undefined)
    assert.equal(readyToMeet(world, person), false)
    const move = local.decide(view, high)
    assert.ok(move.type === 'move' && move.reason === 'avoid' && move.targetId === wolf.id && move.direction.x > 0)
    assert.match(describeThought(view, move), /protection/)
    world.animals = [other]
    assert.equal(readyToMeet(world, person), true)
    assert.ok(perceive(world, person).nearby.every(v => !v.impact))
    world.animals = [wolf]
    world.elapsedSeconds = 2
    const replay = structuredClone(world)
    const less = perceive(replay, replay.humans[0]).nearby.find(v => v.id === wolf.id)?.impact
    assert.ok(less && less < strength)
    world.elapsedSeconds = 10
    assert.ok(readyToMeet(world, person))
    assert.ok(perceive(world, person).nearby.every(v => !v.impact))
  }
})

test('la fuite après un choc intercepté est évaluée même avant la première blessure', () => {
  const world = clearing(), wolf = world.animals[0]
  const person = resident(world, 'Ayo', 10)
  person.barkGuard = true
  assert.ok(bite(world)[0].intercepted)
  for (let i = 0; i < 2; i++) {
    const view = perceive(world, person)
    const move = local.decide(view, high)
    assert.ok(move.type === 'move' && move.reason === 'avoid' && move.targetId === wolf.id)
    recordRetreat(person, view, move)
    assert.equal(person.retreat?.id, wolf.id)
    // Both move equally far and the pursuer stays within biting distance.
    person.x++
    wolf.x++
    world.elapsedSeconds++
  }
  const view = perceive(world, person)
  assert.equal(view.retreat?.failures, 2)
  const alternative = local.decide(view, high)
  assert.ok(alternative.type === 'move' && alternative.targetId === wolf.id &&
    alternative.escapeTrial === 'try' && Math.abs(alternative.direction.y) > 0.1)
  assert.deepEqual(person.knowledge.predator, { value: 0, confidence: 0 })
  assert.equal(person.health, 100)
  assert.equal(person.cooperation?.sighting, undefined)
})

test('le repli et la défense restent liés au bon individu quand deux animaux approchent', () => {
  const world = clearing(), wolf = world.animals[0]
  const person = resident(world, 'Ayo', 10)
  person.hide = 'rabbit'
  assert.ok(bite(world)[0].intercepted)
  const other = { ...wolf, id: 'autre', x: person.x, y: person.y + 0.1 }
  world.animals.unshift(other)
  const view = perceive(world, person)
  const direction = { x: 1, y: 0 }
  const defense = local.decide({ ...view, implement: { heldId: 'outil', familiarity: 1 } }, low)
  assert.ok(defense.type === 'defend' && defense.targetId === wolf.id)
  recordRetreat(person, view, { type: 'move', reason: 'seekRefuge', direction })
  assert.equal(person.retreat?.id, wolf.id)
  recordRetreat(person, view, { type: 'move', reason: 'avoid', direction, targetId: other.id })
  assert.equal(person.retreat, undefined)
  world.elapsedSeconds += 9
  recordRetreat(person, perceive(world, person), { type: 'move', reason: 'avoid', direction, targetId: wolf.id })
  assert.equal(person.retreat, undefined)
})

test('le souvenir du dernier choc reste borné, daté et propre à celui qui l’a subi', () => {
  const world = clearing()
  const person = resident(world, 'Ayo', 10)
  const other = resident(world, 'Ima', 6)
  person.barkGuard = true
  person.hide = 'rabbit'
  assert.ok(bite(world)[0].intercepted)
  world.animals[0].id = 'autre'
  const motion = world.animals[0].motion
  assert.ok(motion)
  motion.biteCooldown = 0
  world.elapsedSeconds = 3
  assert.ok(bite(world)[0].hideIntercepted)
  assert.deepEqual(person.sensoryMemory?.impact, { actorId: 'autre', at: 3 })
  assert.equal(other.sensoryMemory?.impact, undefined)
  assert.ok(validSensoryMemory(person.sensoryMemory, 3, () => true))
  for (const impact of [{ actorId: '', at: 3 }, { actorId: 'x', at: 3.1 }, { actorId: 'x', at: NaN }, true]) {
    assert.ok(!validSensoryMemory({ impact }, 3, () => true))
  }
})

test('une alerte choisie devient un lien de confiance après confirmation locale et oriente un repli vers son auteur', () => {
  const world = clearing()
  const victim = resident(world, 'Ayla', 9.7)
  const scout = resident(world, 'Jo', 6.5)
  const listener = resident(world, 'Tao', 1.6)
  bite(world)
  assert.equal(structuredClone(listener).cooperation, undefined, 'hors de vue de la première morsure')
  victim.x = 20
  const warn = local.decide(perceive(world, scout), low)
  assert.deepEqual(warn, { type: 'warnPeer', targetId: listener.id })
  applyDecision(world, scout, warn, local, low)
  assert.equal(listener.cooperation?.warning?.fromId, scout.id)
  assert.equal(listener.cooperation?.ties, undefined)
  assert.equal(listener.knowledge.predator.confidence, 0)
  assert.ok(listener.spatialMemory.some(memory => memory.kind === 'danger'))

  victim.x = 9.7
  listener.x = 8
  scout.x = 5
  scout.y = 11
  world.elapsedSeconds = 3.1
  const motion = world.animals[0].motion
  assert.ok(motion)
  motion.biteCooldown = 0
  bite(world)
  const social = structuredClone(listener).cooperation
  assert.ok(social?.warning?.confirmed)
  assert.equal(social.ties?.[0].id, scout.id)
  assert.ok((social.ties?.[0].trust ?? 0) > 0)
  const follow = local.decide(perceive(world, listener), high)
  assert.ok(follow.type === 'move' && follow.reason === 'regroup' && follow.targetId === scout.id && follow.direction.x < 0)
})

function groupTrial(count: number, physicalDraw: number) {
  const world = clearing()
  const actors = Array.from({ length: count }, (_, n) => resident(world, `Membre ${n + 1}`, 7.5, 8.5 + n * 0.2))
  const spectator = resident(world, 'Témoin', 6.5)
  const before = { x: world.animals[0].x, y: world.animals[0].y }
  applyDecision(world, actors[0], { type: 'rally', targetId: 'wolf' }, local, high)
  for (const actor of actors.slice(1)) {
    applyDecision(world, actor, { type: 'rally', targetId: 'wolf', leaderId: actors[0].id }, local, high)
  }
  resolveJointDisplays(world, local, () => physicalDraw)
  return { world, actors, spectator, before }
}

test('le nombre de participants volontaires change le résultat physique et le choix ultérieur au même tirage', () => {
  const solo = groupTrial(1, 0)
  assert.equal(solo.world.animals[0].x, solo.before.x)
  assert.equal(solo.actors[0].cooperation?.displayKnowledge, undefined)
  const pair = groupTrial(2, 0.62), trio = groupTrial(3, 0.62)
  assert.equal(pair.world.animals[0].x, pair.before.x)
  assert.ok(trio.world.animals[0].x > trio.before.x + 1)
  for (const person of trio.actors) {
    assert.equal(person.energy, 98)
    assert.ok((person.cooperation?.displayKnowledge?.value ?? 0) > 0)
    assert.ok((person.cooperation?.ties ?? []).every(tie => tie.id !== trio.spectator.id))
  }
  assert.equal(trio.spectator.energy, 100)
  assert.equal(trio.spectator.cooperation, undefined)
  assert.ok((pair.actors[0].cooperation?.displayKnowledge?.value ?? 0) < 0)
  const actor = pair.actors[0]
  pair.world.elapsedSeconds = 9
  actor.knowledge.predator = { value: -0.8, confidence: 0.8 }
  const failed = perceive(pair.world, actor)
  const succeeded = { ...failed, cooperation: { ...failed.cooperation, displayKnowledge: trio.actors[0].cooperation?.displayKnowledge } }
  assert.notEqual(local.decide(failed, () => 0.35).type, 'rally')
  assert.deepEqual(local.decide(succeeded, () => 0.35), { type: 'rally', targetId: 'wolf' })
})

test('le moteur résout les engagements après les décisions et un loup bloqué ne produit aucun faux succès', () => {
  const world = clearing()
  world.animals[0].x = 9.99
  for (let y = 0; y < world.height; y++) world.tiles[10 + y * world.width] = { island: null, biome: 'deep_water', elevation: -1 }
  const a = resident(world, 'A', 7.5)
  const b = resident(world, 'B', 7.5, 8.7)
  const observer = resident(world, 'C', 7, 9)
  const brain: AgentBrain = {
    decide: view => view.id === observer.id ? { type: 'idle' } : view.id === a.id ? { type: 'rally', targetId: 'wolf' } :
      { type: 'rally', targetId: 'wolf', leaderId: a.id },
    learn: (previous, experience) => local.learn(previous, experience),
  }
  new SimulationEngine(world, brain).advance(0.05)
  for (const actor of [a, b]) assert.ok((actor.cooperation?.displayKnowledge?.value ?? 0) < 0)
  assert.equal(observer.cooperation, undefined)
  assert.ok(world.animals[0].x < 10)
})

test('le choix du meneur dépend de l’issue passée ; une morsure ultérieure corrige sa réputation', () => {
  const { world, actors } = groupTrial(3, 0)
  const [initiator, follower, rival] = actors
  assert.equal(initiator.cooperation?.lastFollow, undefined)
  assert.equal(follower.cooperation?.lastFollow?.leaderId, initiator.id)
  assert.ok(follower.logs.some(line => line.includes(`A suivi ${initiator.name}`)))
  assert.equal(follower.cooperation?.ties?.some(tie => tie.id === rival.id), false)
  const wolf = world.animals[0]
  world.elapsedSeconds = 7
  wolf.x = 9.5
  wolf.y = 8.5
  // The unproven candidate stands closer than the one the follower saw succeed.
  rival.x = follower.x
  rival.y = follower.y + 0.02
  applyDecision(world, rival, { type: 'rally', targetId: wolf.id }, local, high)
  applyDecision(world, initiator, { type: 'rally', targetId: wolf.id }, local, high)
  resolveJointDisplays(world, local, low)
  assert.equal(wolf.x, 9.5, 'deux initiateurs sans volontaire ne forment pas un groupe')
  const view = perceive(world, follower)
  const experienced = { ...view, cooperation: { ...view.cooperation, displayKnowledge: undefined } }
  const novice = { ...experienced, cooperation: { ...experienced.cooperation, ties: [] } }
  assert.notEqual(local.decide(novice, () => 0.44).type, 'rally')
  const choice = local.decide(experienced, () => 0.44)
  assert.deepEqual(choice, { type: 'rally', targetId: wolf.id, leaderId: initiator.id })
  applyDecision(world, follower, choice, local, high)
  resolveJointDisplays(world, local, low)
  const trust = follower.cooperation?.ties?.find(tie => tie.id === initiator.id)?.trust ?? 0
  assert.ok(trust > 0)
  assert.equal(rival.cooperation?.lastFollow?.at, 0, 'le proposant indépendant n’a pas suivi cette fois')
  world.elapsedSeconds = 8
  wolf.x = follower.x
  wolf.y = follower.y
  assert.equal(bite(world)[0].humanId, follower.id)
  assert.equal(follower.cooperation?.lastFollow?.hurt, true)
  assert.ok((follower.cooperation?.ties?.find(tie => tie.id === initiator.id)?.trust ?? 0) < trust)
})

test('des fondateurs ignorants découvrent un geste commun par le moteur normal et nomment leur initiateur', () => {
  const world = clearing()
  world.randomState = 1
  world.animals[0].x = 10
  world.animals[0].y = 11
  world.objects = []
  for (let i = 0; i < 6; i++) {
    const position = { x: 10 - (i % 3) * 1.3, y: 11 + Math.floor(i / 3) * 1.3 }
    const person = createFounder(`human-${world.nextHumanId++}`, `H${i}`, position, () => 0.65)
    Object.assign(person.dna, { sociability: 0.95, curiosity: 0.85, caution: 0.35 })
    person.reproductionCooldown = 100
    assert.equal(person.knowledge.predator.confidence, 0)
    assert.equal(person.cooperation, undefined)
    world.humans.push(person)
  }
  const engine = new SimulationEngine(world)
  const successfulFollower = (person: Human) => person.cooperation?.lastFollow &&
    (person.cooperation?.displayKnowledge?.value ?? 0) > 0
  for (let i = 0; i < 24 && !world.humans.some(successfulFollower); i++) engine.advance(1)
  const follower = world.humans.find(successfulFollower)
  assert.ok(follower)
  const leader = world.humans.find(person => person.id === follower.cooperation?.lastFollow?.leaderId)
  assert.ok(leader)
  assert.ok(world.journal?.some(entry => entry.message.includes('a vu un loup mordre')))
  assert.ok(world.journal?.some(entry => entry.humanId === follower.id && entry.message.includes(`a suivi ${leader.name} et vu le loup reculer`)))
  assert.ok(follower.cooperation?.ties?.some(tie => tie.id === leader.id && tie.trust > 0))
})

test('un témoin réserve son alerte à quelqu’un qui n’a pas déjà vu la même morsure avec lui', () => {
  const w = clearing()
  const victim = resident(w, 'Jo', 9.7)
  const scout = resident(w, 'Ima', 6.5)
  const witness = resident(w, 'Ido', 6.3)
  const outside = resident(w, 'Awa', 1.6)
  bite(w)
  assert.ok(scout.cooperation?.witnesses?.includes(victim.id))
  assert.ok(scout.cooperation?.witnesses?.includes(witness.id))
  const alert = local.decide(perceive(w, scout), low)
  assert.deepEqual(alert, { type: 'warnPeer', targetId: outside.id })
  applyDecision(w, scout, { type: 'warnPeer', targetId: witness.id }, local, low)
  assert.equal(witness.cooperation?.warning, undefined)
  applyDecision(w, scout, alert, local, low)
  assert.equal(outside.cooperation?.warning?.fromId, scout.id)
  assert.equal(outside.cooperation?.witnesses, undefined)
  assert.equal(outside.knowledge.predator.confidence, 0)
})

test('la victime vue hors de portée de voix reste identifiée quand elle se rapproche, même dans une foule', () => {
  for (const crowd of [0, 10]) {
    const world = clearing()
    const scout = resident(world, 'Jo', 3.1)
    for (let i = 0; i < crowd; i++) resident(world, 'Témoin ' + i, 5, 7 + 0.3 * i)
    const victim = resident(world, 'Lia', 9.7)
    const stranger = resident(world, 'Tao', 1)
    bite(world)
    const witnesses = scout.cooperation?.witnesses
    assert.ok(witnesses && witnesses.includes(victim.id))
    assert.ok(witnesses.length <= 8)
    victim.x = 8.5
    world.elapsedSeconds = 1
    applyDecision(world, scout, { type: 'warnPeer', targetId: victim.id }, local, low)
    assert.equal(victim.cooperation?.warning, undefined)
    if (!crowd) {
      const alert = local.decide(perceive(world, scout), low)
      assert.deepEqual(alert, { type: 'warnPeer', targetId: stranger.id })
    }
  }
})

test('avoir vu une ancienne morsure ne donne aucun crédit rétroactif à une alerte reçue plus tard', () => {
  const world = clearing()
  const victim = resident(world, 'Lia', 9.7)
  const left = resident(world, 'Jo', 4)
  const right = resident(world, 'Tao', 15)
  bite(world)
  assert.ok(right.cooperation?.sighting)
  assert.ok(!left.cooperation?.witnesses?.includes(right.id))
  world.elapsedSeconds = 1
  right.x = 8
  applyDecision(world, left, { type: 'warnPeer', targetId: right.id }, local, low)
  assert.ok(right.cooperation.warning)
  const before = structuredClone(right.cooperation)
  assert.equal(before.warning?.confirmed, undefined)
  assert.equal(before.ties, undefined)
  world.elapsedSeconds = 3.1
  const motion = world.animals[0].motion
  assert.ok(motion)
  motion.biteCooldown = 0
  victim.x = 9.6
  bite(world)
  assert.ok(right.cooperation.warning.confirmed)
  assert.equal(right.cooperation.ties?.[0]?.id, left.id)
})

test('le témoin apprend la position et l’instant du contact pendant la marche, avant la fin du pas', () => {
  const world = clearing()
  const victim = resident(world, 'Lia', 9.7)
  const leaving = resident(world, 'Jo', 2.64)
  const arriving = resident(world, 'Tao', 2.74)
  const paths = new Map([
    [leaving, { from: { x: 2.74, y: 8.5 }, to: { x: 2.64, y: 8.5 }, clock: travelClock(0.05) }],
    [arriving, { from: { x: 2.64, y: 8.5 }, to: { x: 2.74, y: 8.5 }, clock: travelClock(0.05) }],
  ])
  const wolf = world.animals[0]
  const contact = { predatorId: wolf.id, humanId: victim.id, at: 0.01, damage: 25,
    predatorPosition: { x: 9.54, y: 8.5 }, victimPosition: { x: 9.69, y: 8.5 } }
  observeWolfBites(world, [contact], local, undefined, paths)
  assert.equal(arriving.cooperation, undefined)
  assert.equal(leaving.cooperation?.sighting?.at, contact.at)
  assert.equal(leaving.cooperation?.sighting?.x, contact.predatorPosition.x)
  assert.ok(world.journal?.some(e => e.humanId === leaving.id && e.at === contact.at))
})

test('après deux fuites sans gagner de distance, tenter une autre direction reste lié au poursuivant observé', () => {
  for (const illuminated of [false, true]) {
    const w = clearing(), wolf = w.animals[0]
    const h = resident(w, 'Malo', 12.5)
    h.knowledge.predator = { value: -1, confidence: 1 }
    if (illuminated) h.illuminatedAtAge = h.age
    for (let i = 0; i < 2; i++) {
      const v = perceive(w, h)
      recordRetreat(h, v, { type: 'move', reason: 'avoid', direction: { x: 1, y: 0 }, targetId: wolf.id })
      wolf.x += 1.2
      h.x += 1
      w.elapsedSeconds++
    }
    const v = perceive(w, h)
    assert.equal(v.retreat?.failures, 2)
    const d = local.decide(v, high)
    assert.ok(d.type === 'move' && d.reason === 'avoid' && d.direction.x > 0 && Math.abs(d.direction.y) > 0.1)
    assert.equal(d.targetId, wolf.id)
    recordRetreat(h, v, d)
    w.elapsedSeconds++
    wolf.x -= 2
    assert.equal(perceive(w, h).retreat?.failures, 0)
    wolf.id = 'autre-loup'
    assert.equal(perceive(w, h).retreat, undefined)
    wolf.id = 'wolf'
    w.elapsedSeconds += 4
    assert.equal(perceive(w, h).retreat, undefined)
  }
})

test('la fuite se juge d’abord au contact réel, même si la distance a augmenté', () => {
  for (const illuminated of [false, true]) {
    const w = clearing(), wolf = w.animals[0]
    const h = resident(w, 'Iman', wolf.x + WILDLIFE.contactRange - 0.1)
    if (illuminated) h.illuminatedAtAge = h.age
    h.knowledge.predator = { value: -1, confidence: 1 }
    const flee = { type: 'move', reason: 'avoid', direction: { x: 1, y: 0 }, targetId: wolf.id } as const
    recordRetreat(h, perceive(w, h), flee)
    w.elapsedSeconds++
    h.x += 1
    wolf.x += 0.91
    const within = perceive(w, h)
    assert.ok(within.nearby.find(o => o.id === wolf.id)?.inReach)
    assert.ok(within.retreat && within.retreat.gain > 0.05)
    assert.equal(within.retreat.failures, 1)
    recordRetreat(h, within, flee)
    w.elapsedSeconds++
    h.x += 1
    wolf.x += 0.98
    const beyond = perceive(w, h)
    assert.equal(beyond.nearby.find(o => o.id === wolf.id)?.inReach, false)
    assert.ok(beyond.retreat && beyond.retreat.gain < 0.05)
    assert.equal(beyond.retreat.failures, 0)
  }
})

test('une fuite inefficace peut justifier une défense avec un outil présent, sans révéler le danger à un novice', () => {
  const w = clearing(), h = resident(w, 'Ida', 10)
  const wolf = w.animals[0]
  const move = { type: 'move', reason: 'avoid', direction: { x: 1, y: 0 }, targetId: wolf.id } as const
  recordRetreat(h, perceive(w, h), move)
  assert.equal(h.retreat, undefined)
  const gear = { heldId: 'outil', familiarity: 0.7 }
  h.knowledge.predator = { value: -1, confidence: 1 }
  const v = perceive(w, h)
  const before = local.decide({ ...v, implement: gear }, high)
  assert.equal(before.type, 'move')
  recordRetreat(h, v, move)
  w.elapsedSeconds++
  const after = perceive(w, h)
  assert.equal(local.decide({ ...after, implement: gear }, high).type, 'defend')
  assert.notEqual(local.decide(after, high).type, 'defend')
})

test('se défendre après une fuite ratée exige de reconnaître, de saisir puis de porter un objet utilisable', () => {
  for (const illuminated of [false, true]) {
    const w = clearing(), h = resident(w, 'Ida', 10)
    const wolf = w.animals[0]
    h.knowledge.predator = { value: -1, confidence: 1 }
    depositMaterial(w, 'branch', h)
    assert.equal(perceive(w, h).implement?.defensivePickup, undefined)
    if (illuminated) h.illuminatedAtAge = h.age
    else h.implementMemory = [{ parts: ['branch'], trials: 2, value: 1 }]
    for (let i = 0; i < 2; i++) {
      recordRetreat(h, perceive(w, h), { type: 'move', reason: 'avoid', direction: { x: 1, y: 0 }, targetId: wolf.id })
      w.elapsedSeconds++
    }
    const v = perceive(w, h)
    const d = local.decide(v, high)
    assert.ok(d.type === 'manipulate' && d.action.gesture === 'take')
    recordRetreat(h, v, d)
    applyDecision(w, h, d, local, high)
    w.elapsedSeconds++
    const defense = local.decide(perceive(w, h), high)
    assert.ok(defense.type === 'defend' && defense.objectId === d.action.targetId)
  }
})

test('un détour qui ralentit le rapprochement du poursuivant reste utilisable au pas suivant', () => {
  for (const illuminated of [false, true]) {
    const w = clearing(), wolf = w.animals[0], h = resident(w, 'Nia', wolf.x + 5)
    if (illuminated) h.illuminatedAtAge = h.age
    h.knowledge.predator = { value: -1, confidence: 1 }
    for (let i = 0; i < 2; i++) {
      recordRetreat(h, perceive(w, h), { type: 'move', reason: 'avoid', targetId: wolf.id, direction: { x: 1, y: 0 } })
      h.x += 1
      wolf.x += 1.65
      w.elapsedSeconds++
    }
    const before = perceive(w, h)
    const probe = local.decide(before, high)
    assert.ok(probe.type === 'move' && probe.reason === 'avoid' && Math.abs(probe.direction.y) > 0.1)
    recordRetreat(h, before, probe)
    // The wolf was closing at 0.65 cells/s. The new path buys time, but the
    // distance is still shrinking. It should not be excluded just for testing it.
    h.x += probe.direction.x
    h.y += probe.direction.y
    wolf.x = h.x - 3.6
    wolf.y = h.y
    w.elapsedSeconds++
    const after = perceive(w, h)
    assert.equal(after.retreat?.failures, 3)
    const next = local.decide(after, high)
    assert.ok(next.type === 'move' && next.reason === 'avoid')
    assert.ok(next.direction.x * probe.direction.x + next.direction.y * probe.direction.y > 0.99)
    assert.equal(next.escapeTrial, 'continue')
    const blocked = { ...after, walkableDirections: [{ x: 1, y: 0 }] }
    assert.equal(alternativeRetreat(blocked, wolf.id), undefined)
    // An interrupted move lost 0.1 cell in 0.1 s. The same loss in one
    // second above was an improvement. Compare actual rates, not samples.
    w.elapsedSeconds -= 0.9
    const interrupted = perceive(w, h)
    assert.equal(alternativeRetreat(interrupted, wolf.id), undefined)
    w.elapsedSeconds += 0.9

    // A poorer trial must not force another one on the next three decisions.
    wolf.x = h.x - 2.8
    for (let i = 0; i < 3; i++) {
      const current = perceive(w, h)
      assert.equal(alternativeRetreat(current, wolf.id), undefined)
      const move = local.decide(current, high)
      assert.ok(move.type === 'move' && move.reason === 'avoid' && !move.escapeTrial)
      recordRetreat(h, current, move)
      h.x += 0.25
      wolf.x += 0.35
      w.elapsedSeconds++
    }
    const last = perceive(w, h)
    recordRetreat(h, last, { type: 'move', reason: 'avoid', targetId: wolf.id, direction: { x: 1, y: 0 } })
    w.elapsedSeconds++
    const trapped = perceive(w, h)
    assert.ok(trapped.retreat?.stalled)
    assert.equal(alternativeRetreat(trapped, wolf.id)?.escapeTrial, 'try')
  }
})
