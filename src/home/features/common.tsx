import {useEffect,useState} from 'react'
import type {Answer} from '../../lib/core'
import type {HomeActions} from '../modules'

export const cap=(s:string)=>s[0].toUpperCase()+s.slice(1)
export const dayOf=(iso:string)=>new Date(iso).toLocaleDateString([],{day:'numeric',month:'short'})
export const timeOf=(iso:string)=>new Date(iso).toLocaleString([],{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
// A panel's data from the core, asked for when the panel opens. Nothing shows until it
// answers (a few milliseconds); a signed-out answer goes back to sign in.
export function useCore<T>(ask:()=>Promise<Answer<T>>,actions:HomeActions){
  const [answer,setAnswer]=useState<Answer<T>|null>(null)
  const load=()=>ask().then(a=>{if(!a.ok&&a.error==='signed_out')actions.signedOut();else setAnswer(a)})
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once, when the panel opens
  useEffect(()=>{load()},[])
  return [answer,load] as const
}

export const Problem=({text}:{text:string})=><div className="alert" role="alert">{text}</div>
