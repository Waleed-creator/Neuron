import {useEffect,useRef,useState} from 'react'
import {AnimatePresence,MotionConfig} from 'framer-motion'
import SolarBackground from './components/SolarBackground'
import Welcome from './screens/Welcome'
import {Setup,SignIn,Recover,RecoveryKey,NewRecoveryKey} from './screens/Auth'
import {Securing,CoreDown} from './screens/Status'
import Home from './screens/Home'
import {core,User} from './lib/core'
import {S} from './types'

// The start-up screen stays at least this long: it comes up softly (main.tsx) and says what
// NEURON is doing, while the first screen is put together behind it, so that screen comes whole.
const MIN_LOADING_MS=2000

// Resolves when the element's own transition has ended (not one inside it), or after ms at most.
const transitionEnd=(el:HTMLElement|null,ms:number)=>new Promise<void>(resolve=>{
  const done=()=>{clearTimeout(timer);el?.removeEventListener('transitionend',own);resolve()}
  const own=(e:TransitionEvent)=>{if(e.target===el)done()}
  const timer=setTimeout(done,ms)
  el?.addEventListener('transitionend',own)
})

export default function App(){
  const [s,setS]=useState<S>('loading'),[user,setUser]=useState<User|null>(null),[key,setKey]=useState<{value:string;renewed:boolean}|null>(null)
  const [loading,setLoading]=useState(true),[behind,setBehind]=useState(true)
  const screens=useRef<HTMLDivElement>(null)

  // Signed in with a recovery key that was never confirmed saved: ask for a new one first.
  const home=(u:User)=>{setUser(u);setS(u.recoveryKeyConfirmed?'dash':'newkey')}

  // The core says which screen comes first: setup, sign in, or straight home when this
  // computer's session is still valid.
  const load=async()=>{
    setLoading(true);setBehind(true)
    const started=Date.now()
    const state=await core.state()
    if(state.core==='down')setS('down')
    else if(!state.setUp)setS('welcome')
    else if(state.user)home(state.user)
    else{setUser(null);setS('signin')}
    await new Promise(r=>setTimeout(r,Math.max(0,MIN_LOADING_MS-(Date.now()-started))))
    // The screen comes in behind the start-up screen (.screens in styles.css) while its text goes,
    // and only once it is fully there does the start-up screen go: its orb fades over the home's,
    // which is the same in the same place (Status.tsx).
    setBehind(false)
    await transitionEnd(screens.current,1000)
    setLoading(false)
  }
  useEffect(()=>{
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first screen comes from the core, once, at start
    load()
    // The start-up screen is in place: NEURON's window may now appear (main.js).
    window.neuron?.ready()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at start
  },[])

  useEffect(()=>{window.neuron?.sceneChanged(loading?'loading':s)},[s,loading])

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
    <SolarBackground/>
    {/* While the start-up screen is up the screens are put together behind it, hidden, and come
        in before it goes. */}
    <div ref={screens} className={'screens'+(behind?' behind':'')}><AnimatePresence mode="wait" initial={false}>
      {s==='down'&&<CoreDown key="x" retry={load}/>}
      {s==='welcome'&&<Welcome key="w" go={setS}/>}
      {s==='setup'&&<Setup key="r" go={setS} done={(u,k)=>showKey(u,k,false)}/>}
      {s==='signin'&&<SignIn key="i" go={setS} done={home}/>}
      {s==='recover'&&<Recover key="v" go={setS} done={(u,k)=>showKey(u,k,true)}/>}
      {s==='key'&&key&&<RecoveryKey key="k" value={key.value} renewed={key.renewed} next={keySaved}/>}
      {s==='newkey'&&user&&<NewRecoveryKey key="n" unsaved={!user.recoveryKeyConfirmed} signedOut={signedOut}
        done={k=>showKey(user,k,true)} back={()=>setS('dash')}/>}
      {s==='dash'&&user&&<Home key="d" user={user} actions={homeActions}/>}
    </AnimatePresence></div>
    {/* initial={false}: at start it is there from the first frame, and the whole page comes up (main.tsx). */}
    <AnimatePresence initial={false}>{loading&&<Securing key="l" going={!behind}/>}</AnimatePresence>
  </MotionConfig>)}
