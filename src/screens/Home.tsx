import {useEffect,useRef,useState} from 'react'
import {AnimatePresence,motion} from 'framer-motion'
import {Icon,NeuronLogo,ease} from '../components/ui'
import {User} from '../lib/core'
import {HomeActions,Module,MODULES} from '../home/modules'
import Palette from '../home/Palette'

// NEURON's home: the robot logo as a hologram in the middle of the desktop. Clicking it
// (or Space / Enter) opens the command ring; a node opens its panel over the home.
// Ctrl+K (or the Search button) finds any node by typing.

const RING_RADIUS=230
// The hint under the core shows until the ring has been opened once.
const HINT_SEEN='neuron.home.ringOpened'
const nodeAt=(i:number,n:number)=>{const a=(-90+i*360/n)*Math.PI/180;return{x:Math.cos(a)*RING_RADIUS,y:Math.sin(a)*RING_RADIUS}}

// Hours and minutes, updated on the minute (one timer a minute, nothing in between).
function Clock(){
  const [now,setNow]=useState(()=>new Date())
  useEffect(()=>{
    let t=0
    const tick=()=>{setNow(new Date());t=window.setTimeout(tick,60000-Date.now()%60000)}
    t=window.setTimeout(tick,60000-Date.now()%60000)
    return()=>clearTimeout(t)
  },[])
  return(<div className="clock">
    <b>{now.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</b>
    <span>{now.toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'})}</span>
  </div>)}

// The rings, glow and scan line are CSS loops on transform and opacity only (cheap for the
// GPU); they pause when NEURON is idle or covered (lib/idle.ts, lib/visibility.ts).
function HoloCore({open,toggle}:{open:boolean;toggle:()=>void}){
  return(<button className={'holo'+(open?' open':'')} onClick={toggle} aria-haspopup="menu" aria-expanded={open}
    aria-label={open?'Close the NEURON menu':'Open the NEURON menu'}>
    <span className="glow"/>
    <svg className="rings" viewBox="0 0 320 320" aria-hidden>
      <g className="r1"><circle cx="160" cy="160" r="150" strokeDasharray="2 9"/></g>
      <g className="r2"><circle cx="160" cy="160" r="128" strokeDasharray="70 24 6 24"/></g>
      <g className="r3"><circle cx="160" cy="160" r="106" strokeDasharray="160 506"/></g>
      <circle className="r4" cx="160" cy="160" r="92"/>
    </svg>
    <span className="scan"/>
    <NeuronLogo size={112}/>
  </button>)}

function CommandRing({modules,choose,close}:{modules:Module[];choose:(m:Module)=>void;close:()=>void}){
  const refs=useRef<(HTMLButtonElement|null)[]>([])
  useEffect(()=>{refs.current[0]?.focus()},[])
  const move=(e:React.KeyboardEvent,i:number)=>{
    const n=modules.length
    const to={ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:n-1}[e.key]
    if(to!==undefined){e.preventDefault();refs.current[(to+n)%n]?.focus()}
    else if(e.key==='Escape'){e.preventDefault();close()}
  }
  return(<div className="ring" role="menu" aria-label="NEURON">
    <svg className="spokes" viewBox="-280 -280 560 560" aria-hidden>
      {modules.map((m,i)=>{const p=nodeAt(i,modules.length),f=150/RING_RADIUS,g=(RING_RADIUS-46)/RING_RADIUS
        return <motion.line key={m.id} x1={p.x*f} y1={p.y*f} x2={p.x*g} y2={p.y*g}
          initial={{pathLength:0,opacity:0}} animate={{pathLength:1,opacity:1}} exit={{opacity:0,transition:{duration:.12}}} transition={{duration:.3,delay:i*.03}}/>})}
    </svg>
    {modules.map((m,i)=>{const p=nodeAt(i,modules.length)
      return <motion.button key={m.id} ref={el=>{refs.current[i]=el}} role="menuitem" className="node"
        initial={{x:0,y:0,opacity:0,scale:.6}} animate={{x:p.x,y:p.y,opacity:1,scale:1}}
        exit={{x:0,y:0,opacity:0,scale:.6,transition:{duration:.18}}} transition={{duration:.32,delay:i*.03,ease}}
        onClick={()=>choose(m)} onKeyDown={e=>move(e,i)}>
        <span className="ni"><Icon n={m.icon} s={22}/></span><span className="nl">{m.label}</span>
      </motion.button>})}
  </div>)}

function Panel({module,user,actions,close}:{module:Module;user:User;actions:HomeActions;close:()=>void}){
  const closeRef=useRef<HTMLButtonElement>(null)
  useEffect(()=>{closeRef.current?.focus()},[])
  return(<motion.aside className="panel glass" role="dialog" aria-label={module.label}
    initial={{opacity:0,x:40}} animate={{opacity:1,x:0}} exit={{opacity:0,x:40,transition:{duration:.18}}} transition={{duration:.3,ease}}
    onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close()}}}>
    <header><span className="ni"><Icon n={module.icon} s={20}/></span><h2>{module.label}</h2>
      <button ref={closeRef} className="x" onClick={close} aria-label={`Close ${module.label}`}><Icon n="close" s={18}/></button></header>
    <div className="pbody">{module.panel?.({user,actions})}</div>
  </motion.aside>)}

export default function Home({user,actions}:{user:User;actions:HomeActions}){
  const [ring,setRing]=useState(false),[active,setActive]=useState<Module|null>(null)
  const [hint,setHint]=useState(()=>!localStorage.getItem(HINT_SEEN))
  const [palette,setPalette]=useState(false)
  const coreRef=useRef<HTMLDivElement>(null)
  const focusCore=()=>coreRef.current?.querySelector<HTMLButtonElement>('.holo')?.focus()
  // Space works at once: the core has the keyboard when the home appears.
  useEffect(()=>{focusCore()},[])
  // Esc in the palette gives the keyboard back to where it was.
  const back=useRef<HTMLElement|null>(null),paletteOpen=useRef(false)
  paletteOpen.current=palette
  const openPalette=()=>{if(paletteOpen.current)return;back.current=document.activeElement as HTMLElement|null;setPalette(true)}
  const closePalette=()=>{setPalette(false);if(back.current?.isConnected)back.current.focus();else focusCore()}
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openPalette()}}
    addEventListener('keydown',onKey)
    return()=>removeEventListener('keydown',onKey)
  },[])
  const openRing=()=>{setActive(null);setRing(true);if(hint){localStorage.setItem(HINT_SEEN,'1');setHint(false)}}
  const closeRing=()=>{setRing(false);focusCore()}
  const choose=(m:Module)=>{setRing(false);if(m.run)m.run(actions);else setActive(m)}
  const closePanel=()=>{setActive(null);setRing(true)}
  return(<main className="home">
    <header className="topbar"><span className="brand">NEURON</span><div className="who">
      <button className="find" onClick={openPalette} aria-keyshortcuts="Control+K"><Icon n="search" s={16}/>Search<kbd>Ctrl K</kbd></button>
      <Clock/><span className="user"><Icon n="user" s={16}/>{user.name}</span></div></header>
    {/* A click on the empty home closes the ring. */}
    <div className="backdrop" onClick={()=>ring&&closeRing()}/>
    <div className="stage" ref={coreRef}>
      <HoloCore open={ring} toggle={()=>ring?closeRing():openRing()}/>
      <AnimatePresence>{ring&&<CommandRing key="ring" modules={MODULES} choose={choose} close={closeRing}/>}</AnimatePresence>
    </div>
    {hint&&!ring&&<p className="hint">Click the core or press Space</p>}
    <AnimatePresence>{active&&<Panel key={active.id} module={active} user={user} actions={actions} close={closePanel}/>}</AnimatePresence>
    <AnimatePresence>{palette&&<Palette key="palette" modules={MODULES} close={closePalette} choose={m=>{setPalette(false);choose(m)}}/>}</AnimatePresence>
  </main>)}
