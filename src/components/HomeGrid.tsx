import {useEffect,useRef,type RefObject} from 'react'
import {circuitLayout,drawCircuits,GRID_SPACING,lineTo,type Projection,type Trace} from '../lib/circuits'
import {themeColour} from '../lib/theme'

// In the preview each screen pixel samples a point closer to the head. Invert that
// radial mapping here so we can draw the same curves directly, including without WebGL.
function headProjection(cx:number,cy:number,size:number,lift:number):Projection {
  const rx = size * .686, ry = size * .663, strength = .405 + .005 * lift
  const scale = new Float64Array(129)
  for (let i = 0; i < scale.length; i++) {
    const radiusSquared = i / (scale.length - 1)
    let s = 1
    for (let j = 0; j < 4; j++) {
      const rr = radiusSquared * s * s, fade = 1 - rr
      s -= (s * (1 - strength * fade * fade) - 1) / (1 - strength * fade * (1 - 5 * rr))
    }
    scale[i] = s
  }
  return (x,y) => {
    const dx = x - cx, dy = y - cy
    const rr = (dx / rx) ** 2 + (dy / ry) ** 2
    if (rr >= 1) return {x,y}
    const index = rr * (scale.length - 1), lo = Math.floor(index)
    const s = scale[lo] + (scale[lo+1] - scale[lo]) * (index-lo)
    return {x:cx+dx*s, y:cy+dy*s}
  }
}

export default function HomeGrid({stage}:{stage:RefObject<HTMLDivElement|null>}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')
    const avatar = stage.current?.querySelector<HTMLButtonElement>('.holo')
    if (!ctx || !avatar) return
    const root = document.documentElement, motion = matchMedia('(prefers-reduced-motion: reduce)')
    let width = 0, height = 0, size = 0, frame = 0, lastLift = NaN
    let traces:Trace[] = []
    let colours:Parameters<typeof drawCircuits>[2]
    let grid:CanvasGradient, major:CanvasGradient

    function gridColour(center:string, edge:string) {
      const gradient = ctx!.createRadialGradient(width/2,height*.48,0,width/2,height*.48,Math.hypot(width,height)/2)
      const limit = Math.min(.90, size*.68 / (Math.hypot(width,height)/2))
      gradient.addColorStop(0, center)
      gradient.addColorStop(limit*.6, center)
      gradient.addColorStop(limit, edge)
      gradient.addColorStop(1, 'transparent')
      return gradient
    }
    function draw(lift:number) {
      if (!ctx || size <= 0) return
      const project = headProjection(width/2,height/2-size*.031+lift*1.65,size,lift)
      ctx.clearRect(0,0,width,height)
      for (const [spacing,stroke] of [[GRID_SPACING,grid],[4*GRID_SPACING,major]] as const) {
        ctx.strokeStyle = stroke
        ctx.beginPath()
        for (let x = .5; x < width; x += spacing) {
          const from = project(x,0)
          ctx.moveTo(from.x,from.y)
          lineTo(ctx,{x,y:0},{x,y:height},project)
        }
        for (let y = .5; y < height; y += spacing) {
          const from = project(0,y)
          ctx.moveTo(from.x,from.y)
          lineTo(ctx,{x:0,y},{x:width,y},project)
        }
        ctx.stroke()
      }
      drawCircuits(ctx,traces,colours,project)
    }

    // Read the avatar's actual displacement. Its CSS animation can also pause when
    // the desktop is idle or covered, or disappear when reduced motion is enabled.
    let lastSample = -Infinity
    function tick(time:number) {
      frame = 0
      if (!avatar) return
      if (avatar.disabled && Number.isFinite(lastLift)) return
      if(time-lastSample<1000/30-1){
        frame=requestAnimationFrame(tick)
        return
      }
      lastSample=time
      const rect = avatar.getBoundingClientRect()
      const lift = Math.max(-3,Math.min(3,rect.top+rect.height/2-height/2))
      if (!Number.isFinite(lastLift) || Math.abs(lift-lastLift) >= .025) {
        draw(lift)
        lastLift = lift
      }
      if (!avatar.disabled && !motion.matches && !root.classList.contains('neuron-paused') &&
          !root.classList.contains('neuron-idle')) {
        frame = requestAnimationFrame(tick)
      }
    }
    function wake() {
      if (!frame) frame = requestAnimationFrame(tick)
    }
    let lastDpr = 0, lastTheme:string|undefined
    function refresh() {
      const nextWidth=canvas.clientWidth,nextHeight=canvas.clientHeight,nextSize=avatar!.offsetWidth
      if (!nextWidth || !nextHeight || !nextSize) return
      const dpr = Math.min(devicePixelRatio || 1,2)
      if (width===nextWidth && height===nextHeight && size===nextSize && dpr===lastDpr && lastTheme===root.dataset.theme) return
      width=nextWidth; height=nextHeight; size=nextSize; lastDpr=dpr; lastTheme=root.dataset.theme
      const pixelsX=Math.round(width*dpr),pixelsY=Math.round(height*dpr)
      if (canvas.width!==pixelsX) canvas.width=pixelsX
      if (canvas.height!==pixelsY) canvas.height=pixelsY
      ctx!.setTransform(canvas.width/width,0,0,canvas.height/height,0,0)
      traces = circuitLayout(width,height)
      colours = {trace:themeColour('--trace'),dot:themeColour('--trace-dot'),end:themeColour('--trace-end'),bg:themeColour('--bg')}
      const tint = root.dataset.theme === 'light' ? '35,112,138' : '110,168,197'
      grid = gridColour('rgba('+tint+',.27)',themeColour('--grid'))
      major = gridColour('rgba('+tint+',.36)',themeColour('--grid-2'))
      lastLift = NaN
      wake()
    }
    const resize = new ResizeObserver(refresh)
    resize.observe(canvas)
    resize.observe(avatar)
    const state = new MutationObserver(wake)
    state.observe(root,{attributes:true,attributeFilter:['class']})
    state.observe(avatar,{attributes:true,attributeFilter:['class','disabled']})
    addEventListener('resize',refresh)
    addEventListener('neuron-theme',refresh)
    motion.addEventListener('change',wake)
    refresh()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      state.disconnect()
      removeEventListener('resize',refresh)
      removeEventListener('neuron-theme',refresh)
      motion.removeEventListener('change',wake)
    }
  },[stage])
  return <canvas ref={ref} className="home-grid" aria-hidden="true"/>
}
