import {useState,useEffect} from 'react'
import {Btn} from '../../components/ui'
import {core,type Device,type Failure,type Pairing} from '../../lib/core'
import {dayOf,timeOf,useCore,Problem} from './common'
import QrCode from '../QrCode'
import type {HomeActions} from '../modules'

// While a pairing code shows, the countdown moves and the list is asked again every second,
// so the phone that uses the code appears at once.
const TICK_MS=1000
// Addresses of the family VPN (Tailscale): 100.64.0.0/10.
const VPN=/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./
const minSec=(ms:number)=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`

export default function DevicesPanel({actions}:{actions:HomeActions}){
  const [answer,reload]=useCore(core.devices,actions)
  // shownAt: when the code was asked for; a phone paired since then used it.
  const [pairing,setPairing]=useState<(Pairing&{shownAt:number})|null>(null)
  const [now,setNow]=useState(Date.now)
  const [asking,setAsking]=useState(false),[removing,setRemoving]=useState<string|null>(null)
  const [note,setNote]=useState(''),[problem,setProblem]=useState('')
  const failed=(res:Failure)=>{if(res.error==='signed_out')actions.signedOut();else setProblem(res.message)}
  const live=pairing&&Date.parse(pairing.expiresAt)>now?pairing:null

  useEffect(()=>{
    if(!live)return
    const tick=setInterval(()=>{setNow(Date.now());reload()},TICK_MS)
    return()=>clearInterval(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs while a code is shown, and starts again with a new one
  },[live?.qr])

  const devices=answer?.ok?answer.devices:[]
  const paired=live&&devices.find(d=>Date.parse(d.pairedAt)>=live.shownAt)
  useEffect(()=>{
    if(!paired)return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a phone in the core's answer used the code: it goes
    setPairing(null)
    setNote(paired.status==='pending'?`${paired.name} is paired. It waits for approval on your other phone.`:`${paired.name} is paired.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each newly paired phone
  },[paired&&paired.id])

  const show=async()=>{
    setAsking(true);setNote('');setProblem('')
    const shownAt=Date.now(),res=await core.pairDevice()
    setAsking(false)
    if(!res.ok)return failed(res)
    setNow(Date.now());setPairing({...res,shownAt})
  }
  const remove=async(d:Device)=>{
    setProblem('')
    const res=await core.removeDevice(d.id)
    setRemoving(null)
    if(!res.ok)return failed(res)
    setNote(`${d.name} was removed. It can no longer reach NEURON.`)
    reload()
  }

  return(<>
    <h3 className="ph">Phones</h3>
    {answer&&!answer.ok&&<Problem text={answer.message}/>}
    {answer?.ok&&(devices.length?<ul className="list">{devices.map(d=>
      <li key={d.id}><b>{d.name}{d.status==='pending'&&<em> · waiting for approval</em>}</b>
        <span>Paired {dayOf(d.pairedAt)} · {d.lastSeenAt?`last connected ${timeOf(d.lastSeenAt)}`:'not connected yet'}</span>
        {removing===d.id
          ?<span className="confirm">It stops working at once. <button className="lnk" onClick={()=>remove(d)}>Yes, remove</button><button className="lnk" onClick={()=>setRemoving(null)}>Keep</button></span>
          :<button className="lnk rm" onClick={()=>setRemoving(d.id)} aria-label={`Remove ${d.name}`}>Remove</button>}
      </li>)}</ul>
      :<p className="sub" style={{marginTop:0}}>No phone is paired yet.</p>)}
    {note&&<p className="sub" role="status" style={{marginTop:0}}>{note}</p>}
    {problem&&<Problem text={problem}/>}
    <h3 className="ph">Pair a phone</h3>
    {live?<div className="pair">
        <QrCode text={live.qr} label="Pairing code for the NEURON app"/>
        <p className="sub">Scan it with the NEURON app on your phone. It works once, for the next <b>{minSec(Date.parse(live.expiresAt)-now)}</b>.</p>
        <p className="sub">The phone reaches this computer at {live.hub.addresses.join(', ')||'no network address'}, port {live.hub.port}.
          {!live.hub.addresses.some(a=>VPN.test(a))&&' Away from home it needs Tailscale, on this computer and on the phone.'}</p>
        <Btn full v="g" type="button" onClick={()=>setPairing(null)}>Hide the code</Btn>
      </div>
      :<>{pairing&&<p className="sub" style={{marginTop:0}}>The code ran out before a phone used it.</p>}
        <Btn full v="g" type="button" loading={asking} onClick={show}>{pairing?'Show a new code':'Show a pairing code'}</Btn></>}
  </>)}
