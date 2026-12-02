import { requestMeeting } from './courtshipFixture'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { transmitCulture } from '../src/engine/brain/cognitiveMemory'
import { TICK_SECONDS } from '../src/engine/constants'
import { generateWorld } from '../src/engine/mapGenerator'
import { SimulationEngine } from '../src/engine/SimulationEngine'
import { resolveHumanBirths, updatePhysiology } from '../src/engine/systems/physiologySystem'
import { MapEffects } from '../src/renderer/mapEffects'
import { drawRevelationHalo, humanUnit } from '../src/renderer/entityIllustration'
import type { WorldEvent } from '../src/types/simulation'

function community() {
  const world = generateWorld(42)
  const [witness, neighbour, distant] = world.humans
  Object.assign(neighbour, { x: witness.x, y: witness.y })
  Object.assign(distant, { x: witness.x + 15, y: witness.y })
  for (const human of world.humans) human.dna.sociability = 1
  return { world, witness, neighbour, distant, engine: new SimulationEngine(world) }
}

test('la révélation en pause fixe le savoir à 100 % et distingue la conviction personnelle de cette certitude', () => {
  const { world, witness, neighbour, engine } = community()
  engine.setSpeed(0)
  const seen: WorldEvent[] = []
  engine.subscribeEvents(event => seen.push(event))
  const before = structuredClone(neighbour)
  const reveal = () => engine.usePower({ power: 'teach', humanId: witness.id, kind: 'predator' })
  const result = reveal()
  assert.ok(result.ok)
  assert.deepEqual(witness.knowledge.predator, { value: -1, confidence: 1 })
  assert.deepEqual(witness.belief, { confidence: 0.8, source: 'revelation' })
  assert.ok(witness.logs.some(message => message.includes('présence divine')))
  assert.deepEqual(seen, [{ kind: 'teaching', humanId: witness.id, from: { x: witness.x, y: witness.y } }])
  assert.ok(reveal().ok)
  assert.equal(witness.belief.confidence, 0.8)
  assert.equal(engine.advance(10), 0)
  assert.deepEqual(neighbour, before)
  assert.equal(world.elapsedSeconds, 0)
})

test('une tentative sur une personne disparue ne produit ni savoir ni croyance ni halo de réussite', () => {
  const { world, witness, neighbour, engine } = community()
  engine.usePower({ power: 'smite', point: witness, radius: 0, targetId: witness.id })
  const before = structuredClone(world), effects: WorldEvent[] = []
  engine.subscribeEvents(event => effects.push(event))
  const result = engine.usePower({ power: 'teach', humanId: witness.id, kind: 'prey' })
  assert.equal(result.ok, false)
  assert.equal(result.event, undefined)
  assert.deepEqual(effects, [])
  assert.deepEqual(world, before)
  assert.equal(neighbour.belief, undefined)
})

test('un témoignage doit être entendu et s’atténue à chaque relais, sans augmenter par répétition', () => {
  const { world, witness, neighbour, distant, engine } = community()
  const events: WorldEvent[] = []
  const meet = () => {
    transmitCulture(world, () => 0.5, event => events.push(event))
    world.elapsedSeconds += 10
  }
  assert.ok(engine.usePower({ power: 'teach', humanId: witness.id, kind: 'predator' }).ok)
  // One encounter can carry either the practical lesson or the religious testimony.
  meet()
  assert.ok(neighbour.knowledge.predator.confidence > 0)
  assert.equal(neighbour.belief, undefined)
  witness.dna.sociability = 0.1
  meet()
  assert.equal(neighbour.belief, undefined)
  witness.dna.sociability = 1
  meet()
  const first = structuredClone(neighbour).belief
  assert.ok(first)
  assert.equal(first.source, 'testimony')
  assert.equal(first.fromId, witness.id)
  assert.equal(first.fromName, witness.name)
  assert.ok(Math.abs(first.confidence - 0.56) < 1e-8)
  assert.ok(neighbour.logs.some(line => line.includes(witness.name) && line.includes('présence divine')))
  assert.ok(world.journal?.some(entry => entry.humanId === neighbour.id && entry.message.includes(witness.name)))
  meet()
  assert.deepEqual(neighbour.belief, first)
  assert.equal(distant.belief, undefined)
  // Only the hearer and the third person now meet, away from the original witness.
  world.humans = [neighbour, distant]
  Object.assign(distant, { x: neighbour.x, y: neighbour.y })
  meet()
  meet()
  const second = structuredClone(distant).belief
  assert.ok(second && second.confidence > 0 && second.confidence < first.confidence)
  assert.equal(second.fromId, neighbour.id)
  assert.equal(second.fromName, neighbour.name)
  assert.ok(events.some(event => event.kind === 'transmission' && event.humanId === distant.id))
  assert.ok(engine.usePower({ power: 'teach', humanId: distant.id, kind: 'prey' }).ok)
  assert.deepEqual(distant.belief, { confidence: 0.8, source: 'revelation' })
})

test('le halo divin reste visible pendant 1,5 s en pause, même quand les signaux sont masqués ou la file saturée', () => {
  const { world, witness, engine } = community()
  engine.setSpeed(0)
  const effects = new MapEffects(), strokes: string[] = []
  const noop = () => {}
  const ctx: Parameters<MapEffects['draw']>[0] = {
    save: noop, restore: noop, translate: noop, scale: noop, beginPath: noop, closePath: noop,
    moveTo: noop, lineTo: noop, arc: noop, ellipse: noop, fill: noop, fillRect: noop,
    lineJoin: 'miter', lineCap: 'butt', lineWidth: 1, fillStyle: '', globalAlpha: 1, strokeStyle: '',
    stroke() { if (typeof this.strokeStyle === 'string') strokes.push(this.strokeStyle) },
  }
  engine.subscribeEvents(event => effects.add(event, 100))
  assert.ok(engine.usePower({ power: 'teach', humanId: witness.id, kind: 'prey' }).ok)
  for (let i = 0; i < 70; i++) effects.add({ kind: 'discovery', from: witness }, 100)
  assert.ok(effects.draw(ctx, world, 2, 100, false, false, false))
  assert.equal(strokes.length, 0, 'masquer les habitants masque aussi leur éclat initial')
  for (const now of [100, 800, 1599]) {
    strokes.length = 0
    assert.ok(effects.draw(ctx, world, 2, now, false))
    assert.ok(strokes.includes('#fbbf49'))
    assert.ok(!strokes.includes('#38bdf8'))
  }
  strokes.length = 0
  assert.equal(effects.draw(ctx, world, 2, 1600, false), false)
  assert.deepEqual(strokes, [])
  assert.equal(world.elapsedSeconds, 0)
})

test('le halo permanent suit chaque destinataire direct vivant après reprise, sans halo pour un témoignage', () => {
  const { world, witness, neighbour, distant, engine } = community()
  engine.setSpeed(0)
  for (const person of [witness, distant]) {
    assert.ok(engine.usePower({ power: 'teach', humanId: person.id, kind: 'rest' }).ok)
  }
  neighbour.belief = { source: 'testimony', confidence: 0.56, fromId: witness.id, fromName: witness.name }
  const restored = structuredClone(world)
  restored.elapsedSeconds += 100
  const centres: { x: number; y: number }[] = []
  const strokes: string[] = []
  const ctx: Parameters<typeof drawRevelationHalo>[0] = {
    lineWidth: 0, strokeStyle: '',
    beginPath() {},
    ellipse(x, y) { centres.push({ x, y }) },
    stroke() { strokes.push(String(this.strokeStyle)) },
  }
  const draw = () => {
    centres.length = strokes.length = 0
    for (const person of restored.humans) drawRevelationHalo(ctx, person, humanUnit(person, 2), 2)
    return centres.map(point => point.x)
  }
  assert.deepEqual(draw(), [witness.x, distant.x])
  assert.equal(strokes.filter(colour => colour === '#fbbf49').length, 2)
  const firstY = centres[0].y
  restored.humans[0].x += 7
  restored.humans[0].y += 4
  restored.humans[2].health = 0
  assert.deepEqual(draw(), [witness.x + 7])
  assert.ok(Math.abs(centres[0].y - firstY - 4) < 1e-8)
})

test('ni le savoir ordinaire ni la parenté ne suffisent à faire apparaître une croyance', () => {
  const { world, witness, neighbour, engine } = community()
  world.humans = [witness, neighbour]
  witness.knowledge.prey = { value: 0.7, confidence: 0.9 }
  transmitCulture(world, () => 0)
  assert.ok(neighbour.knowledge.prey.confidence > 0)
  assert.equal(neighbour.belief, undefined)
  for (const human of world.humans) {
    assert.ok(engine.usePower({ power: 'teach', humanId: human.id, kind: 'berry_safe' }).ok)
    Object.assign(human, { health: 100, hunger: 0, energy: 100, reproductionCooldown: 0 })
  }
  requestMeeting(world, witness, neighbour)
  updatePhysiology(world, TICK_SECONDS, () => 0.5)
  resolveHumanBirths(world, () => 0.5, world.elapsedSeconds + TICK_SECONDS)
  const baby = world.humans.find(human => human.parentIds?.includes(witness.id))
  assert.ok(baby)
  assert.equal(baby.belief, undefined)
  assert.equal(baby.knowledge.berry_safe.confidence, 0)
})
