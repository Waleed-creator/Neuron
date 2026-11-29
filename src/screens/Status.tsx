import {Screen,NeuronLogo,Btn} from '../components/ui'
// While NEURON waits for its core, and when the core does not answer.
export function Starting(){
  return(<Screen><div className="welcome">
    <NeuronLogo size={96}/>
    <p className="sub">Starting NEURON…</p>
  </div></Screen>)}

export function CoreDown({retry}:{retry:()=>void}){
  return(<Screen><div className="welcome" style={{maxWidth:470}}>
    <NeuronLogo size={96}/>
    <h1 style={{marginTop:22}}>NEURON's core is not answering</h1>
    <p className="sub">The core keeps your account and data. It starts with your session and restarts itself; try again in a moment.</p>
    <div style={{marginTop:26}}><Btn onClick={retry}>Try again</Btn></div>
  </div></Screen>)}
