import {useEffect,useRef} from 'react'
import phoneShader from '../../neuron/shaders/orb.frag?raw'

// NEURON's orb: the phone's shader (neuron/shaders/orb.frag) turned into WebGL, so the desktop
// and the phone always show the same orb. Its colours are styles.css's --orb-* values. It runs
// on the page's 30-frame clock, which stops while NEURON is hidden (lib/visibility.ts); with
// reduced motion it stands still. Without WebGL the box stays empty.

const COLOURS=['deep','mid','light','white','rim','shine','smoke','wisp']

// Flutter's header and output give way to WebGL 1's, and WebGL's y already points up. The
// file may have Windows line endings (a Windows checkout).
export function toWebGL(src:string){
  return src
    .replace(/#version 460 core\r?\n#include <flutter\/runtime_effect\.glsl>\r?\n/,'precision highp float;\n')
    .replace(/out vec4 fragColor;\r?\n/,'')
    .replace('fragColor =','gl_FragColor =')
    .replace(/vec2 fc = FlutterFragCoord\(\)\.xy;\r?\n\s*fc\.y = uSize\.y - fc\.y;[^\n]*\n/,'vec2 fc = gl_FragCoord.xy;\n')
}

// "#1799C7" from a CSS variable, as 0-1 values for the shader.
const rgb=(hex:string)=>{const v=parseInt(hex.trim().slice(1),16);return[(v>>16&255)/255,(v>>8&255)/255,(v&255)/255]}

function program(gl:WebGLRenderingContext){
  const p=gl.createProgram()
  for(const [type,src] of [[gl.VERTEX_SHADER,'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}'],[gl.FRAGMENT_SHADER,toWebGL(phoneShader)]] as const){
    const s=gl.createShader(type)!
    gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(p,s)
  }
  gl.linkProgram(p)
  return gl.getProgramParameter(p,gl.LINK_STATUS)?p:null
}

export default function Orb({size=300}:{size?:number}){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const cv=ref.current!
    cv.width=cv.height=Math.round(size*(window.devicePixelRatio||1))
    const gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false})
    const p=gl&&program(gl)
    if(!gl||!p)return
    gl.useProgram(p)
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW)
    const a=gl.getAttribLocation(p,'a')
    gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0)
    gl.uniform2f(gl.getUniformLocation(p,'uSize'),cv.width,cv.height)
    gl.uniform1f(gl.getUniformLocation(p,'uReach'),1.4)
    const css=getComputedStyle(document.documentElement)
    for(const c of COLOURS)gl.uniform3fv(gl.getUniformLocation(p,'u'+c[0].toUpperCase()+c.slice(1)),rgb(css.getPropertyValue('--orb-'+c)))
    const uTime=gl.getUniformLocation(p,'uTime'),still=matchMedia('(prefers-reduced-motion:reduce)').matches,start=performance.now()
    let raf=0
    const draw=(now:number)=>{
      gl.uniform1f(uTime,(now-start)/1000);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
      if(!still)raf=requestAnimationFrame(draw)
    }
    // The first frame is drawn at once: NEURON's window may appear right after (App.tsx, main.js).
    draw(start)
    return()=>{cancelAnimationFrame(raf);gl.getExtension('WEBGL_lose_context')?.loseContext()}
  },[size])
  return <canvas ref={ref} className="orb" style={{width:size,height:size}} aria-hidden/>
}
