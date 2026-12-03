import type { Position, TreeSpecies, World } from '../types/simulation'
import { landscapeMarks, woodcutState, type LandscapeMark } from '../engine/forest'
import type { MapBounds } from './camera'

type Ink = CanvasRenderingContext2D
type Model = LandscapeMark['model'] | 'snag' | 'fallen' | 'stump'

const outlines = new Map<string, Path2D>()
function outline(data: string): Path2D {
  let path = outlines.get(data)
  if (!path) {
    path = new Path2D(data)
    outlines.set(data, path)
  }
  return path
}

const silhouettes = {
  stump: 'M-17 1 Q-12 -1 -11 -7 L-10 -15 Q-2 -21 8 -16 L9 -9 Q9 -4 15 -2 L10 0 15 3 Q7 4 2 1 L-3 4 -8 2 -15 5Z',
  fallen: 'M12 -5 Q9 -9 14 -14 L58 -25 66 -32 69 -31 65 -24 75 -27 Q80 -25 77 -20 L23 -4 Q16 -1 12 -5Z',
  snag: 'M-18 2 Q-6 -3 -9 -24 L-24 -40 L-22 -45 L-7 -32 L-10 -59 L-5 -54 L-2 -63 L2 -57 L3 -37 L18 -50 L17 -42 L5 -28 L4 -10 Q6 -2 17 2 Q9 5 0 2 Q-6 5 -18 2Z',
  ridge: 'M-74 -1 Q-65 -7 -58 -17 Q-50 -33 -38 -35 Q-34 -49 -24 -59 Q-17 -67 -9 -66 Q-4 -78 5 -77 Q16 -77 20 -68 Q33 -68 40 -54 Q47 -43 48 -35 Q61 -29 63 -19 Q69 -9 77 -2 Q60 1 48 -3 Q34 3 21 0 Q7 6 -8 0 Q-22 4 -35 0 Q-56 4 -74 -1Z',
  boulders: 'M-61 -1 Q-52 -8 -49 -20 Q-45 -30 -34 -31 Q-31 -45 -21 -48 Q-17 -58 -6 -57 Q7 -57 12 -45 Q23 -43 24 -29 Q41 -31 45 -22 Q54 -21 59 -9 Q65 -5 68 -1 Q49 3 32 -1 Q21 5 2 1 Q-17 5 -29 1 Q-48 4 -61 -1Z',
  trunk: 'M-9 3 Q-4 -3 -5 -12 L-18 -32 Q-12 -29 -4 -20 L-5 -42 L1 -39 L3 -22 L16 -36 L17 -31 Q7 -20 4 -12 Q3 -4 8 1 L9 3 Q4 1 1 2 Q-2 1 -9 3Z',
  oak: 'M-9 -19 C-18 -13 -28 -17 -30 -23 C-39 -22 -46 -28 -45 -36 C-54 -41 -49 -53 -42 -56 C-45 -65 -39 -72 -31 -73 C-32 -82 -21 -88 -12 -84 C-8 -95 5 -96 14 -88 C24 -93 34 -86 34 -77 C45 -74 49 -65 43 -56 C52 -48 49 -38 41 -35 C43 -25 35 -18 26 -20 C22 -11 10 -12 5 -17 Q-3 -12 -9 -19Z',
  alder: 'M-6 -17 C-16 -14 -23 -20 -24 -27 C-34 -29 -37 -38 -32 -45 C-38 -53 -34 -63 -26 -66 C-29 -76 -22 -82 -15 -83 C-17 -90 -8 -97 -3 -93 C3 -100 12 -94 14 -86 C22 -87 28 -78 26 -71 C35 -65 37 -56 31 -49 C38 -41 34 -30 26 -28 C26 -20 17 -16 11 -18 Q1 -12 -6 -17Z',
  pine: 'M0 -98 Q-4 -87 -12 -75 Q-10 -74 -7 -76 Q-11 -64 -24 -54 Q-18 -53 -13 -57 Q-18 -46 -32 -37 Q-26 -34 -17 -39 Q-25 -26 -40 -19 Q-32 -14 -19 -18 Q0 -11 18 -17 Q30 -13 40 -19 Q27 -26 18 -39 Q27 -34 33 -37 Q21 -45 15 -57 Q23 -52 27 -54 Q14 -65 9 -76 Q14 -73 15 -75 Q5 -87 0 -98Z',
}

// Each original is drawn about a ground contact at (0, 0), facing the same light.
function paintOriginal(ctx: Ink, model: Model, notched = false): void {
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const fill = (color: string, shape: string) => {
    ctx.fillStyle = color
    ctx.fill(outline(shape))
  }
  const line = (color: string, weight: number, shape: string) => {
    ctx.strokeStyle = color
    ctx.lineWidth = weight
    ctx.stroke(outline(shape))
  }

  if (model === 'stump' || model === 'fallen') {
    fill('rgba(48,57,38,.22)', 'M-19 1 Q-7 -4 8 -1 L17 2 Q8 7 -3 5 Q-17 7 -19 1Z')
    fill('#76543c', silhouettes.stump)
    fill('#dcb47d', 'M-11 -15 Q-6 -20 3 -18 Q9 -18 10 -15 Q7 -11 0 -11 Q-9 -10 -11 -15Z')
    line('#997349', 1.4, 'M-6 -15 Q-1 -18 5 -15 Q4 -13 -1 -13')
    line('#ae855c', 1.6, 'M-6 -9 Q-5 -3 -9 0 M5 -9 6 -4')
    if (model === 'fallen') {
      fill('#6d5038', silhouettes.fallen)
      line('#b08961', 2.4, 'M23 -11 Q35 -16 49 -18 L70 -23')
      line('#95714b', 1.8, 'M29 -9 54 -16 M56 -22 60 -23')
      fill('#dcb47d', 'M13 -14 Q17 -17 22 -13 Q26 -9 23 -5 Q19 -1 14 -5 Q8 -9 13 -14Z')
      line('#a37b50', 1.2, 'M15 -12 Q19 -14 21 -10 Q22 -7 19 -6 Q16 -7 15 -10')
    }
    return
  }
  if (model === 'snag') {
    fill('#544c3e', silhouettes.snag)
    line('#302f2b', 3.5, 'M-12 1 Q-2 -5 -5 -29 L-6 -47 M4 -31 L14 -43')
    line('#b1a28a', 2, 'M-3 -34 L-5 -54 M4 -6 L2 -19 M-16 -35 L-21 -41')
    return
  }

  if (model === 'grass') {
    line('rgba(54,83,57,.56)', 2.7, 'M-30 -2 Q-28 -8 -33 -16 M-24 -2 Q-23 -14 -15 -19 M-18 -2 Q-15 -9 -11 -10 M10 3 Q13 -6 10 -12 M15 3 Q20 -5 25 -6')
    line('rgba(218,215,157,.68)', 2.2, 'M-26 -2 Q-24 -12 -20 -16 M13 3 Q16 -5 19 -8')
    return
  }

  if (model === 'oak' || model === 'alder' || model === 'pine') {
    fill('rgba(40,63,43,.24)', 'M-23 2 C-19 -4 1 -6 17 -4 C34 -6 52 -2 44 2 C38 6 18 8 6 6 C-11 9 -28 6 -23 2Z')
    fill('#5c5542', silhouettes.trunk)
    line('#ac9d76', 1.5, 'M-4 0 Q-1 -7 -2 -16')
    if (model === 'oak') {
      fill('#395942', silhouettes.oak)
      fill('#5b7953', 'M-9 -24 C-19 -20 -23 -23 -26 -29 C-39 -25 -44 -34 -40 -41 C-50 -47 -43 -56 -36 -57 C-41 -66 -34 -72 -27 -71 C-27 -80 -18 -85 -10 -81 C-6 -91 6 -94 14 -85 C26 -89 33 -80 29 -72 C42 -70 46 -61 37 -54 C44 -47 41 -39 33 -37 C32 -29 24 -26 17 -29 C12 -20 2 -19 -4 -24 Q-7 -22 -9 -24Z')
      fill('#7f975f', 'M-39 -50 Q-37 -58 -29 -59 Q-32 -70 -22 -72 Q-17 -79 -10 -76 Q-7 -88 3 -88 Q14 -90 18 -81 Q9 -82 6 -75 Q-3 -80 -10 -71 Q-10 -63 -18 -64 Q-25 -69 -29 -58 Q-34 -59 -39 -50Z M4 -52 Q10 -63 19 -61 Q27 -65 32 -58 Q24 -59 21 -53 Q11 -57 4 -52Z')
      line('#496a4e', 1.6, 'M-33 -46 Q-28 -41 -24 -44 Q-20 -37 -13 -40 M-4 -62 Q3 -61 5 -66 M13 -37 Q20 -35 24 -41')
      line('#a3ae76', 1.8, 'M-24 -72 Q-20 -77 -14 -76 M-6 -83 Q-2 -88 3 -87')
    } else if (model === 'alder') {
      fill('#455f46', silhouettes.alder)
      fill('#789164', 'M-11 -23 C-19 -21 -24 -28 -21 -33 C-32 -35 -34 -43 -27 -48 C-33 -54 -28 -62 -22 -64 C-25 -71 -17 -81 -11 -78 C-13 -86 -7 -92 -2 -90 C5 -97 12 -88 10 -82 C19 -83 24 -75 21 -69 C29 -68 31 -58 23 -54 C29 -48 27 -39 19 -37 C20 -29 11 -25 5 -30 Q-2 -21 -11 -23Z')
      fill('#a1ae76', 'M-28 -49 Q-28 -59 -18 -60 Q-20 -69 -12 -71 Q-15 -78 -8 -82 Q-7 -89 -2 -90 Q2 -92 5 -87 Q0 -84 1 -78 Q-7 -74 -7 -67 Q-16 -66 -18 -58 Q-23 -59 -28 -49Z')
      line('#5c7756', 1.7, 'M-17 -45 Q-12 -40 -8 -43 M4 -62 Q9 -58 15 -63 M0 -36 Q8 -32 12 -38')
    } else {
      fill('#30584e', silhouettes.pine)
      fill('#527a65', 'M0 -93 Q-2 -80 -9 -73 L-5 -76 Q-9 -63 -19 -55 Q-13 -56 -8 -61 Q-16 -46 -27 -39 Q-19 -40 -12 -46 Q-21 -31 -34 -21 Q-21 -23 -10 -29 Q-6 -32 -2 -39 L0 -36 L5 -46 L9 -44 Q4 -52 1 -58 L6 -56 Q2 -66 1 -75 L5 -71Z')
      line('#88a384', 1.7, 'M-12 -61 L-7 -67 M-19 -44 Q-12 -49 -10 -53 M-24 -28 Q-15 -32 -11 -37')
    }
    if (notched) {
      fill('#efd09b', 'M-6 -14 L2 -9 -6 -6 -9 -8Z M-15 0 -8 1 -12 3 -17 2Z M-22 -2 -17 -2 -19 0Z')
      line('#75573a', 1, 'M-6 -6 2 -9')
    }
    return
  }

  fill('rgba(52,67,51,.23)', 'M-69 0 Q-53 -6 -21 -4 Q-8 -10 13 -6 C38 -8 62 -5 78 0 Q65 5 41 4 Q24 8 0 4 Q-25 8 -42 4 Q-55 6 -69 0Z')
  if (model === 'ridge') {
    // A long rounded shoulder and a broken ledge read as one outcrop at map scale.
    fill('#65776a', silhouettes.ridge)
    fill('#9ba595', 'M-72 -2 Q-60 -10 -56 -20 Q-49 -30 -37 -34 Q-30 -53 -20 -59 Q-16 -65 -8 -63 Q-1 -76 6 -75 Q14 -75 17 -68 Q25 -68 31 -60 Q29 -45 18 -39 Q13 -31 15 -24 Q7 -14 -5 -9 Q-15 -3 -29 -4 Q-47 3 -58 -2Z')
    fill('#c2c1a5', 'M-60 -10 Q-52 -24 -40 -30 Q-33 -36 -29 -46 Q-24 -58 -15 -60 Q-9 -60 -7 -63 Q-2 -74 6 -73 Q14 -74 17 -67 Q11 -69 7 -64 Q-2 -62 -7 -52 Q-18 -50 -23 -41 Q-27 -30 -38 -24 Q-48 -19 -53 -12Z')
    fill('#849382', 'M14 -24 Q22 -43 34 -47 Q39 -49 40 -51 Q46 -40 45 -32 Q54 -32 60 -21 Q46 -23 39 -17 Q27 -20 13 -12Z')
    line('#738375', 1.6, 'M-48 -10 Q-39 -15 -32 -22 Q-27 -27 -23 -27 M-20 -35 Q-14 -42 -8 -42 Q-4 -43 1 -49 M9 -56 Q13 -61 17 -62 M2 -11 Q11 -17 17 -18 M37 -8 Q46 -12 52 -12')
    line('#d2cdb0', 2.1, 'M-22 -54 Q-17 -60 -11 -59 M-4 -66 Q1 -73 6 -71 M-38 -28 Q-33 -31 -31 -36')
  } else {
    fill('#758476', silhouettes.boulders)
    fill('#a5ac98', 'M-47 -11 Q-46 -28 -34 -29 Q-27 -30 -23 -23 Q-30 -17 -31 -8Z M-28 -29 Q-30 -42 -19 -46 Q-14 -56 -5 -54 Q4 -55 10 -45 Q0 -44 -3 -36 Q-15 -37 -21 -26Z M12 -14 Q16 -27 27 -26 Q36 -31 41 -21 Q32 -23 28 -16 Q20 -17 16 -10Z')
    fill('#c5c6ac', 'M-24 -39 Q-21 -46 -16 -46 Q-14 -53 -5 -53 Q1 -54 6 -48 Q-2 -49 -5 -44 Q-15 -46 -19 -39Z M-44 -21 Q-41 -28 -35 -28 Q-31 -28 -27 -25 Q-36 -25 -39 -20Z')
    line('#576d61', 1.8, 'M-19 -23 Q-11 -31 -3 -31 Q-2 -38 4 -40 M2 -9 Q8 -16 11 -23 M34 -9 Q38 -13 43 -12')
  }
}

export function paintTreeSwatch(ctx: Ink, model: TreeSpecies | 'fallen' | 'stump', notched = false): void {
  paintOriginal(ctx, model, notched)
}

// Small and large originals prevent both oversampling at overview and blurred crowns at zoom.
const left = -80, top = -101, width = 163, height = 114
const resolutions = [0.24, 0.72, 2, 4]

function sprite(model: Model, resolution: number, notched: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * resolution)
  canvas.height = Math.ceil(height * resolution)
  const ctx = canvas.getContext('2d')!
  ctx.scale(canvas.width / width, canvas.height / height)
  ctx.translate(-left, -top)
  paintOriginal(ctx, model, notched)
  return canvas
}

export function createLandscapeSymbols(world: World) {
  const sprites = new Map<string, Map<number, HTMLCanvasElement>>()
  function treeModel(mark: Extract<LandscapeMark, { id: string }>, burned: boolean): { model: TreeSpecies | 'snag' | 'stump' | 'fallen'; notched: boolean } {
    const cut = woodcutState(world, mark.id)
    const model = cut?.fallenAt !== undefined ? (cut.remainingKg > 0 ? 'fallen' : 'stump') : burned ? 'snag' : mark.model
    return { model, notched: !!cut && cut.fallenAt === undefined && !burned }
  }
  function draw(ctx: Ink, relief: boolean, bounds: MapBounds, burned?: ReadonlySet<number>) {
    const matrix = ctx.getTransform()
    const scaleX = Math.hypot(matrix.a, matrix.b)
    const scaleY = Math.hypot(matrix.c, matrix.d)
    for (const mark of landscapeMarks(world)) {
      if (mark.y > bounds.bottom + 14) break
      const cell = Math.floor(mark.y) * world.width + Math.floor(mark.x)
      if (world.tiles[cell]?.freshwater) continue
      const charred = burned?.has(cell)
      const { model, notched } = 'species' in mark ? treeModel(mark, !!charred) : { model: mark.model, notched: false }
      if ((!relief && model !== 'grass' && model !== 'snag') || (charred && model === 'grass')) continue
      const w = mark.width / 100, h = mark.height / 100
      const x = mark.x + left * w, y = mark.y + top * h
      if (x > bounds.right || y > bounds.bottom || x + width * w < bounds.left || y + height * h < bounds.top) continue
      const target = Math.max(scaleX * w, scaleY * h)
      const resolution = resolutions.find(value => value >= target)
      if (resolution === undefined) {
        ctx.save()
        ctx.translate(mark.x, mark.y)
        ctx.scale(w, h)
        paintOriginal(ctx, model, notched)
        ctx.restore()
        continue
      }
      const style = notched ? model + '/cut' : model
      let levels = sprites.get(style)
      if (!levels) { levels = new Map(); sprites.set(style, levels) }
      let image = levels.get(resolution)
      if (!image) { image = sprite(model, resolution, notched); levels.set(resolution, image) }
      ctx.drawImage(image, x, y, width * w, height * h)
    }
  }

  function pickTree(ctx: Ink, point: Position, relief: boolean, tolerance: number): (Position & { id: string }) | undefined {
    const marks = landscapeMarks(world)
    let nearest: (Position & { id: string }) | undefined
    let distance = tolerance
    // Match the exact painted canopy and trunk in reverse order of occlusion.
    for (let i = marks.length - 1; i >= 0; i--) {
      const mark = marks[i]
      if (mark.y < point.y - 0.7 - tolerance) break
      if (mark.model === 'grass') continue
      const x = (point.x - mark.x) * 100 / mark.width
      const y = (point.y - mark.y) * 100 / mark.height
      if (Math.abs(x) > 80 + 100 * tolerance / mark.width || y < -100 - 100 * tolerance / mark.height || y > 5 + 100 * tolerance / mark.height) continue
      const cell = Math.floor(mark.y) * world.width + Math.floor(mark.x)
      if (world.tiles[cell]?.freshwater) continue
      const burned = world.burnScars?.includes(cell)
      if (!relief && !(burned && 'species' in mark && treeModel(mark, true).model === 'snag')) continue
      if (mark.model === 'ridge' || mark.model === 'boulders') {
        if (ctx.isPointInPath(outline(silhouettes[mark.model]), x, y)) return
        continue
      }
      if (!('id' in mark)) continue
      const { model } = treeModel(mark, !!burned)
      const onGround = model === 'fallen' || model === 'stump'
      if (tolerance > 0) {
        const dx = point.x - mark.x
        const dy = point.y - mark.y
        const height = onGround ? .09 : model === 'snag' ? .25 : .55
        let separation = Math.min(Math.hypot(dx, dy), Math.hypot(dx, dy + mark.height * height))
        if (model === 'fallen') separation = Math.min(separation, Math.hypot(dx - mark.width * .42, dy + mark.height * .15))
        if (separation < distance) { nearest = mark; distance = separation }
      }
      if (onGround || model === 'snag') {
        if (ctx.isPointInPath(outline(silhouettes[model]), x, y) || (model === 'fallen' && ctx.isPointInPath(outline(silhouettes.stump), x, y))) return { x: mark.x, y: mark.y, id: mark.id }
        continue
      }
      if (ctx.isPointInPath(outline(silhouettes[mark.model]), x, y) || ctx.isPointInPath(outline(silhouettes.trunk), x, y)) {
        return { x: mark.x, y: mark.y, id: mark.id }
      }
    }
    return nearest && { x: nearest.x, y: nearest.y, id: nearest.id }
  }

  return Object.assign(draw, { pickTree })
}
