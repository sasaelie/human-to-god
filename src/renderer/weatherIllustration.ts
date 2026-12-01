import { localAirTemperature, SNOW_THRESHOLD_C, type Climate } from '../engine/climate'
import type { World } from '../types/simulation'
import type { MapView } from './camera'

/** Project a seeded field of drops through the map camera, drawing in CSS pixels. */
export function drawWeather(ctx: CanvasRenderingContext2D, view: MapView, climate: Climate,
  world: World, reducedMotion: boolean): void {
  if (climate.weather === 'clear') return
  const rain = climate.weather === 'rain'
  const time = reducedMotion ? 0 : world.elapsedSeconds
  // Fade between two world-space densities as the camera zooms. Even a desktop
  // overview needs only a few hundred marks, batched by precipitation type and density.
  const spacing = Math.max(50, Math.sqrt(view.width * view.height / 220))
  const octave = Math.log2(spacing / view.scale)
  const level = Math.floor(octave)
  const blend = octave - level
  ctx.save()
  ctx.fillStyle = rain ? '#6386a011' : '#dbede516'
  ctx.fillRect(0, 0, view.width, view.height)
  ctx.lineCap = 'round'
  ctx.lineWidth = 1.15
  ctx.strokeStyle = '#d2eeef'
  ctx.fillStyle = '#fff8e9'
  for (let layer = 0; layer < 2; layer++) {
    const opacity = layer === 0 ? 1 - blend : blend
    if (opacity < 0.02) continue
    const cell = 2 ** (level + layer) * view.scale
    const fall = time * (rain ? 0.49 : 0.12)
    const shiftX = view.offsetX + cell * fall * (rain ? -0.29 : 0.16)
    const shiftY = view.offsetY + cell * fall
    const minCol = Math.floor(-shiftX / cell) - 1
    const maxCol = Math.ceil((view.width - shiftX) / cell)
    const minRow = Math.floor(-shiftY / cell) - 1
    const maxRow = Math.ceil((view.height - shiftY) / cell)
    const rainfall = new Path2D()
    const snowfall = new Path2D()
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        let bits = world.seed ^ Math.imul(row, 668265263) ^ Math.imul(col, 374761393) ^ Math.imul(level + layer, 0x9e3779b1)
        bits = Math.imul(bits ^ (bits >>> 13), 1274126177)
        bits ^= bits >>> 16
        let x = shiftX + (col + (bits & 1023) / 1024) * cell
        const y = shiftY + (row + ((bits >>> 10) & 1023) / 1024) * cell
        const size = ((bits >>> 20) & 255) / 255
        const wx = Math.floor((x - view.offsetX) / view.scale)
        const wy = Math.floor((y - view.offsetY) / view.scale)
        const inWorld = wx >= 0 && wy >= 0 && wx < world.width && wy < world.height
        const localRain = rain && (!inWorld || localAirTemperature(world, wy * world.width + wx, climate.temperature) > SNOW_THRESHOLD_C)
        if (localRain) {
          const length = 4.5 + 6 * size
          rainfall.moveTo(x, y)
          rainfall.lineTo(x - length * 0.29, y + length)
        } else {
          const radius = 0.8 + size * 1.05
          x += 2.8 * Math.sin(time * 0.54 + (bits >>> 24))
          snowfall.moveTo(x + radius, y)
          snowfall.arc(x, y, radius, 0, Math.PI * 2)
        }
      }
    }
    ctx.globalAlpha = opacity * 0.52
    ctx.stroke(rainfall)
    ctx.globalAlpha = opacity * 0.80
    ctx.fill(snowfall)
  }
  ctx.restore()
}
