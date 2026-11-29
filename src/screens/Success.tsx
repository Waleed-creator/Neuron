import {useEffect} from 'react'
import {motion} from 'framer-motion'
import {Screen,Glass,Stack,Rise,Btn} from '../components/ui'
import {Go} from '../types'
export default function Success({go}:{go:Go}){
  useEffect(()=>{const t=setTimeout(()=>dispatchEvent(new CustomEvent('neuron:burst',{detail:{x:innerWidth/2,y:innerHeight/2-60}})),500);return()=>clearTimeout(t)},[])
  return(<Screen><div className="mid"><Glass><Stack>
    <Rise><div className="okwrap">
      {[0,1,2].map(i=><motion.span key={i} className="ringx" initial={{scale:.6,opacity:.7}} animate={{scale:2.2,opacity:0}} transition={{duration:2.2,delay:.4+i*.5,ease:'easeOut'}}/>)}
      <svg viewBox="0 0 120 120" width="150" height="150" fill="none" stroke="#159B69" strokeLinecap="round" style={{filter:'drop-shadow(0 6px 16px rgba(21,155,105,.35))'}}>
        <motion.circle cx="60" cy="60" r="54" strokeWidth="3" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:1,delay:.2}}/>
        <motion.path d="M36 62l16 16 32-34" strokeWidth="6" strokeLinejoin="round" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:.6,delay:1}}/></svg></div></Rise>
    <Rise><h1 style={{marginTop:18}}>Mobile device connected</h1></Rise>
    <Rise><p className="sub">Your phone can now approve sensitive actions on this computer.</p></Rise>
    <Rise style={{marginTop:22}}><Btn full onClick={()=>go('dash')}>Continue to NEURON →</Btn></Rise>
  </Stack></Glass></div></Screen>)}
