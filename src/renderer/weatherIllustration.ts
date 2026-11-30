import type { Climate } from '../engine/climate'
import type { MapView } from './camera'

/** Project a seeded field of drops through the map camera, drawing in CSS pixels. */
export function drawWeather(ctx: CanvasRenderingContext2D, view: MapView, weather: Climate['weather'],
  seed: number, elapsed: number, reducedMotion: boolean): void {
  if (weather === 'clear') return
  const rain = weather === 'rain'
  const time = reducedMotion ? 0 : elapsed
  // Fade between two world-space densities as the camera zooms. Even a desktop
  // overview needs only a few hundred marks, batched into at most two paths.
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
    ctx.globalAlpha = opacity * (rain ? 0.52 : 0.80)
    ctx.beginPath()
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        let bits = seed ^ Math.imul(row, 668265263) ^ Math.imul(col, 374761393) ^ Math.imul(level + layer, 0x9e3779b1)
        bits = Math.imul(bits ^ (bits >>> 13), 1274126177)
        bits ^= bits >>> 16
        let x = shiftX + (col + (bits & 1023) / 1024) * cell
        const y = shiftY + (row + ((bits >>> 10) & 1023) / 1024) * cell
        const size = ((bits >>> 20) & 255) / 255
        if (rain) {
          const length = 4.5 + 6 * size
          ctx.moveTo(x, y)
          ctx.lineTo(x - length * 0.29, y + length)
        } else {
          const radius = 0.8 + size * 1.05
          x += 2.8 * Math.sin(time * 0.54 + (bits >>> 24))
          ctx.moveTo(x + radius, y)
          ctx.arc(x, y, radius, 0, Math.PI * 2)
        }
      }
    }
    if (rain) ctx.stroke()
    else ctx.fill()
  }
  ctx.restore()
}
