import {ReactNode} from 'react'
import {Btn} from '../components/ui'
import {User} from '../lib/core'

// What the home can ask the rest of NEURON to do.
export interface HomeActions{
  signOut():void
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

const roleName=(r:User['role'])=>r[0].toUpperCase()+r.slice(1)

function SettingsPanel({user}:{user:User}){
  return(<>
    <h3 className="ph">Account</h3>
    <div className="acct"><span>Name</span><b>{user.name}</b><span>Username</span><b>{user.username}</b><span>Role</span><b>{roleName(user.role)}</b></div>
  </>)}

function SecurityPanel({actions}:{actions:HomeActions}){
  return(<>
    <h3 className="ph">Recovery key</h3>
    <p className="sub" style={{marginTop:0}}>The only way back in if you forget your password. Making a new one stops the old one from working.</p>
    <Btn full v="g" type="button" onClick={actions.newRecoveryKey}>Make a new recovery key</Btn>
    <h3 className="ph">This computer</h3>
    <Btn full v="g" type="button" onClick={actions.signOut}>Sign out of NEURON</Btn>
  </>)}

export const MODULES:Module[]=[
  {id:'settings',label:'Settings',icon:'gear',keywords:'account name username role profile',panel:SettingsPanel},
  {id:'security',label:'Security',icon:'shield',keywords:'recovery key password sign out',panel:SecurityPanel},
  {id:'lock',label:'Lock screen',icon:'lock',keywords:'lock away',run:a=>a.lock()},
  {id:'signout',label:'Sign out',icon:'power',keywords:'log out leave',run:a=>a.signOut()},
]
