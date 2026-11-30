import {useEffect,useState} from 'react'
import {AnimatePresence,MotionConfig} from 'framer-motion'
import SolarBackground from './components/SolarBackground'
import Welcome from './screens/Welcome'
import {Setup,SignIn,Recover,RecoveryKey,NewRecoveryKey,Settings} from './screens/Auth'
import {Securing,CoreDown} from './screens/Status'
import Dashboard from './screens/Dashboard'
import {core,User} from './lib/core'
import {S} from './types'

// The start-up screen stays at least this long, so it never just flickers past.
const MIN_LOADING_MS=800
const SCENE:Record<S,string>={loading:'sun',down:'sun',welcome:'sun',setup:'auth',signin:'auth',recover:'auth',key:'auth',newkey:'auth',settings:'auth',dash:'dash'}

export default function App(){
  const [s,setS]=useState<S>('loading'),[user,setUser]=useState<User|null>(null),[key,setKey]=useState<{value:string;renewed:boolean}|null>(null)

  // Signed in with a recovery key that was never confirmed saved: ask for a new one first.
  const home=(u:User)=>{setUser(u);setS(u.recoveryKeyConfirmed?'dash':'newkey')}

  // The core says which screen comes first: setup, sign in, or straight home when this
  // computer's session is still valid.
  const load=async()=>{
    setS('loading')
    const started=Date.now()
    const state=await core.state()
    await new Promise(r=>setTimeout(r,Math.max(0,MIN_LOADING_MS-(Date.now()-started))))
    if(state.core==='down')return setS('down')
    if(!state.setUp)return setS('welcome')
    if(state.user)home(state.user)
    else{setUser(null);setS('signin')}
  }
  useEffect(()=>{
    load()
    // The start-up screen is in place: NEURON's window may now appear (main.js).
    window.neuron?.ready()
  },[])

  const scene=SCENE[s]
  useEffect(()=>{document.documentElement.dataset.scene=scene},[scene])
  useEffect(()=>{window.neuron?.sceneChanged(s)},[s])

  const signedOut=()=>{setUser(null);setS('signin')}
  const showKey=(u:User,value:string,renewed:boolean)=>{setUser(u);setKey({value,renewed});setS('key')}
  // The key screen's Continue: the core records that the key is saved.
  const keySaved=async()=>{
    const res=await core.confirmRecoveryKey()
    if(res.ok){setKey(null);setUser(u=>u&&{...u,recoveryKeyConfirmed:true});setS('dash');return ''}
    if(res.error==='signed_out'){signedOut();return ''}
    return res.message
  }
  const signOut=async()=>{await core.logout();signedOut()}

  return(<MotionConfig reducedMotion="user">
    <SolarBackground/>
    {/* initial={false}: the start-up screen is there from the first frame, like the picture behind it. */}
    <AnimatePresence mode="wait" initial={false}>
      {s==='loading'&&<Securing key="l"/>}
      {s==='down'&&<CoreDown key="x" retry={load}/>}
      {s==='welcome'&&<Welcome key="w" go={setS}/>}
      {s==='setup'&&<Setup key="r" go={setS} done={(u,k)=>showKey(u,k,false)}/>}
      {s==='signin'&&<SignIn key="i" go={setS} done={home}/>}
      {s==='recover'&&<Recover key="v" go={setS} done={(u,k)=>showKey(u,k,true)}/>}
      {s==='key'&&key&&<RecoveryKey key="k" value={key.value} renewed={key.renewed} next={keySaved}/>}
      {s==='newkey'&&user&&<NewRecoveryKey key="n" unsaved={!user.recoveryKeyConfirmed} signedOut={signedOut}
        done={k=>showKey(user,k,true)} back={()=>setS(user.recoveryKeyConfirmed?'settings':'dash')}/>}
      {s==='settings'&&user&&<Settings key="t" user={user} newKey={()=>setS('newkey')} back={()=>setS('dash')}/>}
      {s==='dash'&&user&&<Dashboard key="d" user={user} signOut={signOut} openSettings={()=>setS('settings')}/>}
    </AnimatePresence>
  </MotionConfig>)}
