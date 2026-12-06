// The page's view of the NEURON core, through the preload bridge (preload.js).

export type Role='owner'|'admin'|'member'|'child'
// recoveryKeyConfirmed: false until the user says the newest recovery key is saved.
export interface User{id:number;username:string;name:string;role:Role;recoveryKeyConfirmed:boolean}

export type CoreState={core:'down'}|{core:'up';setUp:boolean;user:User|null}
export type Failure={ok:false;error:string;message:string}
export type Answer<T>=({ok:true}&T)|Failure

// The core's own state and where its backups go (GET /v1/system). chosenFolderMissing: the
// folder chosen for backups, when its disk is not mounted (backups then stay on this computer).
// locked: backups are locked with the owner's recovery key (from the first saved new key on).
export interface SystemStatus{version:string;schemaVersion:number;uptimeSeconds:number
  backups:{folder:string;chosenFolderMissing:string|null;count:number;latestAt:string|null;locked:boolean}}
export interface ActivityEntry{id:number;at:string;actor:string;action:string;detail:string|null}
// lastUsedAt is known to within a day.
export interface Session{id:number;startedAt:string;lastUsedAt:string;current:boolean}
// A paired phone; pending: it waits for approval on one of the user's active phones.
export interface Device{id:string;name:string;platform:string;status:'active'|'pending';pairedAt:string;lastSeenAt:string|null}
// Where the core listens for phones: its addresses on the home network and the VPN.
export interface HubPlace{name:string;port:number;addresses:string[]}
// A pairing QR: qr is the text the code carries; it works once, until expiresAt.
export interface Pairing{qr:string;expiresAt:string;hub:HubPlace}

export interface CoreBridge{
  state():Promise<CoreState>
  setup(input:{name:string;username:string;password:string}):Promise<Answer<{user:User;recoveryKey:string}>>
  login(input:{username:string;password:string}):Promise<Answer<{user:User}>>
  recover(input:{username:string;recoveryKey:string;newPassword:string}):Promise<Answer<{user:User;recoveryKey:string}>>
  newRecoveryKey(input:{password:string}):Promise<Answer<{recoveryKey:string}>>
  confirmRecoveryKey():Promise<Answer<object>>
  system():Promise<Answer<SystemStatus>>
  activity():Promise<Answer<{entries:ActivityEntry[]}>>
  sessions():Promise<Answer<{sessions:Session[]}>>
  endOtherSessions():Promise<Answer<{ended:number}>>
  // network: null while the core does not listen for phones.
  devices():Promise<Answer<{devices:Device[];network:HubPlace|null}>>
  pairDevice():Promise<Answer<Pairing>>
  removeDevice(id:string):Promise<Answer<object>>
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
  system:async()=>missing,
  activity:async()=>missing,
  sessions:async()=>missing,
  endOtherSessions:async()=>missing,
  devices:async()=>missing,
  pairDevice:async()=>missing,
  removeDevice:async()=>missing,
  logout:async()=>({ok:true}),
}

export const core:CoreBridge=window.neuron?.core??offline

// Same rules as the core (core/src/auth.ts): it checks them again.
export const USERNAME=/^[a-z0-9][a-z0-9._-]{2,31}$/
export const PASSWORD_MIN=10
export const cleanUsername=(v:string)=>v.trim().toLowerCase()
