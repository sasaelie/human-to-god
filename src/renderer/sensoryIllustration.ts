import type { Position, World } from '../types/simulation'
import type { AnimalTrack } from '../types/tracks'
import { worldCaves } from '../engine/caves'
import { caveEntrance, caveSmokeAt } from '../engine/caveSmoke'
import { climateOf } from '../engine/climate'
import { windDirectionAt } from '../engine/wind'
import type { LandmarkHit } from './landmarkIllustration'
import type { MapBounds } from './camera'

const compass = ['l’est', 'le sud-est', 'le sud', 'le sud-ouest', 'l’ouest', 'le nord-ouest', 'le nord', 'le nord-est'] as const
export function directionName(direction: Position): string {
  const turn = Math.round(Math.atan2(direction.y, direction.x) * 4 / Math.PI)
  return compass[(turn + 8) % 8]
}

/** Scale is CSS pixels per tile, so density and readability match on a retina display. */
export function trackOpacity(track: Pick<AnimalTrack, 'strength'>, scale: number): number {
  return Math.max(0, Math.min(1, (scale - 3) / 3)) * Math.min(.86, Math.max(0, track.strength) * .86)
}

/** Only painted marks are selectable. A re-stamped cell is a different observation. */
export function pickTrack(world: World, point: Position, scale: number): LandmarkHit | undefined {
  if (scale <= 3) return
  const tolerance = Math.min(1, Math.max(.38, 5 / scale))
  let nearest: AnimalTrack | undefined
  let best = tolerance * tolerance
  for (const mark of world.tracks ?? []) {
    const d = (mark.x - point.x) ** 2 + (mark.y - point.y) ** 2
    if (d <= best && trackOpacity(mark, scale) >= .04) { nearest = mark; best = d }
  }
  if (nearest) return { kind: 'track', x: nearest.x, y: nearest.y, at: nearest.at }
}

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, turn = 0): void {
  ctx.moveTo(x + rx * Math.cos(turn), y + rx * Math.sin(turn))
  ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2)
}

/** The toes point along the last real displacement; the pad is at the heel. */
export function paintTrack(ctx: CanvasRenderingContext2D, species: AnimalTrack['species']): void {
  ctx.beginPath()
  if (species === 'deer' || species === 'ibex') {
    for (const sign of [-1, 1]) {
      ctx.moveTo(3.4, sign * .7)
      ctx.bezierCurveTo(1, sign * 2.8, -2.7, sign * 2.6, -2.7, sign * 1.3)
      ctx.quadraticCurveTo(-2.2, sign * .1, 3.4, sign * .7)
    }
  } else if (species === 'wolf' || species === 'fox') {
    oval(ctx, -1.3, 0, 1.6, 1.8)
    oval(ctx, .9, -1.65, .9, .65, -.2)
    oval(ctx, 2.2, -.55, .9, .58)
    oval(ctx, 2.2, .70, .9, .58)
    oval(ctx, .7, 1.75, .9, .65, .2)
  } else {
    oval(ctx, 1.25, -1, 1.8, .70, -.12)
    oval(ctx, 1.40, 1.05, 1.8, .70, .12)
    oval(ctx, -2.1, -.4, .75, .55)
  }
  ctx.fill()
}

export function drawTracks(ctx: CanvasRenderingContext2D, world: World, bounds: MapBounds, scale: number): void {
  if (scale <= 3 || !world.tracks?.length) return
  const unit = Math.max(.10, .72 / scale)
  ctx.save()
  const opacity = ctx.globalAlpha
  for (const track of world.tracks) {
    if (track.x < bounds.left - 1 || track.x > bounds.right + 1 || track.y < bounds.top - 1 || track.y > bounds.bottom + 1) continue
    const alpha = trackOpacity(track, scale)
    if (alpha < .04) continue
    ctx.save()
    ctx.translate(track.x, track.y)
    ctx.rotate(track.heading)
    ctx.scale(unit, unit)
    ctx.globalAlpha = opacity * alpha
    ctx.fillStyle = track.surface === 'snow' ? '#526c75' : '#443b30'
    paintTrack(ctx, track.species)
    ctx.restore()
  }
  ctx.restore()
}

export function caveSmokeReadings(world: World, cave: ReturnType<typeof worldCaves>[number]) {
  const mouth = caveEntrance(cave)
  const back = { x: cave.x, y: cave.y - cave.radius * .65 }
  return { entrance: caveSmokeAt(world, cave.x + .9 * (mouth.x - cave.x), cave.y + .9 * (mouth.y - cave.y)),
    interior: caveSmokeAt(world, back.x, back.y) }
}

/** Persistent cave air is sampled even after the last flame is extinguished. */
export function drawCaveSmoke(ctx: CanvasRenderingContext2D, world: World, bounds: MapBounds, scale: number, reducedMotion: boolean): void {
  if (!world.caveSmoke) return
  const wind = windDirectionAt(world.seed, world.elapsedSeconds, world.calendar)
  const drift = Math.min(1, climateOf(world).windKph / 30)
  const time = reducedMotion ? 0 : world.elapsedSeconds
  for (const cave of worldCaves(world)) {
    if (cave.x < bounds.left - 5 || cave.x > bounds.right + 5 || cave.y < bounds.top - 5 || cave.y > bounds.bottom + 5) continue
    const { entrance, interior } = caveSmokeReadings(world, cave)
    if (Math.max(entrance, interior) < .015) continue
    // Draw at the entrance of the illustrated rock, with the smoke leaning in the actual wind direction.
    const unit = Math.max(cave.radius / 10, .8 / scale)
    ctx.save()
    ctx.translate(cave.x, cave.y)
    ctx.scale(unit, unit)
    ctx.fillStyle = '#c9c5b7'
    for (let i = 0; i < 4; i++) {
      const t = (i / 4 + time * .15) % 1
      ctx.globalAlpha = (.12 + .45 * Math.max(entrance, interior)) * (1 - t) * Math.min(1, 6 * Math.max(entrance, interior))
      ctx.beginPath()
      oval(ctx, 11 * t * drift * wind.x + Math.sin(t * 5 + cave.x) * .9, -.8 - 13 * t + 6 * t * drift * wind.y,
        2.1 + 3.4 * t, 1.4 + 2.4 * t)
      ctx.fill()
    }
    ctx.restore()
  }
}
