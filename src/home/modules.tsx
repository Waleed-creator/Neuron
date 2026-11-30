import {ReactNode,useEffect,useState} from 'react'
import {Btn} from '../components/ui'
import {Answer,core,User} from '../lib/core'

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
  useEffect(()=>{load()},[])
  return [answer,load] as const
}

const Problem=({text}:{text:string})=><div className="alert" role="alert">{text}</div>

function SettingsPanel({user}:{user:User}){
  return(<>
    <h3 className="ph">Account</h3>
    <div className="acct"><span>Name</span><b>{user.name}</b><span>Username</span><b>{user.username}</b><span>Role</span><b>{cap(user.role)}</b></div>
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
    <p className="sub" style={{marginTop:0}}>The only way back in if you forget your password. Making a new one stops the old one from working.</p>
    <Btn full v="g" type="button" onClick={actions.newRecoveryKey}>Make a new recovery key</Btn>
    <h3 className="ph">Where you are signed in</h3>
    {answer&&!answer.ok&&<Problem text={answer.message}/>}
    {answer?.ok&&<ul className="list">{[...answer.sessions].sort((a,b)=>Number(b.current)-Number(a.current)).map(s=>
      <li key={s.id}><b>{s.current?'This computer':'Another sign-in'}</b><span>Signed in {dayOf(s.startedAt)} · last used {dayOf(s.lastUsedAt)}</span></li>)}</ul>}
    {others>0&&<Btn full v="g" type="button" loading={ending} onClick={endOthers}>Sign out of the other {others===1?'session':`${others} sessions`}</Btn>}
    {note&&<p className="sub" role="status" style={{marginTop:0}}>{note}</p>}
    <Btn full v="g" type="button" onClick={actions.signOut}>Sign out of NEURON on this computer</Btn>
  </>)}

function SystemPanel({actions}:{actions:HomeActions}){
  const [answer]=useCore(core.system,actions)
  if(!answer)return null
  if(!answer.ok)return <Problem text={answer.message}/>
  const {backups}=answer
  return(<>
    <h3 className="ph">NEURON core</h3>
    <div className="acct"><span>Version</span><b>{answer.version}</b><span>Database</span><b>Schema {answer.schemaVersion}</b><span>Running for</span><b>{duration(answer.uptimeSeconds)}</b></div>
    <h3 className="ph">Backups</h3>
    {backups.chosenFolderMissing&&<Problem text={`The backup folder ${backups.chosenFolderMissing} is not there (is its disk connected?). Until it is back, backups stay on this computer.`}/>}
    <div className="acct"><span>Folder</span><b className="path">{backups.folder}</b>
      <span>Last backup</span><b>{backups.latestAt?timeOf(backups.latestAt):'None yet'}</b><span>Kept</span><b>{backups.count}</b></div>
    <p className="sub" style={{marginTop:0}}>NEURON makes a backup once a day and keeps the newest 7.</p>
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

export const MODULES:Module[]=[
  {id:'settings',label:'Settings',icon:'gear',keywords:'account name username role profile',panel:SettingsPanel},
  {id:'security',label:'Security',icon:'shield',keywords:'recovery key password sessions signed in sign out',panel:SecurityPanel},
  {id:'system',label:'System',icon:'server',keywords:'core version backups disk status',panel:SystemPanel},
  {id:'activity',label:'Activity',icon:'pulse',keywords:'audit log history events',panel:ActivityPanel},
  {id:'lock',label:'Lock screen',icon:'lock',keywords:'lock away',run:a=>a.lock()},
  {id:'signout',label:'Sign out',icon:'power',keywords:'log out leave',run:a=>a.signOut()},
]
