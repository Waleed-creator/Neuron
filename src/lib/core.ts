// The page's view of the NEURON core, through the preload bridge (preload.js).

export type Role='owner'|'admin'|'member'|'child'
// recoveryKeyConfirmed: false until the user says the newest recovery key is saved.
export interface User{id:number;username:string;name:string;role:Role;recoveryKeyConfirmed:boolean}

export type CoreState={core:'down'}|{core:'up';setUp:boolean;user:User|null}
export type Failure={ok:false;error:string;message:string}
export type Answer<T>=({ok:true}&T)|Failure

export interface CoreBridge{
  state():Promise<CoreState>
  setup(input:{name:string;username:string;password:string}):Promise<Answer<{user:User;recoveryKey:string}>>
  login(input:{username:string;password:string}):Promise<Answer<{user:User}>>
  recover(input:{username:string;recoveryKey:string;newPassword:string}):Promise<Answer<{user:User;recoveryKey:string}>>
  newRecoveryKey(input:{password:string}):Promise<Answer<{recoveryKey:string}>>
  confirmRecoveryKey():Promise<Answer<{}>>
  logout():Promise<{ok:true}>
}

// Outside the desktop app (the page opened in a browser for design work) there is no core.
const missing:Failure={ok:false,error:'core_down',message:'Open NEURON as the desktop app to sign in.'}
const offline:CoreBridge={
  state:async()=>({core:'down'}),
  setup:async()=>missing,
  login:async()=>missing,
  recover:async()=>missing,
  newRecoveryKey:async()=>missing,
  confirmRecoveryKey:async()=>missing,
  logout:async()=>({ok:true}),
}

export const core:CoreBridge=window.neuron?.core??offline

// Same rules as the core (core/src/auth.ts): it checks them again.
export const USERNAME=/^[a-z0-9][a-z0-9._-]{2,31}$/
export const PASSWORD_MIN=10
export const cleanUsername=(v:string)=>v.trim().toLowerCase()
