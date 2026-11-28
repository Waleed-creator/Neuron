import {motion} from 'framer-motion'
import {Screen,NeuronLogo,Btn,ElectricSignal,SystemStatus,ease} from '../components/ui'
import {Go} from '../types'
const Word=({children,d,grad}:{children:string;d:number;grad?:boolean})=>(
  <span className="ln"><motion.span className={grad?'grad':''} style={{display:'block'}} initial={{y:'110%',opacity:0}} animate={{y:0,opacity:1}} transition={{delay:d,duration:.9,ease}}>{children}</motion.span></span>)
export default function Welcome({go}:{go:Go}){
  return(<Screen><div className="welcome">
    <NeuronLogo size={108}/>
    <motion.div className="tag" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay:.9}}><span className="sd a"/>NEURON CORE · INITIALIZATION READY</motion.div>
    <h1 className="lead"><Word d={1.1}>Your Intelligence.</Word><Word d={1.3} grad>Your Control.</Word></h1>
    <motion.p className="sub" style={{maxWidth:470}} initial={{opacity:0}} animate={{opacity:1}} transition={{delay:1.9}}>NEURON is a personal AI assistant that lives on your desktop and answers only to you. Every session is signed by your phone.</motion.p>
    <motion.div style={{display:'flex',gap:14,marginTop:32,flexWrap:'wrap',justifyContent:'center'}} initial={{opacity:0,y:20}} animate={{opacity:1,y:0}} transition={{delay:2.1,duration:.7,ease}}>
      <Btn onClick={()=>go('register')}>Get Started →</Btn><Btn v="g" onClick={()=>go('signin')}>Sign In</Btn></motion.div>
    <motion.div style={{marginTop:40,display:'grid',gap:10,justifyItems:'center'}} initial={{opacity:0}} animate={{opacity:1}} transition={{delay:2.6}}>
      <ElectricSignal w={240}/>
      <SystemStatus items={[['SECURE ENVIRONMENT','ACTIVE'],['ENCRYPTED CONNECTION','TLS 1.3'],['PROTOCOL','MASTER/SLAVE','a']]}/>
    </motion.div>
    <p className="hint">MOVE YOUR CURSOR TO PROBE THE GRID · CLICK TO SEND A PULSE</p>
  </div></Screen>)}
