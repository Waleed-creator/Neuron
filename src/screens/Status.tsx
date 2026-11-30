import {Screen,NeuronLogo,Btn} from '../components/ui'
// While NEURON checks with its core who is signed in. It is also the picture GNOME shows
// at the next login (main.js), so a new session never starts on an old screen.
export function Securing(){
  return(<Screen><div className="welcome" role="status" aria-live="polite">
    <div className="bootlogo"><NeuronLogo size={88}/></div>
    <p className="boottext">Securing your session…</p>
  </div></Screen>)}

export function CoreDown({retry}:{retry:()=>void}){
  return(<Screen><div className="welcome" style={{maxWidth:470}}>
    <NeuronLogo size={96}/>
    <h1 style={{marginTop:22}}>NEURON's core is not answering</h1>
    <p className="sub">The core keeps your account and data. It starts with your session and restarts itself; try again in a moment.</p>
    <div style={{marginTop:26}}><Btn onClick={retry}>Try again</Btn></div>
  </div></Screen>)}
