import { dot } from './atlasInk'

export type Ink = CanvasRenderingContext2D
export type Joint = readonly [number, number]

/** A pair of rounded, tapered segments. Dynamic joint coordinates never enter the shared Path2D cache. */
export function limb(ctx: Ink, start: Joint, middle: Joint, end: Joint, widths: readonly [number, number, number],
  fill: string, edge: string, light?: string): void {
  const [a, b, c] = widths
  const segment = ([x, y]: Joint, [xx, yy]: Joint, top: number, bottom: number) => {
    const dx = xx - x, dy = yy - y, length = Math.hypot(dx, dy) || 1
    const nx = dy / length, ny = -dx / length
    ctx.moveTo(x + nx * top, y + ny * top)
    ctx.lineTo(xx + nx * bottom, yy + ny * bottom)
    ctx.lineTo(xx - nx * bottom, yy - ny * bottom)
    ctx.lineTo(x - nx * top, y - ny * top)
    ctx.closePath()
  }
  ctx.beginPath()
  segment(start, middle, a, b)
  segment(middle, end, b, c)
  for (const [x, y, radius] of [[...start, a], [...middle, b], [...end, c]]) {
    ctx.moveTo(x + radius, y)
    ctx.arc(x, y, radius, 0, Math.PI * 2)
  }
  ctx.strokeStyle = edge
  ctx.lineWidth = .86
  ctx.stroke()
  ctx.fillStyle = fill
  ctx.fill()
  if (light) {
    ctx.beginPath()
    ctx.moveTo(start[0] - a * .38, start[1] - .15)
    ctx.lineTo(middle[0] - b * .4, middle[1] - .22)
    ctx.lineTo(end[0] - c * .4, end[1] - .32)
    ctx.strokeStyle = light
    ctx.lineWidth = .37
    ctx.stroke()
  }
}

export function shadow(ctx: Ink, radius: number): void {
  dot(ctx, 0, 0, radius, radius * .2, 'rgba(32,43,32,.16)')
  dot(ctx, 0, -.05, radius * .75, radius * .12, 'rgba(31,35,27,.29)')
}

export function eye(ctx: Ink, x: number, y: number, size: number, shut: boolean): void {
  dot(ctx, x, y, size, shut ? .1 : size * 1.07, '#241d20')
  if (!shut) dot(ctx, x + .08, y - .12, .12, .12, '#fff3ce')
}
