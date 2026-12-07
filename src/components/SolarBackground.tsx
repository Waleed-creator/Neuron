import {useEffect,useRef} from 'react'
import {themeColour} from '../lib/theme'
// Small seeded random generator (mulberry32): the same seed gives the same numbers.
function seeded(seed:number){return()=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296}}
export const TechnicalGrid=()=><div className="tgrid"/>
// Solar light + technical grid + circuit traces with travelling data packets.
// The traces are drawn once into their own canvas; each frame redraws only the packets.
export default function SolarBackground(){
  const baseRef=useRef<HTMLCanvasElement>(null),ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const bc=baseRef.current!,b=bc.getContext('2d')!,cv=ref.current!,x=cv.getContext('2d')!,rm=matchMedia('(prefers-reduced-motion:reduce)').matches,G=48
    let R:()=>number
    type Tr={p:{x:number;y:number}[];c:number[];L:number}
    // A packet's c is which of the theme's two packet colours it has.
    let W=0,H=0,D=1,trs:Tr[]=[],pk:{tr:number;d:number;v:number;c:number}[]=[],raf=0,last=0
    // The theme's colours (styles.css), read again when the theme changes.
    let col={trace:'',dot:'',end:'',bg:'',packets:['','']}
    const readColours=()=>{col={trace:themeColour('--trace'),dot:themeColour('--trace-dot'),end:themeColour('--trace-end'),bg:themeColour('--bg'),packets:[themeColour('--packet'),themeColour('--packet-2')]}}
    const snap=(v:number)=>Math.round(v/G)*G
    // The layout depends only on the screen size, so NEURON's picture (the wallpaper) and
    // the live window always show the same circuits and the background never jumps.
    function build(){
      R=seeded(W*7919+H)
      trs=[];const n=Math.max(8,Math.min(24,Math.floor(W*H/80000)))
      for(let i=0;i<n;i++){let x0=snap(R()*W),y0=snap(R()*H),hz=R()<.5;const p=[{x:x0,y:y0}],segs=3+Math.floor(R()*4)
        for(let s=0;s<segs;s++){const len=(2+Math.floor(R()*6))*G*(R()<.5?-1:1);if(hz)x0=Math.max(0,Math.min(snap(W),x0+len));else y0=Math.max(0,Math.min(snap(H),y0+len))
          const q=p[p.length-1];if(x0!==q.x||y0!==q.y)p.push({x:x0,y:y0});hz=!hz}
        if(p.length<2)continue
        const c=[0];for(let k=1;k<p.length;k++)c.push(c[k-1]+Math.abs(p[k].x-p[k-1].x)+Math.abs(p[k].y-p[k-1].y))
        trs.push({p,c,L:c[c.length-1]})}
      pk=[];trs.forEach((t,i)=>{for(let k=0;k<(R()<.5?2:1);k++)pk.push({tr:i,d:R()*t.L,v:50+R()*90,c:R()<.7?0:1})})
      drawTraces()}
    // The circuits are drawn once into their own canvas (and again for a new theme).
    function drawTraces(){
      b.clearRect(0,0,W,H)
      for(const t of trs){b.strokeStyle=col.trace;b.lineWidth=1;b.beginPath();t.p.forEach((q,k)=>k?b.lineTo(q.x,q.y):b.moveTo(q.x,q.y));b.stroke()
        t.p.forEach((q,k)=>{b.beginPath();b.arc(q.x,q.y,3,0,6.283);b.fillStyle=col.bg;b.fill();b.strokeStyle=col.dot;b.stroke()
          if(k===t.p.length-1){b.strokeStyle=col.end;b.strokeRect(q.x-4,q.y-4,8,8)}})}}
    function size(){D=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight
      for(const c of [bc,cv]){c.width=W*D;c.height=H*D}
      b.setTransform(D,0,0,D,0,0);x.setTransform(D,0,0,D,0,0);build();if(rm)fr(0)}
    function pos(t:Tr,d:number){let k=1;while(k<t.c.length-1&&t.c[k]<d)k++;const a=t.p[k-1],q=t.p[k],f=(d-t.c[k-1])/((t.c[k]-t.c[k-1])||1);return{x:a.x+(q.x-a.x)*f,y:a.y+(q.y-a.y)*f}}
    // Without input for IDLE_MS the packets glide to a stop and the canvas stops redrawing,
    // so a desktop nobody is using costs almost nothing. Any input starts them again.
    const IDLE_MS=8000,INPUT=['pointermove','pointerdown','keydown','wheel']
    let speed=1,lastInput=performance.now(),running=false
    const wake=()=>{lastInput=performance.now();if(!running&&!rm){running=true;last=0;raf=requestAnimationFrame(fr)}}
    const resize=()=>{size();wake()}
    // A new theme: the same circuits and packets in its colours, also when they stand still.
    const recolour=()=>{readColours();drawTraces();if(rm)fr(0);else if(!running){running=true;last=0;raf=requestAnimationFrame(fr)}}
    readColours();size();addEventListener('resize',resize);addEventListener('neuron-theme',recolour)
    for(const n of INPUT)addEventListener(n,wake,{passive:true})
    // Frame rate is capped for the whole page in lib/visibility.ts; motion here is time-based (dt).
    function fr(t:number){
      const dt=Math.min(40,t-last||16)/1000;last=t
      const idle=performance.now()-lastInput>IDLE_MS
      speed+=((idle?0:1)-speed)*Math.min(1,dt*2.5)
      x.clearRect(0,0,W,H)
      for(const p of pk){const tr=trs[p.tr];if(!rm)p.d=(p.d+p.v*dt*speed)%tr.L
        x.lineCap='round';for(let k=0;k<9;k++){const a=pos(tr,Math.max(0,p.d-(k+1)*5)),q=pos(tr,Math.max(0,p.d-k*5));x.strokeStyle=col.packets[p.c];x.globalAlpha=(1-k/9)*.85;x.lineWidth=2;x.beginPath();x.moveTo(a.x,a.y);x.lineTo(q.x,q.y);x.stroke()}
        const h=pos(tr,p.d);x.globalAlpha=.22;x.fillStyle=col.packets[p.c];x.beginPath();x.arc(h.x,h.y,7,0,6.283);x.fill();x.globalAlpha=1;x.beginPath();x.arc(h.x,h.y,2.6,0,6.283);x.fill()}
      x.globalAlpha=1
      if(rm)return
      if(idle&&speed<.02){running=false;return} // the last frame stays on screen
      raf=requestAnimationFrame(fr)}
    if(!rm){running=true;raf=requestAnimationFrame(fr)}
    return()=>{cancelAnimationFrame(raf);removeEventListener('resize',resize);removeEventListener('neuron-theme',recolour);for(const n of INPUT)removeEventListener(n,wake)}
  },[])
  return(<><div className="solar"/><TechnicalGrid/><canvas ref={baseRef} className="cosmos"/><canvas ref={ref} className="cosmos"/></>)}
