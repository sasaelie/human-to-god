import { isFlooded } from './disasterTerrain'
import type { Human, World } from '../types/simulation'
import type { WeatherConditions } from './climate'
import { forestTrees, hasMatureCrown, type ForestTree } from './forest'
import { materialShelterAt } from './materials'

interface Crown {
  tree: ForestTree
  radiusSquared: number
}

// Each ground cell references only the crowns that can reach it. The forest replaces
// its tree list when new trees appear or mature; root flooding and fire are checked live.
const crownIndexes = new WeakMap<readonly ForestTree[], Map<number, Crown[]>>()

function crownCells(world: World): Map<number, Crown[]> {
  const trees = forestTrees(world)
  const known = crownIndexes.get(trees)
  if (known) return known
  const cells = new Map<number, Crown[]>()
  for (const tree of trees) {
    const radius = tree.width * (tree.species === 'oak' ? 0.48 : 0.35)
    const crown = { tree, radiusSquared: radius * radius }
    const left = Math.max(0, Math.floor(tree.x - radius))
    const right = Math.min(world.width - 1, Math.floor(tree.x + radius))
    const top = Math.max(0, Math.floor(tree.y - radius))
    const bottom = Math.min(world.height - 1, Math.floor(tree.y + radius))
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const cell = row * world.width + col
        const group = cells.get(cell)
        if (group) group.push(crown)
        else cells.set(cell, [crown])
      }
    }
  }
  crownIndexes.set(trees, cells)
  return cells
}

/** Fraction of precipitation intercepted above this ground position, strongest near the trunk. */
export function canopyCoverAt(world: World, x: number, y: number): number {
  if (!(x >= 0 && y >= 0 && x < world.width && y < world.height)) return 0
  const crowns = crownCells(world).get(Math.floor(y) * world.width + Math.floor(x))
  if (!crowns) return 0
  let cover = 0
  for (const { tree, radiusSquared } of crowns) {
    const distanceSquared = (x - tree.x) ** 2 + (y - tree.y) ** 2
    if (distanceSquared < radiusSquared && hasMatureCrown(world, tree)) {
      cover = Math.max(cover, 0.82 * (1 - distanceSquared / radiusSquared))
    }
  }
  return cover
}

/** Independent tree crowns and nearby constructions intercept part of the same rainfall. */
export function coverAt(world: World, x: number, y: number): number {
  const canopy = canopyCoverAt(world, x, y)
  const shelter = materialShelterAt(world, x, y)
  return 1 - (1 - canopy) * (1 - shelter)
}

/** Advance body wetness and return the fraction of normal sleep recovery over this interval. */
export function updateBodyExposure(world: World, human: Human, climate: WeatherConditions, seconds: number): number {
  const cover = coverAt(world, human.x, human.y)
  const wind = (climate.windKph ?? 0) * (1 - cover)
  const cell = Math.floor(human.y) * world.width + Math.floor(human.x)
  const tile = world.tiles[cell]
  const wading = isFlooded(world, cell) || tile?.biome === 'shallow_water' || tile?.biome === 'deep_water' ||
    tile?.freshwater === 'river' || tile?.freshwater === 'lake'
  let change: number // Percentage points of body wetness per simulated second.
  if (wading) change = 18
  else if (climate.weather === 'rain') change = 5 * (1 - cover)
  else if (climate.weather === 'snow') change = 1.4 * (1 - cover)
  else change = -(0.8 + 0.12 * Math.max(0, climate.temperature) + 0.055 * wind)

  const before = human.wetness ?? 0
  const after = Math.max(0, Math.min(100, before + change * seconds))
  human.wetness = after
  if (human.activity !== 'sleeping') return 1
  // Use the time at either bound as well as the interval spent getting wetter or drier.
  const transition = Math.min(seconds, Math.abs((after - before) / change))
  const meanWetness = after + (before - after) * 0.5 * (transition / seconds)
  const cold = Math.max(0, Math.min(1, (16 - climate.temperature) / 22))
  return 1 - cold * (0.14 + 0.48 * meanWetness / 100 + 0.32 * Math.min(1, wind / 36))
}
