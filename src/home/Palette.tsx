import {useLayoutEffect,useMemo,useRef,useState} from 'react'
import {motion} from 'framer-motion'
import {Icon,ease} from '../components/ui'
import {Module} from './modules'
import {search} from './search'

// Ctrl+K: find any part of NEURON by typing. Arrows move, Enter opens, Esc closes.
export default function Palette({modules,choose,close}:{modules:Module[];choose:(m:Module)=>void;close:()=>void}){
  const [query,setQuery]=useState(''),[at,setAt]=useState(0)
  const found=useMemo(()=>search(modules,query),[modules,query])
  const pick=found[Math.min(at,found.length-1)]
  const selected=useRef<HTMLLIElement>(null)
  const keyboard=useRef(true)
  useLayoutEffect(()=>{
    if(keyboard.current)selected.current?.scrollIntoView({block:'nearest'})
  },[pick,query])
  const key=(e:React.KeyboardEvent)=>{
    const n=found.length
    if((e.key==='ArrowDown'||e.key==='ArrowUp')&&n){e.preventDefault();keyboard.current=true;setAt(i=>(Math.min(i,n-1)+(e.key==='ArrowDown'?1:-1)+n)%n)}
    else if(e.key==='Enter'&&pick){e.preventDefault();choose(pick)}
    else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}
  }
  return(<>
    <motion.div className="scrim" onClick={close} initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} transition={{duration:.15}}/>
    <motion.div className="pal glass" role="dialog" aria-modal="true" aria-label="Search NEURON" onKeyDown={key}
      initial={{opacity:0,scale:.97}} animate={{opacity:1,scale:1}} exit={{opacity:0,scale:.97,transition:{duration:.12}}} transition={{duration:.18,ease}}>
      <div className="q"><Icon n="search" s={18}/>
        <input autoFocus value={query} onChange={e=>{keyboard.current=true;setQuery(e.target.value);setAt(0)}} placeholder="Search NEURON" aria-label="Search NEURON"
          role="combobox" aria-expanded="true" aria-controls="pal-list" aria-activedescendant={pick?`pal-${pick.id}`:undefined}/>
        <kbd>Esc</kbd></div>
      {found.length
        ?<ul id="pal-list" role="listbox" aria-label="Results">{found.map((m,i)=>
          <li key={m.id} ref={m===pick?selected:null} id={`pal-${m.id}`} role="option" aria-selected={m===pick} onClick={()=>choose(m)} onMouseMove={()=>{keyboard.current=false;setAt(i)}}>
            <span className="ni"><Icon n={m.icon} s={18}/></span>{m.label}</li>)}</ul>
        :<p className="none" role="status">Nothing matches “{query.trim()}”.</p>}
    </motion.div>
  </>)}
