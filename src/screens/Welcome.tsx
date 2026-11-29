import {Screen,NeuronLogo,Btn} from '../components/ui'
import {Go} from '../types'
// The first screen, until NEURON is set up on this computer.
export default function Welcome({go}:{go:Go}){
  return(<Screen><div className="welcome">
    <NeuronLogo size={112}/>
    <h1 className="lead">Your Intelligence.<br/><span className="grad">Your Control.</span></h1>
    <p className="sub" style={{maxWidth:470}}>NEURON is a personal AI assistant that lives on your desktop and answers only to you.</p>
    <div style={{display:'flex',gap:14,marginTop:32,flexWrap:'wrap',justifyContent:'center'}}>
      <Btn onClick={()=>go('setup')}>Get Started →</Btn></div>
  </div></Screen>)}
