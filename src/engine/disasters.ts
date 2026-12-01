import type { FallingAsteroid, ImpactCrater, Position, TsunamiWave, World, WorldEventSink } from '../types/simulation'
import { remember } from './brain/cognitiveMemory'
import { soakWaveGround } from './climate'
import { markBurned } from './burnScars'
import { ASTEROID_FALL_SECONDS, cataclysmEffect, cellAt, craterDepth, craterRadius, MAX_ASTEROIDS,
  MAX_TSUNAMIS, seaCell, terrainElevationAt, waveHeight,
  waveRange, WAVE_STEP_SECONDS } from './disasterTerrain'
import { reserveSerial } from './entityIds'
import { archiveDeath, individualLabel } from './family'
import { igniteFromLightning } from './fireSystem'
import { stopTreeGrowth } from './forest'
import { logHuman, recordIslandEvent } from './islandJournal'
import { materialMass } from './materials'
import { leaveRemains } from './remains'

type Cause = 'impact' | 'lightning' | 'wave'
const losses = { impact: 'dans l’impact de l’astéroïde', lightning: 'sous la foudre', wave: 'dans le tsunami' }
const injuries = { impact: 'A été blessé par l’impact de l’astéroïde.', lightning: 'A été blessé par la foudre.', wave: 'A été blessé par la vague.' }
const centre = (world: World, i: number): Position => ({ x: i % world.width + 0.5, y: Math.floor(i / world.width) + 0.5 })
const around = (point: Position, radius: number, spot: Position) => Math.max(0, 1 - Math.hypot(spot.x - point.x, spot.y - point.y) / radius)
const validCharge = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1

function forDisk(world: World, spot: Position, radius: number, visit: (cell: number, point: Position, relative: number) => void): void {
  for (let y = Math.max(0, Math.floor(spot.y - radius)); y <= Math.min(world.height - 1, Math.floor(spot.y + radius)); y++) {
    for (let x = Math.max(0, Math.floor(spot.x - radius)); x <= Math.min(world.width - 1, Math.floor(spot.x + radius)); x++) {
      const point = { x: x + 0.5, y: y + 0.5 }, fraction = around(spot, radius, point)
      if (fraction > 0) visit(y * world.width + x, point, fraction)
    }
  }
}

function harm(world: World, cause: Cause, damageAt: (spot: Position) => number, at: number): void {
  for (let i = world.humans.length - 1; i >= 0; i--) {
    const human = world.humans[i], damage = damageAt(human)
    if (damage <= 0 || human.health <= 0) continue
    const before = human.health
    human.health = Math.max(0, before - damage)
    if (cause === 'wave') human.wetness = 100
    if (human.health > 0) {
      remember(human, { x: human.x, y: human.y, timestamp: at, kind: 'danger',
        strength: Math.min(1, (before - human.health) / 30) })
      human.nextDecisionAt = at
      if (human.activity === 'sleeping') {
        human.activity = 'idle'
        delete human.restStartEnergy
        delete human.restStartContext
      }
      const injury = injuries[cause]
      logHuman(human, injury)
      recordIslandEvent(world, 'human', `${human.name} ${injury[0].toLocaleLowerCase('fr-FR')}${injury.slice(1)}`, human.id, at)
      continue
    }
    leaveRemains(world, human)
    world.humans.splice(i, 1)
    recordIslandEvent(world, 'human', `${human.name} a péri ${losses[cause]}.`, human.id, at)
  }
  for (let i = world.animals.length - 1; i >= 0; i--) {
    const animal = world.animals[i], damage = damageAt(animal)
    if (damage <= 0) continue
    animal.health = Math.max(0, (animal.health ?? 100) - damage)
    if (animal.health > 0) continue
    leaveRemains(world, animal)
    world.animals.splice(i, 1)
    recordIslandEvent(world, 'nature', `${individualLabel(animal)} a péri ${losses[cause]}.`, undefined, at)
  }
}

function clearShrubs(world: World, removed: (spot: Position) => boolean): void {
  for (let i = world.resources.length - 1; i >= 0; i--) {
    const bush = world.resources[i]
    if (!removed(bush)) continue
    archiveDeath(world, bush)
    world.nextResourceId = reserveSerial(world.nextResourceId ?? 1, bush.id, 'resource-')
    world.resources.splice(i, 1)
  }
}

export function fallingAsteroid(world: World, point: Position, charge: number) {
  if (!validCharge(charge) || cellAt(world, point) < 0) return { ok: false, message: 'Choisissez un point de l’archipel.' }
  if ((world.fallingAsteroids?.length ?? 0) >= MAX_ASTEROIDS) return { ok: false, message: 'Huit astéroïdes sont déjà en chute.' }
  const falling = world.fallingAsteroids ??= []
  falling.push({ x: point.x, y: point.y, charge, startedAt: world.elapsedSeconds })
  return { ok: true, message: 'Un astéroïde descend vers le point choisi.' }
}

function beginWave(world: World, cell: number, charge: number, at: number): boolean {
  const active = world.tsunamis ??= []
  if (active.length >= MAX_TSUNAMIS) return false
  active.push({ ...centre(world, cell), charge, startedAt: at, step: 0, front: [cell], visited: [cell] })
  return true
}

export function summonTsunami(world: World, point: Position, charge: number) {
  const cell = cellAt(world, point)
  if (!validCharge(charge) || !seaCell(world, cell)) return { ok: false, message: 'Touchez la mer pour soulever un tsunami.' }
  if (!beginWave(world, cell, charge, world.elapsedSeconds)) return { ok: false, message: 'Quatre tsunamis parcourent déjà la carte.' }
  const waves = world.tsunamis!
  applyWater(world, waves[waves.length - 1], new Map([[cell, cell]]), world.elapsedSeconds)
  return { ok: true, message: 'Une vague se forme en mer et se propage vers les rivages.',
    event: { kind: 'tsunami' as const, from: centre(world, cell), charge } }
}

export function lightningSurge(world: World, point: Position, charge: number): void {
  if (!validCharge(charge) || charge <= 0 || cellAt(world, point) < 0) return
  const radius = cataclysmEffect(charge, 0.8, 4)
  const damage = cataclysmEffect(charge, 0, 80)
  harm(world, 'lightning', spot => damage * around(point, radius, spot), world.elapsedSeconds)
  if (charge < 0.35) return
  forDisk(world, point, radius, (_cell, site, fraction) => {
    if (fraction * charge >= 0.35) igniteFromLightning(world, site)
  })
}

function addCrater(world: World, hit: FallingAsteroid): ImpactCrater {
  const cell = cellAt(world, hit)
  const crater = { ...centre(world, cell), radius: craterRadius(hit.charge), depth: craterDepth(hit.charge) }
  const previous = world.craters ?? [], index = previous.findIndex(other => cellAt(world, other) === cell)
  if (index < 0) world.craters = [...previous, crater]
  else if (crater.depth > previous[index].depth) {
    world.craters = previous.slice()
    world.craters[index] = crater
  }
  return crater
}

function landImpact(world: World, hit: FallingAsteroid): void {
  const crater = addCrater(world, hit)
  forDisk(world, crater, crater.radius, (cell, point, force) => {
    if (seaCell(world, cell) || world.tiles[cell].freshwater) return
    if (force >= 0.48) {
      markBurned(world, cell)
      stopTreeGrowth(world, cell)
    } else if (force > 0.18) igniteFromLightning(world, point)
  })
  const crushed = (point: Position) => around(crater, crater.radius, point) >= 0.48 && !seaCell(world, cellAt(world, point))
  clearShrubs(world, crushed)
  if (!world.objects?.some(object => object.location.kind === 'ground' && crushed(object.location) && (object.parts.length > 1 || object.location.tool))) return
  // The binding fails in the crushed zone. Keep each constituent's identity, surface and mass.
  world.objects = world.objects.flatMap(object => {
    if (object.location.kind !== 'ground' || !crushed(object.location) || (object.parts.length === 1 && !object.location.tool)) return [object]
    const { x, y } = object.location
    return object.parts.map(part => ({ id: part.id, parts: [part], location: { kind: 'ground' as const, x, y }, wetness: object.wetness, abrasion: object.abrasion }))
  })
}

function impact(world: World, hit: FallingAsteroid, at: number, emit?: WorldEventSink): void {
  const cell = cellAt(world, hit), ocean = seaCell(world, cell), wet = ocean || !!world.tiles[cell].freshwater
  const radius = cataclysmEffect(hit.charge, 3, 10)
  const damage = wet ? cataclysmEffect(hit.charge, 65, 125) : cataclysmEffect(hit.charge, 120, 185)
  harm(world, 'impact', spot => damage * around(hit, radius, spot), at)
  let message: string
  if (wet) {
    for (const human of world.humans) if (around(hit, radius, human) > 0) human.wetness = 100
    for (const object of world.objects ?? []) if (object.location.kind === 'ground' && around(hit, radius, object.location) > 0) object.wetness = 1
    if (world.fires) world.fires = world.fires.filter(fire => around(hit, radius, centre(world, fire.cell)) <= 0)
    message = ocean ? 'Un astéroïde a frappé la mer.' : 'Un astéroïde a frappé les eaux intérieures et soulevé une gerbe d’eau.'
    if (ocean && hit.charge >= 0.5) {
      if (beginWave(world, cell, hit.charge, at)) {
        message += ' Un tsunami se forme.'
        emit?.({ kind: 'tsunami', from: centre(world, cell), charge: hit.charge })
      } else message += ' Quatre fronts de tsunami sont déjà actifs.'
    }
  } else {
    landImpact(world, hit)
    message = 'Un astéroïde a frappé la terre et creusé un cratère.'
  }
  recordIslandEvent(world, 'nature', message, undefined, at)
  emit?.({ kind: 'impact', from: { x: hit.x, y: hit.y }, charge: hit.charge })
}

function applyWater(world: World, wave: TsunamiWave, arrivals: Map<number, number>, at: number): void {
  soakWaveGround(world, arrivals.keys())
  const intensity = Math.max(0, 1 - wave.step / (waveRange(wave.charge) + 1))
  const damage = cataclysmEffect(wave.charge, 20, 120) * intensity
  harm(world, 'wave', spot => arrivals.has(cellAt(world, spot)) ? damage : 0, at)
  if (world.fires) world.fires = world.fires.filter(fire => !arrivals.has(fire.cell))
  for (const bush of world.resources) {
    if (arrivals.has(cellAt(world, bush))) bush.regrowthRemaining = Math.max(bush.regrowthRemaining, 20 * intensity)
  }
  if (wave.charge * intensity > 0.75) clearShrubs(world, spot => arrivals.has(cellAt(world, spot)))
  let movedShelter = false
  for (const object of world.objects ?? []) {
    if (object.location.kind !== 'ground') continue
    const cell = cellAt(world, object.location), from = arrivals.get(cell)
    if (from === undefined) continue
    object.wetness = 1
    if (from === cell || materialMass(object) > 2.5 * (0.25 + wave.charge) * intensity ||
        !object.parts.every(part => part.kind === 'branch' || part.kind === 'fiber' || part.kind === 'charcoal' || part.kind === 'hide')) continue
    // Backwash carries light loose material one adjacent cell along a channel the water actually used.
    object.location = { ...object.location, ...centre(world, from) }
    if (object.parts.length > 1) movedShelter = true
  }
  if (movedShelter && world.objects) world.objects = world.objects.slice()
}

const visitedCells = new WeakMap<TsunamiWave, Set<number>>()
function advanceWave(world: World, wave: TsunamiWave, at: number): boolean {
  if (wave.step >= waveRange(wave.charge)) return false
  let seen = visitedCells.get(wave)
  if (!seen) { seen = new Set(wave.visited); visitedCells.set(wave, seen) }
  const arrivals = new Map<number, number>()
  const next = wave.step + 1, head = waveHeight(wave, next)
  for (const from of wave.front) {
    const column = from % world.width
    for (const cell of [column > 0 ? from - 1 : -1, column + 1 < world.width ? from + 1 : -1, from - world.width, from + world.width]) {
      if (cell < 0 || cell >= world.tiles.length || seen.has(cell)) continue
      if (!seaCell(world, cell) && terrainElevationAt(world, cell) >= head) continue
      seen.add(cell)
      arrivals.set(cell, from)
    }
  }
  if (!arrivals.size) return false
  wave.step = next
  wave.front = [...arrivals.keys()]
  wave.visited.push(...wave.front)
  applyWater(world, wave, arrivals, at)
  return true
}

/** Events and all physical changes run on the same fixed clock as the rest of the world. */
export function updateDisasters(world: World, seconds: number, emit?: WorldEventSink): void {
  if ((!world.fallingAsteroids?.length && !world.tsunamis?.length) || !Number.isFinite(seconds) || seconds <= 0) return
  const end = world.elapsedSeconds + seconds
  // Multiple fronts or impacts may fall within the requested interval. Settle them in time order;
  // impacts arriving at the same instant are resolved before the next water front.
  while (true) {
    let nextAt = Infinity
    let asteroid: FallingAsteroid | undefined
    let nextWave: TsunamiWave | undefined
    for (const hit of world.fallingAsteroids ?? []) {
      const due = hit.startedAt + ASTEROID_FALL_SECONDS
      if (due < nextAt) { nextAt = due; asteroid = hit }
    }
    for (const wave of world.tsunamis ?? []) {
      const due = wave.startedAt + (wave.step + 1) * WAVE_STEP_SECONDS
      if (due < nextAt) { nextAt = due; asteroid = undefined; nextWave = wave }
    }
    if (nextAt > end + 1e-8) return
    const at = Math.min(nextAt, end)
    if (asteroid && world.fallingAsteroids) {
      world.fallingAsteroids.splice(world.fallingAsteroids.indexOf(asteroid), 1)
      if (!world.fallingAsteroids.length) delete world.fallingAsteroids
      impact(world, asteroid, at, emit)
    } else if (nextWave && world.tsunamis) {
      if (advanceWave(world, nextWave, at)) continue
      world.tsunamis.splice(world.tsunamis.indexOf(nextWave), 1)
      if (!world.tsunamis.length) delete world.tsunamis
      recordIslandEvent(world, 'nature', 'Le front de tsunami se dissipe.', undefined, at)
    } else return
  }
}
