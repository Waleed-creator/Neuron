export const GRID_SPACING = 48
type Point = {x: number, y: number}
export type Trace = {p: Point[]}
export type Projection = (x: number, y: number) => Point

// A viewport always gets the same circuit layout, including when Home becomes the wallpaper.
export function circuitLayout(width: number, height: number) {
  let seed = width * 7919 + height
  function random() {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const snap = (v: number) => Math.round(v / GRID_SPACING) * GRID_SPACING
  const traces: Trace[] = []
  const count = Math.max(8, Math.min(24, Math.floor(width * height / 80000)))
  for (let i = 0; i < count; i++) {
    let x = snap(random() * width), y = snap(random() * height), horizontal = random() < .5
    const p = [{x, y}], segments = 3 + Math.floor(random() * 4)
    for (let j = 0; j < segments; j++) {
      const length = (2 + Math.floor(random() * 6)) * GRID_SPACING * (random() < .5 ? -1 : 1)
      if (horizontal) x = Math.max(0, Math.min(snap(width), x + length))
      else y = Math.max(0, Math.min(snap(height), y + length))
      horizontal = !horizontal
      const prev = p[p.length - 1]
      if (x === prev.x && y === prev.y) continue
      p.push({x, y})
    }
    if (p.length > 1) traces.push({p})
  }
  return traces
}

// Project intermediate points too, so the grid and the longer circuit segments bend together.
export function lineTo(ctx: CanvasRenderingContext2D, from: Point, to: Point, project?: Projection) {
  if (project) {
    const dx = to.x - from.x, dy = to.y - from.y
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 12)
    for (let i = 1; i <= steps; i++) {
      const p = project(from.x + dx * i / steps, from.y + dy * i / steps)
      ctx.lineTo(p.x, p.y)
    }
  } else ctx.lineTo(to.x, to.y)
}

export function drawCircuits(ctx: CanvasRenderingContext2D, traces: Trace[],
  colours: {trace: string, dot: string, end: string, bg: string}, project?: Projection) {
  for (const {p} of traces) {
    const points = project ? p.map(q => project(q.x, q.y)) : p
    ctx.strokeStyle = colours.trace
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y)
    for (let i = 1; i < p.length; i++) lineTo(ctx, p[i - 1], p[i], project)
    ctx.stroke()
    ctx.strokeStyle = colours.dot
    ctx.fillStyle = colours.bg
    for (const q of points) {
      ctx.beginPath()
      ctx.arc(q.x, q.y, 3, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
    }
    const end = points[points.length - 1]
    ctx.strokeStyle = colours.end
    ctx.strokeRect(end.x - 4, end.y - 4, 8, 8)
  }
}
