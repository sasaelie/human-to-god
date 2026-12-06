import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { generateWorld } from '../src/engine/mapGenerator'
import { Camera, chargeAt, type ChargePress } from '../src/renderer/camera'
import { pickApparition } from '../src/renderer/apparitionIllustration'
import { MapEffects } from '../src/renderer/mapEffects'
import { drawRevelationHalo } from '../src/renderer/entityIllustration'
import { humanSprite, humanSpriteKey, humanUnit } from '../src/renderer/humanIllustration'

test('le zoom rapproché conserve le point visé par le pincement et revient à la vue d’ensemble', () => {
  const camera = new Camera({ left: 10, top: 27, right: 145, bottom: 209 })
  camera.resize(390, 650)
  const overview = camera.view
  const anchor = { x: 208, y: 272 }
  const point = camera.toWorld(anchor)
  const assertNear = (screen: { x: number; y: number }) => {
    const world = camera.toWorld(screen)
    assert.ok(Math.hypot(world.x - point.x, world.y - point.y) < 1e-8)
    const projected = camera.toScreen(point)
    assert.ok(Math.hypot(projected.x - screen.x, projected.y - screen.y) < 1e-8)
  }
  camera.zoomBy(9, anchor)
  assert.equal(camera.view.zoomPercent, 900)
  assert.equal(camera.view.canZoomIn, true)
  assertNear(anchor)
  const nextAnchor = { x: 194, y: 307 }
  camera.transform(anchor, nextAnchor, 2)
  assert.equal(camera.view.zoomPercent, 1600)
  assert.equal(camera.view.scale, 16 * overview.scale)
  assert.equal(camera.view.canZoomIn, false)
  assertNear(nextAnchor)
  camera.zoomBy(.01, nextAnchor)
  assert.equal(camera.view.zoomPercent, 60)
  assert.equal(camera.view.canZoomOut, false)
  camera.reset()
  assert.deepEqual(camera.view, overview)
})

test('la silhouette suit l’âge du corps, la peau réellement portée et le répit de l’Illumination', () => {
  const person = generateWorld(42).humans[0]
  const key = () => humanSpriteKey(humanSprite(person))
  const looks = [0, 6, 14, 35, 55, 75].map(age => {
    person.age = age
    return { key: key(), unit: humanUnit(person, 10) }
  })
  const [infant, child, adolescent, adult, greying, elder] = looks
  assert.equal(new Set(looks.map(look => look.key)).size, 6)
  assert.ok(infant.unit < child.unit && child.unit < adolescent.unit && adolescent.unit < adult.unit)
  assert.ok(adult.unit > greying.unit && greying.unit > elder.unit)
  person.illuminatedAtAge = 35
  person.age = 235
  assert.equal(key(), adult.key)
  assert.equal(humanUnit(person, 10), adult.unit)
  person.hide = 'deer'
  assert.notEqual(key(), adult.key)
  delete person.hide
  person.age = 275
  assert.equal(key(), elder.key)

  const strokes: string[] = []
  drawRevelationHalo({ beginPath() {}, ellipse() {}, lineWidth: 0, strokeStyle: '',
    stroke() { strokes.push(String(this.strokeStyle)) } }, person, humanUnit(person, 10), 10)
  assert.ok(strokes.includes('#fbbf49'))
})

test('un toucher bref déclenche le phénomène à sa puissance de base et les réglages fixes donnent leur charge sans attente', () => {
  const press: ChargePress = { point: { x: 1, y: 1 }, startedAt: 500, mode: 'hold' }
  assert.equal(chargeAt(press, 699), 0)
  assert.equal(chargeAt(press, 1350), .5)
  assert.equal(chargeAt(press, 2000), 1)
  assert.equal(chargeAt(press, 10000), 1)
  assert.equal(chargeAt({ ...press, mode: 'half' }, 500), .5)
  assert.equal(chargeAt({ ...press, mode: 'full' }, 500), 1)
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
