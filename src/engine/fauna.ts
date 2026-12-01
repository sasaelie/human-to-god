import type { AnimalSpecies, IslandId, Tile, World } from '../types/simulation'
import { animalNames } from './family'
import { isBurned } from './burnScars'

export const fauna = {
  rabbit: { label: animalNames.rabbit, habitat: 'Prairies et sous-bois', description: 'Broute et avertit les autres lapins quand une menace approche.' },
  deer: { label: animalNames.deer, habitat: 'Prairies et forêts', description: 'Broute et fuit les humains et les loups.' },
  wolf: { label: animalNames.wolf, habitat: 'Forêts et prairies', description: 'À l’âge adulte, chasse le gibier ou les humains lorsqu’il a faim.' },
  ibex: { label: animalNames.ibex, habitat: 'Pentes rocheuses et pelouses voisines', description: 'Se nourrit de la végétation des pentes et se déplace plus vite sur les rochers.' },
  beaver: { label: animalNames.beaver, habitat: 'Berges végétalisées des eaux douces', description: 'Se nourrit près de l’eau douce et revient vers les berges après une fuite.' },
  fox: { label: animalNames.fox, habitat: 'Prairies et lisières', description: 'Chasse les lapins lorsqu’il a faim et s’éloigne des humains.' },
} as const satisfies Record<AnimalSpecies, { label: string; habitat: string; description: string }>

type Habitat = 'vegetation' | 'slope' | 'bank'
const flags = { vegetation: 1, slope: 2, bank: 4 } as const
const habitatFor = (species: AnimalSpecies): Habitat => species === 'ibex' ? 'slope' : species === 'beaver' ? 'bank' : 'vegetation'
type Counts = Record<Habitat, number>
type HabitatMap = { tiles: Tile[]; width: number; water?: number; fire?: number; masks: Uint8Array; counts: Record<IslandId, Counts> }
const maps = new WeakMap<World, HabitatMap>()
const emptyCounts = (): Counts => ({ vegetation: 0, slope: 0, bank: 0 })

/** One shared habitat census per terrain revision, including newly created freshwater and burned banks. */
function mapOf(world: World): HabitatMap {
  const prior = maps.get(world)
  if (prior?.tiles === world.tiles && prior.width === world.width && prior.water === world.hydrologyVersion && prior.fire === world.burnRevision) return prior
  const map: HabitatMap = {
    tiles: world.tiles, width: world.width, water: world.hydrologyVersion, fire: world.burnRevision,
    masks: new Uint8Array(world.tiles.length), counts: { main: emptyCounts(), northwest: emptyCounts(), southeast: emptyCounts() },
  }
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i]
    if (!tile.island || tile.freshwater === 'lake' || tile.biome === 'deep_water' || tile.biome === 'shallow_water' || isBurned(world, i)) continue
    const vegetated = tile.biome === 'grass' || tile.biome === 'forest'
    const rock = tile.biome === 'rock'
    let mask = vegetated ? flags.vegetation : 0
    const left = i % world.width ? world.tiles[i - 1] : undefined
    const right = i % world.width + 1 < world.width ? world.tiles[i + 1] : undefined
    const up = world.tiles[i - world.width], down = world.tiles[i + world.width]
    if (rock || (tile.biome === 'grass' && (left?.biome === 'rock' || right?.biome === 'rock' || up?.biome === 'rock' || down?.biome === 'rock'))) mask |= flags.slope
    if (vegetated && (tile.freshwater || left?.freshwater || right?.freshwater || up?.freshwater || down?.freshwater)) mask |= flags.bank
    map.masks[i] = mask
    const counts = map.counts[tile.island]
    if (mask & flags.vegetation) counts.vegetation++
    if (mask & flags.slope) counts.slope++
    if (mask & flags.bank) counts.bank++
  }
  maps.set(world, map)
  return map
}

export function inAnimalHabitat(world: World, species: AnimalSpecies, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return false
  return !!(mapOf(world).masks[Math.floor(y) * world.width + Math.floor(x)] & flags[habitatFor(species)])
}

export function habitatArea(world: World, species: AnimalSpecies, island: IslandId): number {
  return mapOf(world).counts[island][habitatFor(species)]
}
