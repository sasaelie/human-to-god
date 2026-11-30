import { useEffect, useRef } from 'react'

/** Engraved compass rose with alternating light and dark facets, like a printed atlas. */
export function CompassRose() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const gold = '#d0b681'
    ctx.setTransform(2, 0, 0, 2, 80, 80)
    ctx.clearRect(-40, -40, 80, 80)
    ctx.lineWidth = 0.65
    ctx.strokeStyle = 'rgba(217,198,151,0.48)'
    for (const r of [19, 26]) {
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, 2 * Math.PI)
      ctx.stroke()
    }
    for (let i = 0; i < 32; i++) {
      ctx.save()
      ctx.rotate((i * Math.PI) / 16)
      ctx.beginPath()
      ctx.moveTo(0, 25)
      ctx.lineTo(0, i % 4 === 0 ? 30 : 27)
      ctx.stroke()
      ctx.restore()
    }
    for (let i = 0; i < 8; i++) {
      ctx.save()
      ctx.rotate((i * Math.PI) / 4)
      const length = i % 2 ? 18 : 36
      const size = i % 2 ? 2.8 : 4.9
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.moveTo(0, -length)
        ctx.lineTo(side * size, -size)
        ctx.lineTo(0, 0)
        ctx.closePath()
        ctx.fillStyle = side === -1 ? gold : '#3a4d4e'
        ctx.fill()
        ctx.strokeStyle = gold
        ctx.stroke()
      }
      ctx.restore()
    }
    ctx.beginPath()
    ctx.arc(0, 0, 2, 0, Math.PI * 2)
    ctx.fillStyle = gold
    ctx.fill()
  }, [])
  return (
    <div className="compass" role="img" aria-label="Nord en haut de la carte">
      <span>N</span>
      <canvas ref={ref} width={160} height={160} />
    </div>
  )
}
