import {useEffect,useEffectEvent,useLayoutEffect,useRef,useState} from 'react'
import HomeGrid from '../components/HomeGrid'
import DesktopAvatar from '../components/DesktopAvatar'
import {User} from '../lib/core'
import {HomeActions,Module,MODULES} from '../home/modules'
import {avatarMouth,reveal,retract,type ReturnPicture} from '../home/motion'
import Palette from '../home/Palette'
import MasterWindow from '../home/MasterWindow'
import {extensionModule,loadLibrary} from '../home/library'

export default function Home({user,actions,visible}:{user:User;actions:HomeActions;visible:boolean}){
  const [phase,setPhase]=useState<'home'|'master'|'return'>('home')
  const [initial,setInitial]=useState(''),[palette,setPalette]=useState(false)
  const stage=useRef<HTMLDivElement>(null),idle=useRef(true),landed=useRef(true)
  const [shortcutTools,setShortcutTools]=useState<Module[]>([])
  const [prepared,setPrepared]=useState(false)
  const native=window.neuron?.surface==='home'
  const hasOpened=useRef(false),locked=useRef(false)
  const inline=useRef<HTMLDivElement>(null),animation=useRef<Animation|null>(null)
  const [picture,setPicture]=useState<ReturnPicture|null>(null)
  const pictureElement=useRef<HTMLImageElement>(null)
  useEffect(()=>{
    if(!visible)return
    const task=requestIdleCallback(()=>{
      if(native)window.neuron?.master('prepare')
      else if(!hasOpened.current)setPrepared(true)
    })
    return()=>cancelIdleCallback(task)
  },[visible,native])
  const focusCore=()=>stage.current?.querySelector('button')?.focus()
  function release(){
    if(!idle.current||!landed.current)return
    locked.current=false
    setPhase(p=>p==='return'?'home':p)
  }
  function open(id=''){
    if(phase!=='home'||locked.current||!stage.current)return
    locked.current=true
    hasOpened.current=true
    idle.current=false;landed.current=false
    setPrepared(false);setPalette(false);setInitial(id);setPhase('master')
    if(native)window.neuron?.master('open',{user,initial:id,mouth:avatarMouth(stage.current)})
  }
  const finishReturn=useEffectEvent(()=>{
    setPicture(null)
    setPhase('return')
    landed.current=true
    release()
  })
  function startReturn(){setPalette(false);setPhase('return')}
  useEffect(()=>window.neuron?.onMasterClosed(()=>{
    if(native)finishReturn()
    else startReturn()
  }),[native])
  const accountAction=useEffectEvent((action:'return'|'signOut'|'signedOut'|'newRecoveryKey')=>{
    if(action==='return')startReturn()
    else actions[action]()
  })
  useEffect(()=>{
    if(!native)return
    const bridge=window.neuron!
    const offAction=bridge.onMasterAction(accountAction)
    const offPicture=bridge.onMasterPicture(setPicture)
    const offShown=bridge.onMasterShown(()=>{
      if(!pictureElement.current||!stage.current)return
      const motion=retract(pictureElement.current,avatarMouth(stage.current))
      motion.finished.then(()=>bridge.master('picture-done')).catch(()=>{})
    })
    return ()=>{offAction();offPicture();offShown()}
  },[native])
  useLayoutEffect(()=>{
    if(!native||phase==='home'||!stage.current)return
    const report=()=>window.neuron?.master('mouth',avatarMouth(stage.current!))
    const resize=new ResizeObserver(report)
    resize.observe(stage.current);resize.observe(document.documentElement)
    return ()=>resize.disconnect()
  },[native,phase])
  useLayoutEffect(()=>{
    if(native||phase==='home'||!inline.current||!stage.current)return
    const mouth=avatarMouth(stage.current)
    if(phase==='master'){
      animation.current=reveal(inline.current,mouth)
      return
    }
    const opening=animation.current
    if(opening && opening.playState==='running'){
      opening.reverse()
    }else{
      animation.current=retract(inline.current,mouth)
    }
    let live=true
    animation.current!.finished.then(()=>{
      if(live){landed.current=true;release()}
    }).catch(()=>{})
    return ()=>{live=false}
  },[native,phase])
  useEffect(()=>{if(phase==='home'){animation.current?.cancel();animation.current=null}},[phase])
  useEffect(()=>{if(visible&&phase==='home'&&!palette)focusCore()},[visible,phase,palette])
  function close(){if(native)window.neuron?.master('close');else startReturn()}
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
    <div className="stage" ref={stage}>
      <DesktopAvatar visible={visible} open={phase==='master'} disabled={phase!=='home'||palette} activate={()=>open()} onIdle={()=>{idle.current=true;release()}}/>
    </div>
    {!native&&(prepared||phase!=='home')&&<div className="inline-master" ref={inline} inert={phase!=='master'}>
      <MasterWindow key={initial} prepared={phase==='home'} inactive={phase==='return'} user={user} actions={actions} initial={initial} close={close}/>
    </div>}
    {picture&&<img className="return-picture" alt="" ref={pictureElement} src={picture.src}
      style={{left:picture.x,top:picture.y,width:picture.width,height:picture.height}}
      onLoad={()=>requestAnimationFrame(()=>requestAnimationFrame(()=>window.neuron?.master('picture-ready')))}
      onError={()=>window.neuron?.master('picture-done')}/>}
    {palette&&<Palette modules={[...MODULES,...shortcutTools]} close={()=>setPalette(false)} choose={m=>{setPalette(false);if(m.run)m.run(actions);else open(m.id)}}/>}
  </main>
}
