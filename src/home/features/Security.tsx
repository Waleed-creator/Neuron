import {useState} from 'react'
import {Btn} from '../../components/ui'
import {core} from '../../lib/core'
import {dayOf,useCore,Problem} from './common'
import type {HomeActions} from '../modules'

export default function SecurityPanel({actions}:{actions:HomeActions}){
  const [answer,reload]=useCore(core.sessions,actions)
  const [ending,setEnding]=useState(false),[note,setNote]=useState('')
  const others=answer?.ok?answer.sessions.filter(s=>!s.current).length:0
  const endOthers=async()=>{
    setEnding(true)
    const res=await core.endOtherSessions()
    setEnding(false)
    if(!res.ok&&res.error==='signed_out')return actions.signedOut()
    setNote(res.ok?`Signed out of ${res.ended} other ${res.ended===1?'session':'sessions'}.`:res.message)
    reload()
  }
  return(<>
    <h3 className="ph">Recovery key</h3>
    <p className="sub" style={{marginTop:0}}>The only way back in if you forget your password, and the only key to your backups. Making a new one stops the old one from working; keep the old one for a week, as the backups made before still need it.</p>
    <Btn full v="g" type="button" onClick={actions.newRecoveryKey}>Make a new recovery key</Btn>
    <h3 className="ph">Where you are signed in</h3>
    {answer&&!answer.ok&&<Problem text={answer.message}/>}
    {answer?.ok&&<ul className="list">{[...answer.sessions].sort((a,b)=>Number(b.current)-Number(a.current)).map(s=>
      <li key={s.id}><b>{s.current?'This computer':'Another sign-in'}</b><span>Signed in {dayOf(s.startedAt)} · last used {dayOf(s.lastUsedAt)}</span></li>)}</ul>}
    {others>0&&<Btn full v="g" type="button" loading={ending} onClick={endOthers}>Sign out of the other {others===1?'session':`${others} sessions`}</Btn>}
    {note&&<p className="sub" role="status" style={{marginTop:0}}>{note}</p>}
    <Btn full v="g" type="button" onClick={actions.signOut}>Sign out of NEURON on this computer</Btn>
  </>)}
