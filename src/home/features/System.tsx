import {useState} from 'react'
import {Btn,Field} from '../../components/ui'
import {core,type User} from '../../lib/core'
import {timeOf,useCore,Problem} from './common'
import type {HomeActions} from '../modules'

function duration(seconds:number){
  const m=Math.floor(seconds/60)%60,h=Math.floor(seconds/3600)%24,d=Math.floor(seconds/86400)
  if(d)return `${d} d ${h} h`
  if(h)return `${h} h ${m} min`
  return m?`${m} min`:'Under a minute'
}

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

export default function SystemPanel({user,actions}:{user:User;actions:HomeActions}){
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
