import {ReactNode,useEffect,useState} from 'react'
import {Btn,Field} from '../components/ui'
import {Answer,core,Device,Failure,Pairing,User} from '../lib/core'
import {Choice,CHOICES,choose,savedChoice} from '../lib/theme'
import QrCode from './QrCode'

// What the home can ask the rest of NEURON to do.
export interface HomeActions{
  signOut():void
  // The core says this computer's session is over: back to sign in.
  signedOut():void
  lock():void
  newRecoveryKey():void
}

// One node of the command ring. A module either opens a panel over the home or runs an
// action at once. Later phases add their module here (Devices in Phase 4, Family in
// Phase 5, ...); a module is listed only once it works.
export interface Module{
  id:string
  label:string
  icon:string
  // Extra words the command palette (Ctrl+K) matches.
  keywords:string
  panel?:(p:{user:User;actions:HomeActions})=>ReactNode
  run?:(actions:HomeActions)=>void
}

const cap=(s:string)=>s[0].toUpperCase()+s.slice(1)
const dayOf=(iso:string)=>new Date(iso).toLocaleDateString([],{day:'numeric',month:'short'})
const timeOf=(iso:string)=>new Date(iso).toLocaleString([],{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
function duration(seconds:number){
  const m=Math.floor(seconds/60)%60,h=Math.floor(seconds/3600)%24,d=Math.floor(seconds/86400)
  if(d)return `${d} d ${h} h`
  if(h)return `${h} h ${m} min`
  return m?`${m} min`:'Under a minute'
}

// A panel's data from the core, asked for when the panel opens. Nothing shows until it
// answers (a few milliseconds); a signed-out answer goes back to sign in.
function useCore<T>(ask:()=>Promise<Answer<T>>,actions:HomeActions){
  const [answer,setAnswer]=useState<Answer<T>|null>(null)
  const load=()=>ask().then(a=>{if(!a.ok&&a.error==='signed_out')actions.signedOut();else setAnswer(a)})
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once, when the panel opens
  useEffect(()=>{load()},[])
  return [answer,load] as const
}

const Problem=({text}:{text:string})=><div className="alert" role="alert">{text}</div>

// This computer's look: System follows the computer's light or dark setting (lib/theme.ts).
const THEME_NAMES:Record<Choice,string>={system:'System',light:'Light',dark:'Dark'}

function SettingsPanel({user}:{user:User}){
  const [theme,setTheme]=useState(savedChoice)
  const pick=(t:Choice)=>{choose(t);setTheme(t)}
  return(<>
    <h3 className="ph">Account</h3>
    <div className="acct"><span>Name</span><b>{user.name}</b><span>Username</span><b>{user.username}</b><span>Role</span><b>{cap(user.role)}</b></div>
    <h3 className="ph">Theme</h3>
    <div className="themes">
      {CHOICES.map(t=><button key={t} type="button" className={'theme '+t} aria-pressed={theme===t} onClick={()=>pick(t)}><i/>{THEME_NAMES[t]}</button>)}
    </div>
  </>)}

function SecurityPanel({actions}:{actions:HomeActions}){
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

// The monthly restore test: the owner types the recovery key, and the core opens the newest
// backup with it in a temporary folder and checks it, the way a restore would (testBackup,
// core/src/backup.ts). NEURON's own data is not touched.
function BackupTester({count,actions,tested}:{count:number;actions:HomeActions;tested:()=>void}){
  const [open,setOpen]=useState(false),[k,setK]=useState(''),[er,setEr]=useState(''),[ld,setLd]=useState(false),[note,setNote]=useState('')
  if(!count)return <p className="sub" style={{marginTop:0}}>The first backup can be tested once it is made.</p>
  const run=async(e:React.FormEvent)=>{
    e.preventDefault()
    if(!k.trim())return setEr('Enter your recovery key')
    setLd(true);setEr('');setNote('')
    const res=await core.testBackup({recoveryKey:k})
    setLd(false)
    if(!res.ok)return res.error==='signed_out'?actions.signedOut():setEr(res.message)
    setK('');setOpen(false)
    setNote(res.test.ok?`Passed: the newest backup opened and checked out in ${res.test.seconds} s.`:`Failed: ${res.test.problem}`)
    tested()
  }
  return(<>
    {note&&<p className="sub" role="status" style={{marginTop:0}}>{note}</p>}
    {open
      ?<form onSubmit={run} noValidate>
        <Field label="Recovery key" value={k} onChange={v=>{setK(v);setEr('')}} error={er} auto="off"/>
        <Btn full type="submit" loading={ld}>Test</Btn>
      </form>
      :<Btn full v="g" type="button" onClick={()=>{setOpen(true);setNote('')}}>Test the newest backup</Btn>}
  </>)}

function SystemPanel({user,actions}:{user:User;actions:HomeActions}){
  const [answer,reload]=useCore(core.system,actions)
  if(!answer)return null
  if(!answer.ok)return <Problem text={answer.message}/>
  const {backups}=answer,test=backups.lastTest,owner=user.role==='owner'
  return(<>
    <h3 className="ph">NEURON core</h3>
    <div className="acct"><span>Version</span><b>{answer.version}</b><span>Database</span><b>Schema {answer.schemaVersion}</b><span>Running for</span><b>{duration(answer.uptimeSeconds)}</b></div>
    <h3 className="ph">Backups</h3>
    {backups.chosenFolderMissing&&<Problem text={`The backup folder ${backups.chosenFolderMissing} is not there (is its disk connected?). Until it is back, backups stay on this computer.`}/>}
    {backups.lastFailure&&<Problem text={`The backup at ${timeOf(backups.lastFailure.at)} failed: ${backups.lastFailure.message}. The older backups are kept, and NEURON tries again every hour.`}/>}
    {!backups.locked&&<Problem text="Backups are not locked yet: anyone with the backup disk can read them. Make a new recovery key in Security and save it; from then on only that key opens them."/>}
    <div className="acct"><span>Folder</span><b className="path">{backups.folder}</b>
      <span>Last backup</span><b>{backups.listingUnavailable?'Unavailable':backups.latestAt?timeOf(backups.latestAt):'None yet'}</b><span>Kept</span><b>{backups.listingUnavailable?'Unavailable':backups.count}</b></div>
    <p className="sub" style={{marginTop:0}}>NEURON makes a backup once a day and keeps the newest 7{backups.locked?', locked with your recovery key':''}.</p>
    <h3 className="ph">Restore test</h3>
    {owner&&backups.testDue&&<Problem text="No backup has been tested in the last 30 days. A test opens the newest backup with your recovery key, the way a restore would, and checks it. NEURON's own data is not touched."/>}
    {test&&!test.ok&&<Problem text={`The last restore test failed: ${test.problem}`}/>}
    <div className="acct"><span>Last test</span><b>{test?`${timeOf(test.at)} · ${test.ok?'passed':'failed'}`:'Never'}</b>
      {test?.ok&&<><span>Took</span><b>{test.seconds} s</b>
        <span>It holds</span><b>{test.users} {test.users===1?'user':'users'}, {test.phones} {test.phones===1?'phone':'phones'}{test.hubKey?' and the Hub key':'; no Hub key, so phones would pair again'}</b></>}</div>
    {owner&&!backups.listingUnavailable?<BackupTester count={backups.count} actions={actions} tested={reload}/>
      :!owner&&<p className="sub" style={{marginTop:0}}>The owner tests backups with their recovery key.</p>}
  </>)}

function ActivityPanel({actions}:{actions:HomeActions}){
  const [answer]=useCore(core.activity,actions)
  if(!answer)return null
  if(!answer.ok)return <Problem text={answer.message}/>
  if(!answer.entries.length)return <p className="sub">Nothing has happened yet.</p>
  return(<>
    <h3 className="ph">Latest first</h3>
    <ul className="list">{answer.entries.map(e=>
      <li key={e.id}><b>{cap(e.action)}{e.detail&&<em> · {e.detail}</em>}</b><span>{e.actor} · {timeOf(e.at)}</span></li>)}</ul>
  </>)}

// While a pairing code shows, the countdown moves and the list is asked again every second,
// so the phone that uses the code appears at once.
const TICK_MS=1000
// Addresses of the family VPN (Tailscale): 100.64.0.0/10.
const VPN=/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./
const minSec=(ms:number)=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`

function DevicesPanel({actions}:{actions:HomeActions}){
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

export const MODULES:Module[]=[
  {id:'settings',label:'Settings',icon:'gear',keywords:'account name username role profile',panel:SettingsPanel},
  {id:'security',label:'Security',icon:'shield',keywords:'recovery key password sessions signed in sign out',panel:SecurityPanel},
  {id:'devices',label:'Devices',icon:'phone',keywords:'phone mobile android pair pairing qr code tailscale remove',panel:DevicesPanel},
  {id:'system',label:'System',icon:'server',keywords:'core version backups disk status',panel:SystemPanel},
  {id:'activity',label:'Activity',icon:'pulse',keywords:'audit log history events',panel:ActivityPanel},
  {id:'lock',label:'Lock screen',icon:'lock',keywords:'lock away',run:a=>a.lock()},
  {id:'signout',label:'Sign out',icon:'power',keywords:'log out leave',run:a=>a.signOut()},
]
