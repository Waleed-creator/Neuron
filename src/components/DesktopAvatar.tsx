import {useEffect,useEffectEvent,useRef} from 'react'
import type {ModelViewerElement} from '@google/model-viewer'
import avatarUrl from '../../assets/avatar/neuron-v3.glb?url'
import posterUrl from '../../assets/avatar/neuron-v3.webp'
import {hardwareWebGL} from '../lib/webgl'

// Home owns the menu. The avatar owns its clips and can finish loading after the menu opens.
export default function DesktopAvatar({open,disabled,activate,onIdle,visible}:{open:boolean;disabled:boolean;visible:boolean;activate:()=>void;onIdle:()=>void}){
  const host=useRef<HTMLSpanElement>(null)
  const viewer=useRef<ModelViewerElement|null>(null)
  const posterPixels=useRef<ImageData|null>(null)
  const pointer=useRef<{x:number;y:number}|null>(null)
  const desired=useRef(open)
  const sync=useRef<()=>void>(()=>{})

  const reportIdle=useEffectEvent(onIdle)

  function readPoster(image:HTMLImageElement){
    const canvas=document.createElement('canvas')
    canvas.width=image.naturalWidth
    canvas.height=image.naturalHeight
    const ctx=canvas.getContext('2d')
    if(!ctx)return
    ctx.drawImage(image,0,0)
    posterPixels.current=ctx.getImageData(0,0,canvas.width,canvas.height)
    refreshHover()
  }
  function hitsAvatar(clientX:number,clientY:number){
    if(viewer.current)return viewer.current.positionAndNormalFromPoint(clientX,clientY)!==null
    const pixels=posterPixels.current,rect=host.current?.getBoundingClientRect()
    if(!pixels||!rect||!rect.width||!rect.height)return false
    const x=Math.floor((clientX-rect.left)*pixels.width/rect.width)
    const y=Math.floor((clientY-rect.top)*pixels.height/rect.height)
    return x>=0&&x<pixels.width&&y>=0&&y<pixels.height&&pixels.data[4*(y*pixels.width+x)+3]>0
  }
  function refreshHover(){
    const point=pointer.current
    host.current?.parentElement?.classList.toggle('over-avatar',!!point&&hitsAvatar(point.x,point.y))
  }
  const refreshAfterSwap=useEffectEvent(refreshHover)
  function click(e:React.MouseEvent<HTMLButtonElement>){
    if(!disabled&&(e.detail===0||hitsAvatar(e.clientX,e.clientY)))activate()
  }

  useEffect(()=>{
    desired.current=open
    if(open){pointer.current=null;host.current?.parentElement?.classList.remove('over-avatar')}
    sync.current()
    if(!open && !viewer.current)reportIdle()
  },[open])

  useEffect(()=>{
    // Without a graphics card the still picture stays (lib/webgl.ts).
    if(!visible)return
    const container=host.current!
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const root=document.documentElement
    let view:ModelViewerElement|undefined
    let disposed=false
    let clip:'Idle'|'Transform'|'Active'|'Return'='Idle'
    const transition=()=>clip==='Transform'||clip==='Return'
    const blocked=()=>root.classList.contains('neuron-paused')||document.hidden||
      (clip==='Idle'&&root.classList.contains('neuron-idle'))
    const play=()=>view!.play({repetitions:transition()?1:Infinity,pingpong:false})

    function select(next:typeof clip){
      clip=next
      view!.timeScale=1
      // Seeking resets every action in the mixer. Reset at the matching loop boundary,
      // before scheduling a fade, so a click can blend from the current idle pose.
      if(!transition())view!.currentTime=0
      view!.animationCrossfadeDuration=transition()?140:0
      view!.animationName=next
      play()
    }
    function synchronize(){
      if(!view?.loaded)return
      const target=desired.current
      if(motion.matches){
        select(target?'Active':'Idle')
        view.pause()
        if(!target)reportIdle()
        return
      }
      if(transition()){
        // A second click retraces the current clip from the exact displayed pose.
        view.timeScale=(clip==='Transform')===target?1:-1
      }else if((clip==='Active')!==target){
        select(target?'Transform':'Return')
      }
      if(clip==='Idle'&&!target)reportIdle()
      if(blocked() || (clip==='Active' && target))view.pause()
      else if(view.paused)play()
    }
    function settled(){
      if(disposed||!view?.loaded||!transition())return
      // A fading action can also finish. Only the current clip's endpoint counts.
      const remaining=view.timeScale<0?view.currentTime:view.duration-view.currentTime
      if(remaining>.001)return
      select(desired.current?'Active':'Idle')
      synchronize()
    }
    // The mixer sends "finished" before it has applied the last pose. Let that
    // update finish before starting the next clip, including on a reverse click.
    function finished(){queueMicrotask(settled)}
    function theme(){
      if(view)view.variantName=root.dataset.theme==='light'?'Light':'Dark'
    }
    function loaded(){
      if(!view)return
      select('Idle')
      synchronize()
    }
    let revealFrame=0
    function reveal(){
      if(!view?.modelIsVisible || viewer.current || revealFrame)return
      // The viewer reveals its canvas after load. Keep the poster through the
      // first paint of that canvas, even when the desktop was covered at load.
      revealFrame=requestAnimationFrame(()=>{
        revealFrame=requestAnimationFrame(()=>{
          revealFrame=0
          if(disposed || !view?.modelIsVisible)return
          viewer.current=view
          container.classList.add('ready')
          refreshAfterSwap()
        })
      })
    }
    function failed(){
      cancelAnimationFrame(revealFrame)
      revealFrame=0
      viewer.current=null
      if(!desired.current&&!disposed)reportIdle()
      container.classList.remove('ready')
      refreshAfterSwap()
    }
    const observer=new MutationObserver(synchronize)
    observer.observe(root,{attributes:true,attributeFilter:['class']})
    sync.current=synchronize
    addEventListener('neuron-theme',theme)
    document.addEventListener('visibilitychange',synchronize)
    motion.addEventListener('change',synchronize)
    async function startViewer(){
      const fade=container.getAnimations()
      await Promise.allSettled(fade.map(animation=>animation.finished))
      if(disposed || !hardwareWebGL())return
      await import('@google/model-viewer')
      if(disposed)return
      view=document.createElement('model-viewer')
      view.setAttribute('aria-hidden','true')
      view.setAttribute('inert','')
      view.setAttribute('camera-orbit','0deg 90deg 2.25m')
      view.setAttribute('camera-target','0m 0.025m 0m')
      view.setAttribute('field-of-view','31deg')
      view.setAttribute('interaction-prompt','none')
      view.loading='eager'
      theme()
      view.addEventListener('load',loaded)
      view.addEventListener('model-visibility',reveal)
      view.addEventListener('finished',finished)
      view.addEventListener('error',failed)
      view.src=avatarUrl
      container.append(view)
    }
    void startViewer().catch(failed)
    return ()=>{
      disposed=true
      sync.current=()=>{}
      observer.disconnect()
      removeEventListener('neuron-theme',theme)
      document.removeEventListener('visibilitychange',synchronize)
      motion.removeEventListener('change',synchronize)
      view?.removeEventListener('load',loaded)
      view?.removeEventListener('model-visibility',reveal)
      view?.removeEventListener('finished',finished)
      view?.removeEventListener('error',failed)
      view?.remove()
      failed()
    }
  },[visible])
  return <button className={'holo'+(open?' open':'')} disabled={disabled} onClick={click}
    onPointerMove={e=>{pointer.current=e.pointerType==='touch'?null:{x:e.clientX,y:e.clientY};refreshHover()}}
    onPointerLeave={()=>{pointer.current=null;refreshHover()}}
    aria-expanded={open} aria-label="Open Master Window">
    <span ref={host} className="desktop-avatar" aria-hidden="true">
      <img src={posterUrl} alt="" draggable={false} onLoad={e=>readPoster(e.currentTarget)}/>
    </span>
  </button>
}
