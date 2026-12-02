import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { generateWorld } from '../src/engine/mapGenerator'
import { worldCaves } from '../src/engine/caves'
import { caveSmokeReadings, directionName, pickTrack, trackOpacity } from '../src/renderer/sensoryIllustration'

test('la légende du vent utilise la direction vers laquelle l’air souffle sur la carte', () => {
  assert.equal(directionName({ x: 1, y: 0 }), 'l’est')
  assert.equal(directionName({ x: -1, y: 0 }), 'l’ouest')
  assert.equal(directionName({ x: 0, y: 1 }), 'le sud')
  assert.equal(directionName({ x: 1, y: -1 }), 'le nord-est')
})

test('la transparence des pas suit leur relief restant et leur niveau de détail', () => {
  assert.equal(trackOpacity({strength: 1}, 2), 0)
  assert.ok(trackOpacity({strength: .8}, 8) > trackOpacity({strength: .2}, 8))
  assert.equal(trackOpacity({strength: 0}, 8), 0)
})

test('la fiche compare l’air près de la bouche à celui du fond après extinction', () => {
  const world = generateWorld(37), cave = worldCaves(world)[0]
  assert.ok(cave)
  assert.deepEqual(caveSmokeReadings(world, cave), { entrance: 0, interior: 0 })
  world.caveSmoke = { [cave.id]: .8 }
  const { entrance, interior } = caveSmokeReadings(world, cave)
  assert.ok(interior > entrance && entrance > 0)
})

test('seules les marques visibles au zoom courant et réellement sous le doigt sont sélectionnées', () => {
  const world = generateWorld(37)
  world.tracks = [{ x: 8.5, y: 9.5, heading: 0, at: 4, species: 'fox', surface: 'mud', strength: .8 }]
  assert.equal(pickTrack(world, {x: 8.5, y: 9.5}, 2), undefined)
  assert.equal(pickTrack(world, {x: 10, y: 9.5}, 8), undefined)
  assert.deepEqual(pickTrack(world, {x: 8.65, y: 9.5}, 8), {kind: 'track', x: 8.5, y: 9.5, at: 4})
})
