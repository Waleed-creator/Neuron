import {useEffect,useState} from 'react'
import {AnimatePresence,motion} from 'framer-motion'
import {Screen,Glass,Stack,Rise,Chip,Icon,Decrypt,ease,rise,stagger} from '../components/ui'
import {Go,User} from '../types'

type Mode='idle'|'listen'|'think'
function Core({mode}:{mode:Mode}){
  const amp=mode==='idle'?.3:mode==='listen'?1:.65
  return(<div className="core" style={{color:mode==='think'?'#7655E8':mode==='listen'?'#00BFEA':'#1B2230'}}>
    <svg viewBox="0 0 320 320" fill="none" stroke="currentColor">
      <defs><radialGradient id="cg"><stop offset="0" stopColor="currentColor" stopOpacity=".45"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient></defs>
      <motion.circle cx="160" cy="160" r="150" fill="url(#cg)" stroke="none" animate={{scale:[.92,1.05,.92]}} transition={{duration:mode==='idle'?5:2,repeat:Infinity}} style={{transformOrigin:'160px 160px'}}/>
      <g className="spin" style={{['--d' as any]:'48s'}}><circle cx="160" cy="160" r="142" strokeOpacity=".4" strokeDasharray="2 10"/></g>
      <g className="spin rev" style={{['--d' as any]:'32s'}}><polygon points="160,38 266,99 266,221 160,282 54,221 54,99" strokeOpacity=".5"/></g>
      <g className="spin" style={{['--d' as any]:mode==='think'?'7s':'20s'}}><circle cx="160" cy="160" r="96" strokeOpacity=".8" strokeDasharray="60 30 10 30" strokeWidth="2"/></g>
      <circle cx="160" cy="160" r="66" strokeOpacity=".6" fill="rgba(255,255,255,.75)"/>
      <g stroke="none" fill="currentColor">{Array.from({length:17},(_,i)=>(
        <motion.rect key={i} x={160-8*8+i*8-2} y="140" width="4" height="40" rx="2" style={{transformBox:'fill-box',transformOrigin:'center'}}
          animate={{scaleY:[.15,(.5+Math.abs(Math.sin(i*1.3)))*amp+.15,.2]}} transition={{duration:1.1+(i%5)*.15,repeat:Infinity,delay:i*.05,ease:'easeInOut'}}/>))}</g>
    </svg>
    <p className="mono" style={{fontSize:11,letterSpacing:'.2em',color:'var(--mu)',marginBottom:12}}>{mode==='idle'?'STANDING BY':mode==='listen'?'LISTENING':'PROCESSING'}</p>
  </div>)}

const CMDS=['Open system status','Link a new device','Review audit log','Revoke trusted device','Lock NEURON now','Change theme']
function Palette({onClose}:{onClose:()=>void}){
  const [q,setQ]=useState(''),l=CMDS.filter(c=>c.toLowerCase().includes(q.toLowerCase()))
  return(<motion.div className="pal" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onClick={onClose}>
    <motion.div initial={{y:-20,scale:.96}} animate={{y:0,scale:1}} exit={{y:-10,scale:.98}} onClick={e=>e.stopPropagation()}>
      <Glass tilt={0}><input autoFocus placeholder="Type a command…" value={q} onChange={e=>setQ(e.target.value)}/>
        <ul>{l.map((c,i)=><li key={c} className={i===0?'h':''} onClick={onClose}>{c}<span className="mono" style={{fontSize:11}}>MOCK</span></li>)}{!l.length&&<li>No commands found</li>}</ul></Glass></motion.div></motion.div>)}

export default function Dashboard({go,user}:{go:Go;user:User}){
  const [mode,setMode]=useState<Mode>('idle'),[pal,setPal]=useState(false),[sec,setSec]=useState(12*3600-1),[bars,setBars]=useState(()=>Array.from({length:28},()=>20+Math.random()*60))
  useEffect(()=>{const t=setInterval(()=>setSec(s=>s-1),1000),b=setInterval(()=>setBars(a=>[...a.slice(1),20+Math.random()*70]),900);return()=>{clearInterval(t);clearInterval(b)}},[])
  useEffect(()=>{const k=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setPal(p=>!p)}if(e.key==='Escape')setPal(false)};addEventListener('keydown',k);return()=>removeEventListener('keydown',k)},[])
  const h=Math.floor(sec/3600),m=String(Math.floor(sec%3600/60)).padStart(2,'0'),s=String(sec%60).padStart(2,'0')
  const nav=[['home','Home'],['chat','Assistant'],['grid','Modules'],['shield','Security'],['gear','Settings']]
  const feed=[['Mobile approval verified','now'],['Session bound to Pixel 8','now'],['Email verified','2m'],['New desktop registered','2m']]
  return(<Screen cls="full"><div className="dash">
    <motion.div className="side" initial={{x:-84}} animate={{x:0}} transition={{duration:.7,ease}}>
      <svg width="30" height="30" viewBox="0 0 150 150" fill="none"><path d="M52 104V46l46 58V46" stroke="#202735" strokeWidth="10" strokeLinejoin="round" strokeLinecap="round"/><circle cx="52" cy="46" r="8" fill="#FF9F1C"/><circle cx="98" cy="104" r="8" fill="#00BFEA"/></svg>
      <div style={{height:14}}/>
      {nav.map(([i,l],k)=><button key={i} className={k===0?'on':''} title={l}>{k===0&&<motion.span layoutId="nav" className="pillx"/>}<Icon n={i}/></button>)}
      <button style={{marginTop:'auto'}} title="Secure logout" onClick={()=>go('welcome')}><Icon n="power"/></button>
    </motion.div>
    <motion.div className="main" variants={stagger} initial="hidden" animate="show">
      <motion.div className="hd" variants={rise}><div><div className="eyebrow" style={{marginBottom:6}}>SESSION ESTABLISHED · SECURITY PROTOCOL ACTIVE</div><h1 style={{fontSize:30}}><Decrypt text={`Good evening, ${user.name}`} delay={400}/></h1></div><Chip tone="ok">PIXEL 8 · LINKED</Chip></motion.div>
      <motion.div variants={rise} style={{gridRow:'span 2'}}><Glass className="card core" tilt={3} style={{height:'100%'}}><Core mode={mode}/>
        <div className="modes">{(['idle','listen','think'] as Mode[]).map(m=><button key={m} className={mode===m?'on':''} onClick={()=>setMode(m)}>{mode===m&&<motion.span layoutId="md" style={{position:'absolute',inset:0,borderRadius:99,background:'rgba(255,159,28,.16)'}}/>}<span style={{position:'relative'}}>{m.toUpperCase()}</span></button>)}</div></Glass></motion.div>
      <motion.div variants={rise}><Glass className="card"><h3>Security</h3>
        <div className="li">Master<b>This desktop</b></div><div className="li">Slave<b>Pixel 8</b></div><div className="li">Session expires<b className="mono">{h}:{m}:{s}</b></div><div className="li">Trust level<b style={{color:'var(--ok)'}}>High</b></div></Glass></motion.div>
      <motion.div variants={rise}><Glass className="card"><h3>Live telemetry</h3><div className="bars">{bars.map((v,i)=><motion.i key={i} animate={{height:v+'%'}} transition={{duration:.8,ease}}/>)}</div>
        <p className="mono" style={{fontSize:11,color:'var(--mu)',marginTop:10}}>MOCK DATA · NEURAL LOAD</p></Glass></motion.div>
      <motion.div variants={rise}><Glass className="card"><h3>Activity</h3><div className="feed">{feed.map(([t,w])=><div key={t}><b>{t}</b><time>{w}</time></div>)}</div></Glass></motion.div>
      <motion.div variants={rise} style={{gridColumn:'1/-1'}}><Glass className="card cmd" tilt={0} onClick={()=>setPal(true)} style={{cursor:'text'}}><Icon n="search" s={18}/>Ask NEURON anything, or run a command…<kbd>Ctrl K</kbd></Glass></motion.div>
    </motion.div>
  </div><AnimatePresence>{pal&&<Palette onClose={()=>setPal(false)}/>}</AnimatePresence></Screen>)}
