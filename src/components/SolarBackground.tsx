import {useEffect,useRef} from 'react'
import {themeColour} from '../lib/theme'
import {circuitLayout,drawCircuits} from '../lib/circuits'

export default function SolarBackground({home}:{home:boolean}){
  return <><div className="solar"/>{!home&&<ScreenGrid/>}</>
}

// Home draws its curved grid with the avatar. Forms use a quieter, static version.
function ScreenGrid(){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if(!ctx)return
    function draw(){
      const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2)
      if(!w||!h||!ctx)return
      canvas.width=Math.round(w*dpr)
      canvas.height=Math.round(h*dpr)
      ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0)
      drawCircuits(ctx,circuitLayout(w,h),{
        trace:themeColour('--trace'),dot:themeColour('--trace-dot'),
        end:themeColour('--trace-end'),bg:themeColour('--bg'),
      })
    }
    draw()
    addEventListener('resize',draw)
    addEventListener('neuron-theme',draw)
    return ()=>{removeEventListener('resize',draw);removeEventListener('neuron-theme',draw)}
  },[])
  return <><div className="tgrid"/><canvas ref={ref} className="cosmos" aria-hidden="true"/></>
}
