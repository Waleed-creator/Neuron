import {lazy,type ReactNode} from 'react'
import type {User} from '../lib/core'

// What the home can ask the rest of NEURON to do.
export interface HomeActions{
  signOut():void
  // The core says this computer's session is over: back to sign in.
  signedOut():void
  lock():void
  newRecoveryKey():void
}

// The work area and command palette use the same feature registration.
export interface Module{
  id:string
  label:string
  icon:string
  // Extra words the command palette (Ctrl+K) matches.
  description?:string
  keywords:string
  panel?:(p:{user:User;actions:HomeActions})=>ReactNode
  run?:(actions:HomeActions)=>void
}

const SettingsPanel=lazy(()=>import('./features/Settings'))
const SecurityPanel=lazy(()=>import('./features/Security'))
const SystemPanel=lazy(()=>import('./features/System'))
const ActivityPanel=lazy(()=>import('./features/Activity'))
const DevicesPanel=lazy(()=>import('./features/Devices'))

export const MODULES:Module[]=[
  {id:'settings',label:'Settings',icon:'gear',keywords:'account name username role profile',panel:SettingsPanel},
  {id:'security',label:'Security',icon:'shield',keywords:'recovery key password sessions signed in sign out',panel:SecurityPanel},
  {id:'devices',label:'Devices',icon:'phone',description:'Pair and manage your phones',keywords:'phone mobile android pair pairing qr code tailscale remove',panel:DevicesPanel},
  {id:'system',label:'System',icon:'server',description:'Core and backups',keywords:'core version backups disk status',panel:SystemPanel},
  {id:'activity',label:'Activity',icon:'pulse',description:'Recent events',keywords:'audit log history events',panel:ActivityPanel},
  {id:'lock',label:'Lock screen',icon:'lock',keywords:'lock away',run:a=>a.lock()},
  {id:'signout',label:'Sign out',icon:'power',keywords:'log out leave',run:a=>a.signOut()},
]
