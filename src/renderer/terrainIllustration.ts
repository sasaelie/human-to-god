import type { World } from '../types/simulation'
import { terrainContour } from './terrainContours'

/** Soften a biome boundary over two tiles. Its filled outline will be a Bézier path. */
function forestCoverage(world: World): Float32Array {
  const { width, height, tiles } = world
  const horizontal = new Float32Array(tiles.length)
  const coverage = new Float32Array(tiles.length)
  const weights = [1, 4, 6, 4, 1]
  for (let y = 0; y < height; y++) {
    for (let x = 2; x < width - 2; x++) {
      const index = y * width + x
      for (let k = 0; k < weights.length; k++) {
        if (tiles[index + k - 2].biome === 'forest') horizontal[index] += weights[k] / 16
      }
    }
  }
  for (let y = 2; y < height - 2; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      for (let k = 0; k < weights.length; k++) {
        coverage[index] += horizontal[index + (k - 2) * width] * weights[k] / 16
      }
    }
  }
  return coverage
}

/** Compile the colour separations once. Panning and zooming only replay vector paths. */
export function createTerrainIllustration(
  world: World, contour: (level: number) => Path2D,
): (ctx: CanvasRenderingContext2D) => void {
  const { width, height, tiles } = world
  const cover = forestCoverage(world)
  const dunes = new Float32Array(tiles.length)
  const meadows = new Float32Array(tiles.length)
  const light = new Float32Array(tiles.length)
  const shade = new Float32Array(tiles.length)
  const phase = (world.seed % 1024) * Math.PI / 512

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const elevation = tiles[index].elevation
      // Shore grasses advance unevenly by a fraction of a tile at the back of the beach.
      const drift = Math.sin(x / 5.1 + Math.sin(y / 9.1 + phase)) * Math.cos(y / 6.7 - phase)
      dunes[index] = elevation + 0.013 * drift
      const glade = Math.sin(x / 7.5 + 1.7 * Math.sin(y / 15 + phase)) +
        0.8 * Math.cos(y / 6 + 1.3 * Math.cos(x / 16 - phase))
      meadows[index] = elevation > 0 ? glade + elevation * 1.15 : -4

      // Relief faces the light from the upper left. A four-tile baseline keeps slopes continuous.
      const east = tiles[y * width + Math.min(width - 1, x + 2)].elevation
      const west = tiles[y * width + Math.max(0, x - 2)].elevation
      const south = tiles[Math.min(height - 1, y + 2) * width + x].elevation
      const north = tiles[Math.max(0, y - 2) * width + x].elevation
      const inland = Math.max(0, Math.min(1, (elevation - 0.07) / 0.19))
      const aspect = ((east - west) * 0.63 + (south - north) * 0.78) * inland
      light[index] = aspect
      shade[index] = -aspect
    }
  }

  const shore = contour(0)
  const drySand = terrainContour(world, 0.03, dunes)
  const grassEdge = terrainContour(world, 0.057, dunes)
  const grass = terrainContour(world, 0.084, dunes)
  const glades = terrainContour(world, 0.58, meadows)
  const clearings = terrainContour(world, 1.47, meadows)
  const woodlandEdge = terrainContour(world, 0.23, cover)
  const woodland = terrainContour(world, 0.57, cover)
  const denseWoodland = terrainContour(world, 0.88, cover)
  const foothills = contour(0.52)
  const stone = contour(0.62)
  const crest = contour(0.74)
  const sunward = terrainContour(world, 0.035, light)
  const lee = terrainContour(world, 0.041, shade)
  const steepLee = terrainContour(world, 0.103, shade)

  return (ctx: CanvasRenderingContext2D): void => {
    function fill(path: Path2D, colour: string | CanvasGradient): void {
      ctx.fillStyle = colour
      ctx.fill(path, 'evenodd')
    }

    function wash(lit: string, shadow: string): CanvasGradient {
      const gradient = ctx.createLinearGradient(width * 0.19, height * 0.13, width * 0.82, height * 0.91)
      gradient.addColorStop(0, lit)
      gradient.addColorStop(1, shadow)
      return gradient
    }

    ctx.save()
    fill(shore, wash('#f1e2be', '#e6d5b8'))
    fill(drySand, '#d5c79c')
    fill(grassEdge, wash('#b2bf88', '#a2b380'))
    fill(grass, wash('#99b57e', '#84a578'))
    ctx.clip(grassEdge, 'evenodd')

    fill(glades, 'rgba(217,218,145,.18)')
    fill(clearings, 'rgba(228,215,139,.13)')
    fill(foothills, 'rgba(114,134,119,.22)')
    fill(woodlandEdge, wash('#83a475', '#739771'))
    fill(woodland, wash('#73966d', '#5c8266'))
    fill(denseWoodland, wash('#668c66', '#54785f'))

    fill(stone, wash('#a1ada0', '#889998'))
    fill(crest, wash('#bec3af', '#a3afa6'))
    fill(sunward, 'rgba(246,231,175,.14)')
    fill(lee, 'rgba(50,82,77,.13)')
    fill(steepLee, 'rgba(52,78,78,.12)')
    ctx.restore()
  }
}
