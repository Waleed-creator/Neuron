import {useCallback,useEffect,useEffectEvent,useRef,useState} from 'react'
import type {Answer} from '../../lib/core'
import type {HomeActions} from '../modules'

export const cap=(s:string)=>s[0].toUpperCase()+s.slice(1)
export const dayOf=(iso:string)=>new Date(iso).toLocaleDateString([],{day:'numeric',month:'short'})
export const timeOf=(iso:string)=>new Date(iso).toLocaleString([],{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
// A panel's data from the core, asked for when the panel opens. Nothing shows until it
// answers (a few milliseconds); a signed-out answer goes back to sign in.
export function useCore<T>(ask:()=>Promise<Answer<T>>,actions:HomeActions){
  const [answer,setAnswer]=useState<Answer<T>|null>(null)
  const signedOut=useEffectEvent(()=>actions.signedOut())
  const request=useRef<((poll:boolean)=>void)|null>(null)
  useEffect(()=>{
    let disposed=false,running=false,pending=false
    async function load(poll:boolean){
      // Skip timer ticks while busy. A user change needs one fresh answer
      // after the in-flight read, whose data may predate that change.
      if(running){if(!poll)pending=true;return}
      running=true
      do{
        pending=false
        const result=await ask().catch(():Answer<T>=>({ok:false,error:'core_down',message:'Could not reach the Hub.'}))
        if(disposed)return
        if(!result.ok&&result.error==='signed_out'){signedOut();return}
        if(!pending)setAnswer(result)
      }while(pending)
      running=false
    }
    request.current=load
    void load(false)
    return()=>{disposed=true;request.current=null}
  },[ask])
  const reload=useCallback(()=>request.current?.(false),[])
  const poll=useCallback(()=>request.current?.(true),[])
  return [answer,reload,poll] as const
}

export const Problem=({text}:{text:string})=><div className="alert" role="alert">{text}</div>
