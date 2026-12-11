import {useEffect,useEffectEvent,useLayoutEffect,useRef,useState} from 'react'
import HomeGrid from '../components/HomeGrid'
import DesktopAvatar from '../components/DesktopAvatar'
import {User} from '../lib/core'
import {HomeActions,Module,MODULES} from '../home/modules'
import Palette from '../home/Palette'
import MasterWindow from '../home/MasterWindow'
import {extensionModule,loadLibrary} from '../home/library'

export default function Home({user,actions,visible}:{user:User;actions:HomeActions;visible:boolean}){
  const [phase,setPhase]=useState<'home'|'master'|'return'>('home')
  const [initial,setInitial]=useState(''),[palette,setPalette]=useState(false)
  const stage=useRef<HTMLDivElement>(null),idle=useRef(true),landed=useRef(true)
  const [shortcutTools,setShortcutTools]=useState<Module[]>([])
  const [prepared,setPrepared]=useState(false)
  const hasOpened=useRef(false)
  useEffect(()=>{
    if(!visible||hasOpened.current)return
    const task=requestIdleCallback(()=>{if(!hasOpened.current)setPrepared(true)})
    return()=>cancelIdleCallback(task)
  },[visible])
  const focusCore=()=>stage.current?.querySelector('button')?.focus()
  function release(){if(idle.current&&landed.current)setPhase(p=>p==='return'?'home':p)}
  function returnHome(){
    setPalette(false)
    setPhase(p=>p==='master'?'return':p)
  }
  function open(id=''){
    if(phase!=='home')return
    hasOpened.current=true
    setPrepared(false)
    idle.current=false;landed.current=false
    setPalette(false);setInitial(id);setPhase('master')
    window.neuron?.master('open')
  }
  function close(){returnHome();window.neuron?.master('close')}
  useEffect(()=>window.neuron?.onMasterClosed(returnHome),[])
  useLayoutEffect(()=>{
    if(phase!=='return')return
    const stageElement=stage.current!
    // Read the new computed transform so getAnimations includes the return transition.
    void getComputedStyle(stageElement).transform
    let live=true
    Promise.allSettled(stageElement.getAnimations().map(a=>a.finished)).then(()=>{
      if(live){landed.current=true;release()}
    })
    return()=>{live=false}
  },[phase])
  useEffect(()=>{if(visible&&phase==='home'&&!palette)focusCore()},[visible,phase,palette])
  useLayoutEffect(()=>{
    const button=stage.current!.querySelector('button')!
    const size=()=>stage.current?.style.setProperty('--dock-scale',String(40/Math.max(button.offsetWidth,1)))
    size()
    const resize=new ResizeObserver(size);resize.observe(button)
    return()=>resize.disconnect()
  },[])
  const key=useEffectEvent((e:KeyboardEvent)=>{
    if(!visible||phase!=='home'||palette)return
    const tools=()=>loadLibrary('neuron.library.'+user.id).installed.filter(e=>e.enabled)
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault();setShortcutTools(tools().map(extensionModule));setPalette(true)
    }else if(e.altKey&&e.shiftKey&&!e.ctrlKey&&!e.metaKey){
      const item=tools().find(i=>i.shortcut&&e.code==='Digit'+i.shortcut)
      if(item){e.preventDefault();open('extension/'+item.tool.id)}
    }
  })
  useEffect(()=>{const handle=(e:KeyboardEvent)=>key(e);addEventListener('keydown',handle);return()=>removeEventListener('keydown',handle)},[])
  const clear=visible&&phase==='home'&&!palette
  useLayoutEffect(()=>{window.neuron?.homeClear(clear)},[clear])
  useLayoutEffect(()=>()=>window.neuron?.homeClear(false),[])
  return <main className={'home phase-'+phase}>
    <HomeGrid stage={stage}/>
    <div className="master-surface" aria-hidden="true"/>
    <div className="stage" ref={stage}>
      <DesktopAvatar visible={visible} open={phase==='master'} disabled={phase!=='home'||palette} activate={()=>open()} onIdle={()=>{idle.current=true;release()}}/>
    </div>
    {(prepared||phase==='master')&&<MasterWindow key={initial} prepared={phase!=='master'} user={user} actions={actions} initial={initial} close={close}/>}
    {palette&&<Palette modules={[...MODULES,...shortcutTools]} close={()=>setPalette(false)} choose={m=>{setPalette(false);if(m.run)m.run(actions);else open(m.id)}}/>}
  </main>
}
