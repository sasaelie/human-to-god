import { isAnimalSpecies, type Animal, type AnimalSpecies, type Position, type World } from '../types/simulation'
import type { AnimalTrack } from '../types/tracks'
import { snowDepthAt, soilMoistureAt, type WeatherConditions } from './climate'
import { caveAt } from './caves'
import { cellAt, isFlooded } from './disasterTerrain'
import { traversableFraction } from './terrainMovement'

export const MAX_TRACKS = 192
const faint = 0.08
const impression: Record<AnimalSpecies, number> = {
  rabbit: 0.54, fox: 0.69, beaver: 0.73, ibex: 0.86, wolf: 0.91, deer: 1,
}
const indices = new WeakMap<AnimalTrack[], Map<number, AnimalTrack>>()

function trackIndex(world: World, marks: AnimalTrack[]): Map<number, AnimalTrack> {
  let index = indices.get(marks)
  if (!index) {
    index = new Map(marks.map(mark => [cellAt(world, mark), mark]))
    indices.set(marks, index)
  }
  return index
}

/** Called only for an accepted step, before setting animal.x/y. Keep the latest imprint in each cell. */
export function recordAnimalStep(world: World, animal: Animal, to: Position): void {
  const cell = cellAt(world, to), tile = world.tiles[cell]
  if (!tile?.island || tile.freshwater || cell === cellAt(world, animal) || isFlooded(world, cell)) return
  const snow = snowDepthAt(world, cell)
  const substrate = tile.biome === 'grass' || tile.biome === 'forest' || tile.biome === 'sand'
  const moisture = snow >= 0.5 || !substrate ? 0 : soilMoistureAt(world, cell)
  if ((snow < 0.5 && moisture < 0.52) || caveAt(world, to.x, to.y)) return

  const surface = snow >= 0.5 ? 'snow' : 'mud'
  const softness = surface === 'snow' ? Math.min(1, 0.55 + snow / 7) : moisture
  const marks = world.tracks ??= []
  const index = trackIndex(world, marks)
  const replaced = index.get(cell)
  if (replaced) marks.splice(marks.indexOf(replaced), 1)
  else if (marks.length >= MAX_TRACKS) index.delete(cellAt(world, marks.shift()!))
  const mark: AnimalTrack = { x: to.x, y: to.y, heading: Math.atan2(to.y - animal.y, to.x - animal.x),
    at: world.elapsedSeconds, species: animal.species, surface, strength: softness * impression[animal.species] }
  marks.push(mark)
  index.set(cell, mark)
}

/** The half-second schedule is reconstructed from the saved simulation clock, including partial exposure
 * for marks made during that interval. Pausing a world does not weather it. */
export function weatherTracks(world: World, weather: WeatherConditions, seconds: number): void {
  const marks = world.tracks
  if (!marks?.length || !(seconds > 0) || !Number.isFinite(seconds)) return
  const start = Math.floor(world.elapsedSeconds * 2 + 1e-8) / 2
  const end = Math.floor((world.elapsedSeconds + seconds) * 2 + 1e-8) / 2
  if (start >= end) return
  const index = trackIndex(world, marks)
  const rain = weather.weather === 'rain', snowfall = weather.weather === 'snow'
  let keep = 0
  for (const mark of marks) {
    const cell = cellAt(world, mark)
    const snow = snowDepthAt(world, cell)
    const submerged = !!world.tiles[cell]?.freshwater || isFlooded(world, cell)
    const erased = submerged || (mark.surface === 'snow' ? snow < 0.25 : snow >= 0.5)
    if (!erased) {
      // Falling snow fills depressions. Rain washes the edges of mud prints; dry mud retains them longer.
      const wind = world.tiles[cell]?.biome === 'forest' ? 0.5 : 1
      const rate = mark.surface === 'snow'
        ? 0.006 + (rain ? 0.14 : snowfall ? 0.1 : 0) + (weather.windKph ?? 0) * wind * 0.00055
        : 0.006 + (rain ? 0.085 : snowfall ? 0.055 : 0)
      mark.strength -= rate * Math.max(0, end - Math.max(start, mark.at))
    }
    if (erased || mark.strength <= faint) index.delete(cell)
    else marks[keep++] = mark
  }
  marks.length = keep
  if (!keep) delete world.tracks
}

/** The observer receives only a few local, legible impressions. No query into world.animals is performed. */
export function nearbyTracks(world: World, observer: Position, radius = 2.5): AnimalTrack[] {
  const marks = world.tracks
  if (!marks?.length || !(radius > 0)) return []
  const range = Math.min(5, radius), index = trackIndex(world, marks)
  const seen: { mark: AnimalTrack; score: number }[] = []
  for (let y = Math.max(0, Math.floor(observer.y - range)); y <= Math.min(world.height - 1, Math.floor(observer.y + range)); y++) {
    for (let x = Math.max(0, Math.floor(observer.x - range)); x <= Math.min(world.width - 1, Math.floor(observer.x + range)); x++) {
      const mark = index.get(y * world.width + x)
      if (!mark) continue
      const d = (mark.x - observer.x) ** 2 + (mark.y - observer.y) ** 2
      if (d <= range * range && traversableFraction(world, observer, mark) === 1) {
        seen.push({ mark, score: mark.strength / (1 + d) })
      }
    }
  }
  seen.sort((a, b) => b.score - a.score)
  return seen.slice(0, 6).map(({ mark }) => ({ ...mark }))
}

export function validTracks(value: unknown, width: unknown, height: unknown, elapsed: unknown): boolean {
  if (value === undefined) return true
  if (typeof width !== 'number' || typeof height !== 'number' || typeof elapsed !== 'number' ||
      !Array.isArray(value) || value.length > MAX_TRACKS) return false
  const cells = new Set<number>()
  let lastTime = 0
  const between = (n: unknown, lo: number, hi: number): n is number =>
    typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return false
    const mark: Record<string, unknown> = entry
    if (!between(mark.x, 0, width) || mark.x >= width || !between(mark.y, 0, height) || mark.y >= height ||
        !isAnimalSpecies(mark.species) || !between(mark.at, lastTime, elapsed) ||
        !between(mark.heading, -Math.PI, Math.PI) || !between(mark.strength, faint, 1) ||
        (mark.surface !== 'snow' && mark.surface !== 'mud')) return false
    const cell = Math.floor(mark.y) * width + Math.floor(mark.x)
    if (cells.has(cell)) return false
    cells.add(cell)
    lastTime = mark.at
  }
  return true
}
