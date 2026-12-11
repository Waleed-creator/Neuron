import {Screen,AppLogo,Btn} from '../components/ui'
import {useSyncExternalStore} from 'react'
import darkAvatar from '../../neuron/assets/startup/dark-avatar.webp'
import darkEyes from '../../neuron/assets/startup/dark-eyes.webp'
import lightAvatar from '../../neuron/assets/startup/light-avatar.webp'
import lightEyes from '../../neuron/assets/startup/light-eyes.webp'

function subscribeTheme(update:()=>void){
  addEventListener('neuron-theme',update)
  return ()=>removeEventListener('neuron-theme',update)
}
const isLight=()=>document.documentElement.dataset.theme==='light'

// While NEURON checks with its core who is signed in, the first screen is put together behind
// it (App.tsx).
export function Securing(){
  const light=useSyncExternalStore(subscribeTheme,isLight)
  return(<main className="screen full"><div className="securing" role="status" aria-live="polite">
    <div className="loading-avatar" aria-hidden="true">
      <img src={light?lightAvatar:darkAvatar} alt=""/>
      <img className="loading-eyes" src={light?lightEyes:darkEyes} alt=""/>
    </div>
    <p className="boottext">Securing your session…</p>
  </div></main>)}

export function CoreDown({retry}:{retry:()=>void}){
  return(<Screen><div className="welcome" style={{maxWidth:470}}>
    <AppLogo size={80}/>
    <h1 style={{marginTop:22}}>NEURON's core is not answering</h1>
    <p className="sub">The core keeps your account and data. It starts with your session and restarts itself; try again in a moment.</p>
    <div style={{marginTop:26}}><Btn onClick={retry}>Try again</Btn></div>
  </div></Screen>)}
