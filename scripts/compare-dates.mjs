// Separate day-one controls. Begin with saves from the 0.24.1 runs and change
// only the date. No language model in these controls.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = resolve(process.env.COMPILED || 'node_modules/.cache/human-to-god-tests/src')
const { SimulationEngine } = require(root + '/engine/SimulationEngine.js')
const { newCalendar } = require(root + '/engine/time.js')
const { climateOf } = require(root + '/engine/climate.js')
const { hutComplete } = require(root + '/engine/hutStructure.js')
const { isValidWorld } = require(root + '/storage/validateWorld.js')
assert.ok(process.argv[2], 'Indiquer le répertoire des départs de la version de référence.')

for (const day of [1, 65, 138, 214, 320]) {
  for (const seed of [2403, 2404, 2405]) {
    const world = JSON.parse(readFileSync(resolve(process.argv[2], seed + '-start.json'), 'utf8'))
    assert.equal(world.seed, seed)
    assert.equal(world.elapsedSeconds, 0)
    assert.equal(world.humans.length, 4)
    assert.equal(world.humans.filter(h => h.illuminatedAtAge !== undefined).length, 1)
    world.calendar = newCalendar(day)
    const game = new SimulationEngine(world)
    const people = [...world.humans]
    const { temperature, windKph, weather } = climateOf(world)
    const fires = new Set(), huts = new Set(), ate = new Set()
    const first = world.nextHumanId
    const levels = people.map(h => h.hunger)
    let firstBirth, sleep = 0
    for (let tick = 0; tick < 2400; tick++) {
      if (!people.some(h => world.humans.includes(h))) break
      assert.equal(game.advance(0.05), 1)
      if (world.nextHumanId !== first) firstBirth ??= world.elapsedSeconds
      for (const fire of world.fires ?? []) if (fire.hearth) fires.add(fire.cell)
      for (const hut of world.huts ?? []) if (hutComplete(hut)) huts.add(hut.id)
      for (const [i, h] of people.entries()) {
        if (h.hunger + 0.01 < levels[i]) ate.add(h.id)
        levels[i] = h.hunger
        if (world.humans.includes(h) && h.activity === 'sleeping') sleep++
      }
    }
    assert.ok(isValidWorld(world))
    console.log(JSON.stringify({ day, seed, temperature, windKph, weather,
      alive: people.filter(h => world.humans.includes(h)).length, births: world.nextHumanId - first, firstBirth,
      fires: fires.size, huts: huts.size, ate: ate.size, sleep: sleep / 20 }))
  }
}
