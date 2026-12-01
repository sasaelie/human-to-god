import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { generateWorld } from '../src/engine/mapGenerator'
import { lightningCharge, type LightningPress } from '../src/renderer/camera'
import { pickApparition } from '../src/renderer/apparitionIllustration'
import { MapEffects } from '../src/renderer/mapEffects'

test('un toucher bref conserve la foudre ponctuelle et les alternatives donnent la même charge sans attente', () => {
  const press: LightningPress = { point: { x: 1, y: 1 }, startedAt: 500, mode: 'hold' }
  assert.equal(lightningCharge(press, 699), 0)
  assert.equal(lightningCharge(press, 1350), .5)
  assert.equal(lightningCharge(press, 2000), 1)
  assert.equal(lightningCharge(press, 10000), 1)
  assert.equal(lightningCharge({ ...press, mode: 'half' }, 500), .5)
  assert.equal(lightningCharge({ ...press, mode: 'full' }, 500), 1)
})

test('la touche suit la silhouette de l’apparition et cesse de la détecter après expiration', () => {
  const world = generateWorld(42)
  world.apparitions = [{ id: 'apparition-1', kind: 'angel', x: 30, y: 30, destination: { x: 35, y: 25 }, appearedAt: 0, expiresAt: 250 }]
  assert.equal(pickApparition(world, { x: 34, y: 24 }, 2, true), 'apparition-1', 'aile visible au-dessus de la racine')
  assert.equal(pickApparition(world, { x: 34, y: 30 }, 2, true), undefined, 'sol à côté des pieds')
  world.elapsedSeconds = 250
  assert.equal(pickApparition(world, { x: 30, y: 30 }, 2, false), undefined)
})

test('les effets d’impact et de vague restent perceptibles 1,5 s à forte vitesse, calques masqués et mouvement réduit', () => {
  const world = generateWorld(42)
  const effects = new MapEffects()
  const strokes: string[] = []
  const noop = () => {}
  const ctx: Parameters<MapEffects['draw']>[0] = {
    save: noop, restore: noop, scale: noop, translate: noop, beginPath: noop, closePath: noop,
    arc: noop, ellipse: noop, fill: noop, fillRect: noop, moveTo: noop, lineTo: noop,
    stroke() { strokes.push(String(this.strokeStyle)) }, fillStyle: '', strokeStyle: '',
    lineCap: 'butt', lineJoin: 'miter', lineWidth: 1, globalAlpha: 1,
  }
  for (const kind of ['impact', 'tsunami'] as const) effects.add({ kind, from: { x: 10, y: 7 } }, 100)
  world.elapsedSeconds += 100
  assert.ok(effects.draw(ctx, world, 2, 1599, false, true, false))
  assert.ok(strokes.includes('#fbd594') && strokes.includes('#a4f0e2'))
  assert.equal(effects.draw(ctx, world, 2, 1600, false, true, false), false)
})
