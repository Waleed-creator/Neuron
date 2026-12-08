import {Screen,OrbLogo,Btn} from '../components/ui'
import Orb from '../components/Orb'
// While NEURON checks with its core who is signed in, the first screen is put together behind
// it (App.tsx). Its orb is the home's, in the same place and size: when that screen has come in,
// with the text gone (going), this one fades over it and the home's orb stays.
export function Securing({going=false}:{going?:boolean}){
  return(<Screen cls="full"><div className={'securing'+(going?' going':'')} role="status" aria-live="polite">
    <Orb size={320}/>
    <p className="boottext">Securing your session…</p>
  </div></Screen>)}

export function CoreDown({retry}:{retry:()=>void}){
  return(<Screen><div className="welcome" style={{maxWidth:470}}>
    <OrbLogo size={80}/>
    <h1 style={{marginTop:22}}>NEURON's core is not answering</h1>
    <p className="sub">The core keeps your account and data. It starts with your session and restarts itself; try again in a moment.</p>
    <div style={{marginTop:26}}><Btn onClick={retry}>Try again</Btn></div>
  </div></Screen>)}
