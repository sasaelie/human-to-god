import { GROUND_CLIMATE_BANDS, groundClimateBand, waveGroundRevision } from '../engine/climate'
import type { World } from '../types/simulation'

type Wash = readonly [number, number, number, number]
const palette = new Map<number, Wash>()
const soilLevel = (moisture: number) => Math.round(moisture * 24)
const snowLevel = (centimetres: number) => Math.round(Math.min(32, centimetres) * 2)

function groundWash(soilLevel: number, snowLevel: number): Wash {
  const key = soilLevel * 65 + snowLevel
  const cached = palette.get(key)
  if (cached) return cached
  const moisture = soilLevel / 24
  const dry = Math.max(0, (0.38 - moisture) / 0.38)
  const wet = Math.max(0, (moisture - 0.57) / 0.43)
  const snow = 0.86 * Math.sqrt(snowLevel / 64)
  const soil = (0.63 * dry + 0.39 * wet) * (1 - snow)
  const alpha = soil + snow
  const earth = dry > 0 ? [202, 158, 83] : [45, 93, 88]
  const wash: Wash = alpha === 0 ? [0, 0, 0, 0] : [
    (earth[0] * soil + 232 * snow) / alpha,
    (earth[1] * soil + 242 * snow) / alpha,
    (earth[2] * soil + 237 * snow) / alpha,
    255 * alpha,
  ]
  palette.set(key, wash)
  return wash
}

/** A translucent atlas wash, sampled at soil cells and interpolated across their borders.
 * Trees, contours and actors retain their full drawing resolution at every zoom. */
export class GroundWeatherIllustration {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx: CanvasRenderingContext2D | null
  private readonly image: ImageData | undefined
  private readonly tones: Float32Array
  private readonly soils = new Int16Array(GROUND_CLIMATE_BANDS).fill(-1)
  private readonly snows = new Int16Array(GROUND_CLIMATE_BANDS).fill(-1)
  private cellBands = new Int8Array(0)
  private waveVersion = -1
  private burnVersion = -1
  private waterVersion = -1
  private craters?: World['craters']
  private visible = false

  constructor(private readonly world: World) {
    this.canvas.width = world.width
    this.canvas.height = world.height
    this.ctx = this.canvas.getContext('2d')
    this.image = this.ctx?.createImageData(world.width, world.height)
    const phase = (world.seed % 512) / 81
    this.tones = Float32Array.from(world.tiles, (tile, cell) => {
      const x = cell % world.width, y = Math.floor(cell / world.width)
      const drift = Math.sin(x * 0.41 + Math.sin(y * 0.53 + phase)) * Math.cos(y * 0.62 - phase)
      const grain = 0.88 + 0.12 * drift
      return grain * (tile.biome === 'forest' ? 0.83 : 1)
    })
  }

  private landChanged(): boolean {
    return this.waterVersion !== (this.world.hydrologyVersion ?? 0) ||
      this.burnVersion !== (this.world.burnRevision ?? 0) || this.craters !== this.world.craters
  }

  needsRedraw(): boolean {
    if (!this.ctx) return false
    const ground = this.world.groundClimate
    if (!ground) return this.visible
    if (this.landChanged() || this.waveVersion !== waveGroundRevision(this.world)) return true
    for (let band = 0; band < GROUND_CLIMATE_BANDS; band++) {
      if (this.soils[band] !== soilLevel(ground.soilMoisture[band]) ||
          this.snows[band] !== snowLevel(ground.snowCm[band])) return true
    }
    return false
  }

  private update(): void {
    const ground = this.world.groundClimate
    this.visible = false
    if (!ground || !this.ctx || !this.image) return
    if (this.landChanged()) {
      this.waterVersion = this.world.hydrologyVersion ?? 0
      this.burnVersion = this.world.burnRevision ?? 0
      this.craters = this.world.craters
      this.cellBands = Int8Array.from(this.world.tiles, (_, cell) => groundClimateBand(this.world, cell, false))
    }

    const washes = Array.from({ length: GROUND_CLIMATE_BANDS }, (_, band) => {
      this.soils[band] = soilLevel(ground.soilMoisture[band])
      this.snows[band] = snowLevel(ground.snowCm[band])
      return groundWash(this.soils[band], this.snows[band])
    })
    this.waveVersion = waveGroundRevision(this.world)
    const floodedSoils = this.world.waveGround?.cells
    this.visible = washes.some(wash => wash[3] > 0) || !!floodedSoils?.length
    if (!this.visible) return
    const pixels = this.image.data
    const paint = (cell: number, wash: Wash) => {
      const offset = cell * 4
      pixels[offset] = wash[0]
      pixels[offset + 1] = wash[1]
      pixels[offset + 2] = wash[2]
      pixels[offset + 3] = wash[3] * this.tones[cell]
    }
    for (let cell = 0; cell < this.cellBands.length; cell++) {
      const band = this.cellBands[cell]
      if (band >= 0) paint(cell, washes[band])
      else pixels[cell * 4 + 3] = 0
    }
    for (const trace of floodedSoils ?? []) {
      if (this.cellBands[trace.cell] >= 0) {
        paint(trace.cell, groundWash(soilLevel(trace.soilMoisture), snowLevel(trace.snowCm)))
      }
    }
    this.ctx.putImageData(this.image, 0, 0)
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (this.needsRedraw()) this.update()
    if (!this.visible) return
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(this.canvas, 0, 0)
    ctx.restore()
  }
}
