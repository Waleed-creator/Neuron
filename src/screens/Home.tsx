import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {AnimatePresence,motion} from 'framer-motion'
import {Icon,ease} from '../components/ui'
import HomeGrid from '../components/HomeGrid'
import DesktopAvatar from '../components/DesktopAvatar'
import {User} from '../lib/core'
import {HomeActions,Module,MODULES} from '../home/modules'
import Palette from '../home/Palette'

// NEURON's home: NEURON's avatar in the middle of the desktop. Clicking it
// (or Space / Enter) opens the command ring; a node opens its panel over the home.
// Ctrl+K finds any node by typing.

// The SVG and the buttons share percentage coordinates in the responsive ring.
function nodeAt(index:number,count:number,radius:number){
  const angle=(-90+index*360/count)*Math.PI/180
  return {x:50+radius*Math.cos(angle),y:50+radius*Math.sin(angle)}
}

// Opened from the keyboard, the first node gets the keyboard. Opened with the mouse, no node
// is lit: the ring itself has the keyboard, and an arrow key moves onto a node.
function CommandRing({modules,byKeyboard,choose,close}:{modules:Module[];byKeyboard:boolean;choose:(m:Module)=>void;close:()=>void}){
  const refs=useRef<(HTMLButtonElement|null)[]>([]),ringRef=useRef<HTMLDivElement>(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the keyboard goes there once, when the ring opens
  useEffect(()=>{(byKeyboard?refs.current[0]:ringRef.current)?.focus()},[])
  const n=modules.length
  const move=(e:React.KeyboardEvent,i:number)=>{
    const to={ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:n-1}[e.key]
    if(to!==undefined){e.preventDefault();refs.current[(to+n)%n]?.focus()}
    else if(e.key==='Escape'){e.preventDefault();close()}
  }
  // Keys on the ring itself (no node has the keyboard yet); a node's own keys bubble up here too.
  const ringKey=(e:React.KeyboardEvent)=>{
    if(e.target!==e.currentTarget)return
    const to={ArrowRight:0,ArrowDown:0,Home:0,ArrowLeft:n-1,ArrowUp:n-1,End:n-1}[e.key]
    if(to!==undefined){e.preventDefault();refs.current[to]?.focus()}
    else if(e.key==='Escape'){e.preventDefault();close()}
  }
  return(<div className="ring" role="menu" aria-label="NEURON" tabIndex={-1} ref={ringRef} onKeyDown={ringKey}>
    <svg className="spokes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      {modules.map((m,i)=>{const start=nodeAt(i,n,39),end=nodeAt(i,n,46)
        return <motion.line key={m.id} x1={start.x} y1={start.y} x2={end.x} y2={end.y} vectorEffect="non-scaling-stroke"
          initial={{pathLength:0,opacity:0}} animate={{pathLength:1,opacity:1}} exit={{opacity:0,transition:{duration:.12}}} transition={{duration:.3,delay:i*.03}}/>})}
    </svg>
    {modules.map((m,i)=>{const start=nodeAt(i,n,39),end=nodeAt(i,n,50)
      return <motion.button key={m.id} ref={el=>{refs.current[i]=el}} role="menuitem" className="node"
        initial={{left:start.x+'%',top:start.y+'%',opacity:0,scale:.8}} animate={{left:end.x+'%',top:end.y+'%',opacity:1,scale:1}}
        exit={{left:start.x+'%',top:start.y+'%',opacity:0,scale:.8,transition:{duration:.18}}} transition={{duration:.32,delay:i*.03,ease}}
        onClick={()=>choose(m)} onKeyDown={e=>move(e,i)}>
        <span className="ni"><Icon n={m.icon} s={22}/></span><span className="nl">{m.label}</span>
      </motion.button>})}
  </div>)}

// close(byKeyboard): Esc or the close button pressed with Space/Enter, or a mouse click.
function Panel({module,user,actions,close}:{module:Module;user:User;actions:HomeActions;close:(byKeyboard:boolean)=>void}){
  const closeRef=useRef<HTMLButtonElement>(null)
  useEffect(()=>{closeRef.current?.focus()},[])
  return(<motion.aside className="panel glass" role="dialog" aria-label={module.label}
    initial={{opacity:0,x:40}} animate={{opacity:1,x:0}} exit={{opacity:0,x:40,transition:{duration:.18}}} transition={{duration:.3,ease}}
    onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close(true)}}}>
    <header><span className="ni"><Icon n={module.icon} s={20}/></span><h2>{module.label}</h2>
      <button ref={closeRef} className="x" onClick={e=>close(e.detail===0)} aria-label={`Close ${module.label}`}><Icon n="close" s={18}/></button></header>
    <div className="pbody">{module.panel?.({user,actions})}</div>
  </motion.aside>)}

export default function Home({user,actions,visible}:{user:User;actions:HomeActions;visible:boolean}){
  const [ring,setRing]=useState(false),[active,setActive]=useState<Module|null>(null)
  const [palette,setPalette]=useState(false)
  const coreRef=useRef<HTMLDivElement>(null)
  const focusCore=()=>coreRef.current?.querySelector<HTMLButtonElement>('.holo')?.focus()
  // Space works at once: the core has the keyboard when the home appears.
  useEffect(()=>{if(visible)focusCore()},[visible])
  // Esc in the palette gives the keyboard back to where it was.
  const back=useRef<HTMLElement|null>(null),paletteOpen=useRef(false)
  // eslint-disable-next-line react-hooks/refs -- the latest value, for the key listener set up once below
  paletteOpen.current=palette
  const openPalette=()=>{if(paletteOpen.current)return;back.current=document.activeElement as HTMLElement|null;setPalette(true)}
  const closePalette=()=>{setPalette(false);if(back.current?.isConnected)back.current.focus();else focusCore()}
  useEffect(()=>{
    if(!visible)return
    const onKey=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openPalette()}}
    addEventListener('keydown',onKey)
    return()=>removeEventListener('keydown',onKey)
  },[visible])
  // Whether the ring was opened from the keyboard (see CommandRing).
  const [ringByKeyboard,setRingByKeyboard]=useState(false)
  const openRing=(byKeyboard:boolean)=>{setActive(null);setRingByKeyboard(byKeyboard);setRing(true)}
  const closeRing=()=>{setRing(false);focusCore()}
  const choose=(m:Module)=>{setRing(false);if(m.run)m.run(actions);else setActive(m)}
  const closePanel=(byKeyboard:boolean)=>{setActive(null);setRingByKeyboard(byKeyboard);setRing(true)}
  // NEURON's wallpaper picture waits until nothing is open over the core (main.js).
  const clear=visible&&!ring&&!active&&!palette
  useLayoutEffect(()=>{window.neuron?.homeClear(clear)},[clear])
  useLayoutEffect(()=>()=>window.neuron?.homeClear(false),[])
  return(<main className="home">
    <HomeGrid stage={coreRef}/>
    {/* A click on the empty home closes the ring. */}
    <div className="backdrop" onClick={()=>ring&&closeRing()}/>
    <div className="stage" ref={coreRef}>
      <DesktopAvatar visible={visible} open={ring} toggle={byKeyboard=>ring?closeRing():openRing(byKeyboard)}/>
      <AnimatePresence>{ring&&<CommandRing key="ring" modules={MODULES} byKeyboard={ringByKeyboard} choose={choose} close={closeRing}/>}</AnimatePresence>
    </div>
    <AnimatePresence>{active&&<Panel key={active.id} module={active} user={user} actions={actions} close={closePanel}/>}</AnimatePresence>
    <AnimatePresence>{palette&&<Palette key="palette" modules={MODULES} close={closePalette} choose={m=>{setPalette(false);choose(m)}}/>}</AnimatePresence>
  </main>)}
