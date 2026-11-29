import {useEffect,useState} from 'react'
import {AnimatePresence,motion} from 'framer-motion'
import {Screen,Glass,Icon,NeuronLogo,ease,rise,stagger} from '../components/ui'
import {User} from '../lib/core'

// The assistant's core, at rest. It stays still until the assistant is connected and has
// something to show, so an idle desktop costs nothing.
function Core(){
  return(<div className="core" style={{color:'#1B2230'}}>
    <svg viewBox="0 0 320 320" fill="none" stroke="currentColor">
      <defs><radialGradient id="cg"><stop offset="0" stopColor="currentColor" stopOpacity=".45"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient></defs>
      <circle cx="160" cy="160" r="150" fill="url(#cg)" stroke="none"/>
      <circle cx="160" cy="160" r="142" strokeOpacity=".4" strokeDasharray="2 10"/>
      <polygon points="160,38 266,99 266,221 160,282 54,221 54,99" strokeOpacity=".5"/>
      <circle cx="160" cy="160" r="96" strokeOpacity=".8" strokeDasharray="60 30 10 30" strokeWidth="2"/>
      <circle cx="160" cy="160" r="66" strokeOpacity=".6" fill="rgba(255,255,255,.75)"/>
      <g stroke="none" fill="currentColor">{Array.from({length:17},(_,i)=>{const h=40*((.5+Math.abs(Math.sin(i*1.3)))*.3+.15)
        return <rect key={i} x={160-8*8+i*8-2} y={160-h/2} width="4" height={h} rx="2"/>})}</g>
    </svg>
    <p className="mono" style={{fontSize:11,letterSpacing:'.2em',color:'var(--mu)',marginBottom:12}}>ASSISTANT NOT CONNECTED YET</p>
  </div>)}

function Palette({onClose}:{onClose:()=>void}){
  const [q,setQ]=useState('')
  return(<motion.div className="pal" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onClick={onClose}>
    <motion.div initial={{y:-20,scale:.96}} animate={{y:0,scale:1}} exit={{y:-10,scale:.98}} onClick={e=>e.stopPropagation()}>
      <Glass><input autoFocus placeholder="Type a command…" value={q} onChange={e=>setQ(e.target.value)}/>
        <ul><li>The assistant is not connected yet.</li></ul></Glass></motion.div></motion.div>)}

const greeting=()=>{const h=new Date().getHours();return h>=5&&h<12?'Good morning':h>=12&&h<17?'Good afternoon':'Good evening'}

export default function Dashboard({user,signOut,openSettings}:{user:User;signOut:()=>void;openSettings:()=>void}){
  const [pal,setPal]=useState(false)
  useEffect(()=>{const k=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setPal(p=>!p)}if(e.key==='Escape')setPal(false)};addEventListener('keydown',k);return()=>removeEventListener('keydown',k)},[])
  const nav=[['home','Home'],['chat','Assistant'],['grid','Modules'],['shield','Security'],['gear','Settings']]
  return(<Screen cls="full"><div className="dash">
    <motion.div className="side" initial={{x:-84}} animate={{x:0}} transition={{duration:.7,ease}}>
      <NeuronLogo size={34}/>
      <div style={{height:14}}/>
      {nav.map(([i,l],k)=><button key={i} className={k===0?'on':''} title={l} onClick={i==='gear'?openSettings:undefined}>{k===0&&<motion.span layoutId="nav" className="pillx"/>}<Icon n={i}/></button>)}
      <button style={{marginTop:'auto'}} title="Sign out" onClick={signOut}><Icon n="power"/></button>
    </motion.div>
    <motion.div className="main" variants={stagger} initial="hidden" animate="show">
      <motion.div className="hd" variants={rise}><h1 style={{fontSize:30}}>{greeting()}, {user.name}</h1></motion.div>
      <motion.div variants={rise} style={{gridColumn:'1/-1'}}><Glass className="card core"><Core/></Glass></motion.div>
      <motion.div variants={rise} style={{gridColumn:'1/-1'}}><Glass className="card cmd" onClick={()=>setPal(true)} style={{cursor:'text'}}><Icon n="search" s={18}/>Ask NEURON anything, or run a command…<kbd>Ctrl K</kbd></Glass></motion.div>
    </motion.div>
  </div><AnimatePresence>{pal&&<Palette onClose={()=>setPal(false)}/>}</AnimatePresence></Screen>)}
