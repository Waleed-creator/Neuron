import {useEffect,useState} from 'react'
import {AnimatePresence,MotionConfig} from 'framer-motion'
import SolarBackground from './components/SolarBackground'
import Welcome from './screens/Welcome'
import {Setup,SignIn,Recover,RecoveryKey} from './screens/Auth'
import {Starting,CoreDown} from './screens/Status'
import Dashboard from './screens/Dashboard'
import {core,User} from './lib/core'
import {S} from './types'

const SCENE:Record<S,string>={loading:'sun',down:'sun',welcome:'sun',setup:'auth',signin:'auth',recover:'auth',key:'auth',dash:'dash'}

export default function App(){
  const [s,setS]=useState<S>('loading'),[user,setUser]=useState<User|null>(null),[key,setKey]=useState<{value:string;renewed:boolean}|null>(null)

  // The core says which screen comes first: setup, sign in, or straight to the dashboard
  // when this computer's session is still valid.
  const load=async()=>{
    setS('loading')
    const state=await core.state()
    if(state.core==='down')return setS('down')
    if(!state.setUp)return setS('welcome')
    setUser(state.user)
    setS(state.user?'dash':'signin')
  }
  useEffect(()=>{load()},[])

  const scene=SCENE[s]
  useEffect(()=>{document.documentElement.dataset.scene=scene},[scene])
  useEffect(()=>{window.neuron?.sceneChanged(s)},[s])

  const signedIn=(u:User)=>{setUser(u);setS('dash')}
  const showKey=(renewed:boolean)=>(u:User,value:string)=>{setUser(u);setKey({value,renewed});setS('key')}
  const signOut=async()=>{await core.logout();setUser(null);setS('signin')}

  return(<MotionConfig reducedMotion="user">
    <SolarBackground/>
    <AnimatePresence mode="wait">
      {s==='loading'&&<Starting key="l"/>}
      {s==='down'&&<CoreDown key="x" retry={load}/>}
      {s==='welcome'&&<Welcome key="w" go={setS}/>}
      {s==='setup'&&<Setup key="r" go={setS} done={showKey(false)}/>}
      {s==='signin'&&<SignIn key="i" go={setS} done={signedIn}/>}
      {s==='recover'&&<Recover key="v" go={setS} done={showKey(true)}/>}
      {s==='key'&&key&&<RecoveryKey key="k" value={key.value} renewed={key.renewed} next={()=>{setKey(null);setS('dash')}}/>}
      {s==='dash'&&user&&<Dashboard key="d" user={user} signOut={signOut}/>}
    </AnimatePresence>
  </MotionConfig>)}
