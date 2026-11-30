type Ink = CanvasRenderingContext2D

const outlines = new Map<string, Path2D>()

// Originals are authored in drawing units and shared across species, stages and zoom levels.
function outlinePath(shape: string): Path2D {
  let path = outlines.get(shape)
  if (!path) {
    path = new Path2D(shape)
    outlines.set(shape, path)
  }
  return path
}

export function ink(ctx: Ink, shape: string, fill: string, stroke?: string, width = 0.75): void {
  const path = outlinePath(shape)
  ctx.fillStyle = fill
  ctx.fill(path)
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = width
    ctx.stroke(path)
  }
}

export function strokeInk(ctx: Ink, shape: string, color: string, width: number): void {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke(outlinePath(shape))
}

export function dot(ctx: Ink, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fill()
}
