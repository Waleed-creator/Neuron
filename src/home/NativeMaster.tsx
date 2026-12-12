import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import MasterWindow from './MasterWindow'
import {reveal,type MasterStart} from './motion'

// The native tool window has no Home, model, startup route or second sign-in flow.
export default function NativeMaster(){
  const [start,setStart]=useState<MasterStart|null>(null)
  const [closing,setClosing]=useState(false)
  const layer=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const bridge=window.neuron!
    const off=bridge.onMasterStart(data=>{setClosing(false);setStart(data)})
    bridge.master('listening')
    return off
  },[])
  useLayoutEffect(()=>{
    if(!start)return
    const bridge=window.neuron!
    let motion:Animation|undefined
    const panel=layer.current!
    panel.style.visibility=start.shell?'visible':'hidden'
    const show=()=>{
      if(!start.shell){motion=reveal(panel,start.mouth);panel.style.visibility='visible'}
    }
    const offAction=bridge.onMasterAction(action=>{
      if(action!=='return')return
      setClosing(true)
      if(start.shell)return
      if(motion?.playState==='running'){
        motion.reverse()
        motion.finished.then(()=>bridge.master('reversed')).catch(()=>{})
      }else bridge.master('snapshot')
    })
    const off=bridge.onMasterShown(show)
    // The page has committed. A previously shown hidden window may suspend rAF
    // until mapped; GNOME waits for the maximized surface allocation before reveal.
    bridge.master('painted')
    return ()=>{motion?.cancel();off();offAction()}
  },[start])
  if(!start)return null
  const command=window.neuron!.master
  return <div className="tool-layer" ref={layer}><MasterWindow user={start.user} initial={start.initial} prepared={false} inactive={closing}
    close={()=>command('close')} actions={{lock:()=>window.neuron?.lockScreen(), signOut:()=>command('signOut'),
      signedOut:()=>command('signedOut'),newRecoveryKey:()=>command('newRecoveryKey')}}/></div>
}
