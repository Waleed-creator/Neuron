import {useEffect,useLayoutEffect,useState} from 'react'
import {AnimatePresence,MotionConfig} from 'framer-motion'
import SolarBackground from './components/SolarBackground'
import Welcome from './screens/Welcome'
import {Setup,SignIn,Recover,RecoveryKey,NewRecoveryKey} from './screens/Auth'
import {Securing,CoreDown} from './screens/Status'
import Home from './screens/Home'
import {core,User} from './lib/core'
import {S} from './types'
import homePoster from '../assets/avatar/neuron-v3.webp'

// The start-up screen stays at least this long: it comes up softly (main.tsx) and says what
// NEURON is doing, while the first screen is put together behind it, so that screen comes whole.
const MIN_LOADING_MS=2000

export default function App(){
  const [s,setS]=useState<S>('loading'),[user,setUser]=useState<User|null>(null),[key,setKey]=useState<{value:string;renewed:boolean}|null>(null)
  const [loading,setLoading]=useState(true)

  // Signed in with a recovery key that was never confirmed saved: ask for a new one first.
  const home=(u:User)=>{setUser(u);setS(u.recoveryKeyConfirmed?'dash':'newkey')}

  // The core says which screen comes first: setup, sign in, or straight home when this
  // computer's session is still valid.
  const load=async()=>{
    setLoading(true)
    const started=Date.now()
    const state=await core.state().catch(()=>({core:'down' as const}))
    if(state.core==='down')setS('down')
    else if(!state.setUp)setS('welcome')
    else if(state.user)home(state.user)
    else{setUser(null);setS('signin')}
    const minimum=new Promise(resolve=>setTimeout(resolve,Math.max(0,MIN_LOADING_MS-(Date.now()-started))))
    if(state.core==='up' && state.setUp && state.user?.recoveryKeyConfirmed){
      // Decode the same poster Home uses even if React has not committed its image yet.
      const poster=new Image()
      poster.src=homePoster
      await poster.decode().catch(()=>{})
    }
    await minimum
    // Replace the two centered faces in the same paint. Grow the Home poster from
    // the actual splash size, including on small screens and fractional scale.
    const splash=document.querySelector('.loading-avatar')?.getBoundingClientRect()
    const avatar=document.querySelector<HTMLElement>('.screens.behind .desktop-avatar')
    if(splash && avatar?.offsetWidth && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      avatar.animate([{transform:`scale(${splash.width/avatar.offsetWidth})`},{transform:'scale(1)'}],
        {duration:300,easing:'cubic-bezier(.2,.8,.2,1)'})
    }
    setLoading(false)
  }
  useEffect(()=>{
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first screen comes from the core, once, at start
    load()
    // The start-up screen is in place: NEURON's window may now appear (main.js).
    window.neuron?.ready()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at start
  },[])

  useLayoutEffect(()=>{window.neuron?.sceneChanged(loading?'loading':s)},[s,loading])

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
  const homeActions={signOut,signedOut,lock:()=>window.neuron?.lockScreen(),newRecoveryKey:()=>setS('newkey')}

  return(<MotionConfig reducedMotion="user">
    <SolarBackground home={s==='dash'&&!loading}/>
    {/* Prepare the destination behind the splash, then swap them in a single paint. */}
    <div inert={loading} className={'screens'+(loading?' behind':'')}><AnimatePresence mode="wait" initial={false}>
      {s==='down'&&<CoreDown key="x" retry={load}/>}
      {s==='welcome'&&<Welcome key="w" go={setS}/>}
      {s==='setup'&&<Setup key="r" go={setS} done={(u,k)=>showKey(u,k,false)}/>}
      {s==='signin'&&<SignIn key="i" go={setS} done={home}/>}
      {s==='recover'&&<Recover key="v" go={setS} done={(u,k)=>showKey(u,k,true)}/>}
      {s==='key'&&key&&<RecoveryKey key="k" value={key.value} renewed={key.renewed} next={keySaved}/>}
      {s==='newkey'&&user&&<NewRecoveryKey key="n" unsaved={!user.recoveryKeyConfirmed} signedOut={signedOut}
        done={k=>showKey(user,k,true)} back={()=>setS('dash')}/>}
      {s==='dash'&&user&&<Home key="d" visible={!loading} user={user} actions={homeActions}/>}
    </AnimatePresence></div>
    {loading&&<Securing/>}
  </MotionConfig>)}
