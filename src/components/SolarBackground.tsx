import {useEffect,useRef} from 'react'
import {T} from '../tokens'
export const TechnicalGrid=()=><div className="tgrid"/>
// Solar light + technical grid + circuit traces with travelling data packets. Cursor-aware (snapped crosshair, lit intersections, sunlight follow).
export default function SolarBackground(){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const cv=ref.current!,x=cv.getContext('2d')!,rm=matchMedia('(prefers-reduced-motion:reduce)').matches,G=48,R=Math.random
    type Tr={p:{x:number;y:number}[];c:number[];L:number}
    let W=0,H=0,D=1,mx=-999,my=-999,sx=0,sy=0,base:HTMLCanvasElement,trs:Tr[]=[],pk:{tr:number;d:number;v:number;c:string}[]=[],rings:{x:number;y:number;r:number;c:string}[]=[],raf=0,last=0,fc=0,acc='#FF9F1C'
    const snap=(v:number)=>Math.round(v/G)*G
    function build(){
      trs=[];const n=Math.max(8,Math.min(24,Math.floor(W*H/80000)))
      for(let i=0;i<n;i++){let x0=snap(R()*W),y0=snap(R()*H),hz=R()<.5;const p=[{x:x0,y:y0}],segs=3+Math.floor(R()*4)
        for(let s=0;s<segs;s++){const len=(2+Math.floor(R()*6))*G*(R()<.5?-1:1);if(hz)x0=Math.max(0,Math.min(snap(W),x0+len));else y0=Math.max(0,Math.min(snap(H),y0+len))
          const q=p[p.length-1];if(x0!==q.x||y0!==q.y)p.push({x:x0,y:y0});hz=!hz}
        if(p.length<2)continue
        const c=[0];for(let k=1;k<p.length;k++)c.push(c[k-1]+Math.abs(p[k].x-p[k-1].x)+Math.abs(p[k].y-p[k-1].y))
        trs.push({p,c,L:c[c.length-1]})}
      pk=[];trs.forEach((t,i)=>{for(let k=0;k<(R()<.5?2:1);k++)pk.push({tr:i,d:R()*t.L,v:50+R()*90,c:R()<.7?T.cyan:'acc'})})
      base=document.createElement('canvas');base.width=W*D;base.height=H*D;const b=base.getContext('2d')!;b.setTransform(D,0,0,D,0,0)
      for(const t of trs){b.strokeStyle='rgba(32,39,53,.15)';b.lineWidth=1;b.beginPath();t.p.forEach((q,k)=>k?b.lineTo(q.x,q.y):b.moveTo(q.x,q.y));b.stroke()
        t.p.forEach((q,k)=>{b.beginPath();b.arc(q.x,q.y,3,0,6.283);b.fillStyle=T.solar;b.fill();b.strokeStyle='rgba(32,39,53,.32)';b.stroke()
          if(k===t.p.length-1){b.strokeStyle='rgba(27,34,48,.4)';b.strokeRect(q.x-4,q.y-4,8,8)}})}}
    function size(){D=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;cv.width=W*D;cv.height=H*D;x.setTransform(D,0,0,D,0,0);build();if(rm)fr(0)}
    function pos(t:Tr,d:number){let k=1;while(k<t.c.length-1&&t.c[k]<d)k++;const a=t.p[k-1],b=t.p[k],f=(d-t.c[k-1])/((t.c[k]-t.c[k-1])||1);return{x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f}}
    const mv=(e:PointerEvent)=>{if(mx<0){sx=e.clientX;sy=e.clientY}mx=e.clientX;my=e.clientY}
    const dn=(e:PointerEvent)=>rings.push({x:e.clientX,y:e.clientY,r:0,c:'acc'})
    const ev=(e:any)=>rings.push({x:e.detail.x,y:e.detail.y,r:0,c:T.ok})
    const lv=()=>{mx=my=-999}
    size();addEventListener('resize',size);addEventListener('pointermove',mv);addEventListener('pointerdown',dn);addEventListener('neuron:burst',ev);document.addEventListener('pointerleave',lv)
    // Frame rate is capped for the whole page in lib/visibility.ts; motion here is time-based (dt).
    function fr(t:number){
      const dt=Math.min(40,t-last||16)/1000;last=t;if(fc++%30===0)acc=(getComputedStyle(document.documentElement).getPropertyValue('--acc').trim()||acc)
      x.clearRect(0,0,W,H);x.drawImage(base,0,0,W,H)
      const bx=((t*.045)%(W+500))-250;let g:any=x.createLinearGradient(bx-200,0,bx+200,0);g.addColorStop(0,acc+'00');g.addColorStop(.5,acc+'14');g.addColorStop(1,acc+'00');x.fillStyle=g;x.fillRect(bx-200,0,400,H)
      x.fillStyle=acc+'38';x.fillRect(bx,0,1,H)
      for(const p of pk){const tr=trs[p.tr];if(!rm)p.d=(p.d+p.v*dt)%tr.L
        x.lineCap='round';for(let k=0;k<9;k++){const a=pos(tr,Math.max(0,p.d-(k+1)*5)),b=pos(tr,Math.max(0,p.d-k*5));x.strokeStyle=p.c==='acc'?acc:p.c;x.globalAlpha=(1-k/9)*.85;x.lineWidth=2;x.beginPath();x.moveTo(a.x,a.y);x.lineTo(b.x,b.y);x.stroke()}
        const h=pos(tr,p.d);x.globalAlpha=.22;x.fillStyle=p.c==='acc'?acc:p.c;x.beginPath();x.arc(h.x,h.y,7,0,6.283);x.fill();x.globalAlpha=1;x.beginPath();x.arc(h.x,h.y,2.6,0,6.283);x.fill()}
      x.globalAlpha=1
      if(mx>0){const k=Math.min(1,.12*dt*60);sx+=(mx-sx)*k;sy+=(my-sy)*k
        g=x.createRadialGradient(sx,sy,0,sx,sy,300);g.addColorStop(0,acc+'26');g.addColorStop(.45,acc+'0F');g.addColorStop(1,acc+'00');x.fillStyle=g;x.fillRect(sx-300,sy-300,600,600)
        const gx=snap(sx),gy=snap(sy)
        for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){const px=gx+i*G,py=gy+j*G,a=Math.max(0,1-Math.hypot(px-sx,py-sy)/(3.2*G));if(a>0){x.fillStyle=`rgba(27,34,48,${a*.5})`;x.beginPath();x.arc(px,py,1.3+a*1.3,0,6.283);x.fill()}}
        x.strokeStyle='rgba(27,34,48,.8)';x.lineWidth=1;x.beginPath();x.moveTo(gx-11,gy);x.lineTo(gx+11,gy);x.moveTo(gx,gy-11);x.lineTo(gx,gy+11);x.stroke();x.strokeRect(gx-4,gy-4,8,8)
        x.font='10px "IBM Plex Mono",monospace';x.fillStyle='rgba(32,39,53,.6)';x.fillText(`X:${String(gx).padStart(4,'0')}  Y:${String(gy).padStart(4,'0')}`,gx+12,gy-10)}
      for(let i=rings.length-1;i>=0;i--){const r=rings[i];r.r+=6.5*dt*60;if(r.r>340){rings.splice(i,1);continue}const a=1-r.r/340
        x.lineWidth=1.6;x.strokeStyle=r.c==='acc'?acc:r.c;x.globalAlpha=a*.7;x.beginPath();x.arc(r.x,r.y,r.r,0,6.283);x.stroke()
        if(r.r>20){x.strokeStyle=T.cyan;x.globalAlpha=a*.5;x.beginPath();x.arc(r.x,r.y,r.r-20,0,6.283);x.stroke()}x.globalAlpha=1}
      if(!rm)raf=requestAnimationFrame(fr)}
    if(!rm)raf=requestAnimationFrame(fr)
    return()=>{cancelAnimationFrame(raf);removeEventListener('resize',size);removeEventListener('pointermove',mv);removeEventListener('pointerdown',dn);removeEventListener('neuron:burst',ev);document.removeEventListener('pointerleave',lv)}
  },[])
  return(<><div className="solar"/>{['sun','auth','verify','scan','ok','dash'].map(k=><div key={k} className={'sc sc-'+k}/>)}<TechnicalGrid/><canvas ref={ref} className="cosmos"/><div className="grain"/></>)}
