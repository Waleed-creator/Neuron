import {useEffect,useState} from 'react'
import {AnimatePresence,MotionConfig} from 'framer-motion'
import SolarBackground from './components/SolarBackground'
import Welcome from './screens/Welcome'
import {Register,SignIn} from './screens/Auth'
import Verify from './screens/Verify'
import Pair from './screens/Pair'
import Success from './screens/Success'
import Dashboard from './screens/Dashboard'
import {S,User} from './types'

const DEV=import.meta.env.DEV
// Remembers who is signed in, so NEURON opens straight on the dashboard after a reboot.
// Logging out (back to Welcome) forgets it. Replace with the real auth token later.
const SESSION_KEY='neuron.session'
function savedUser():User|null{
  try{const v=JSON.parse(localStorage.getItem(SESSION_KEY)||'null');return v&&typeof v.name==='string'&&typeof v.email==='string'?v:null}
  catch{return null}}
const JUMP:[S,string][]=[['welcome','01 Welcome'],['register','02 Register'],['signin','03 Sign in'],['verify','04 Verify'],['pair','05 Pair + 06 Mobile'],['success','07 Success'],['dash','08 Dashboard']]

export default function App(){
  const [saved]=useState(savedUser)
  const [s,setS]=useState<S>(saved?'dash':'welcome'),[user,setUser]=useState<User>(saved??{name:'Waleed',email:'you@example.com'})
  const scene=({welcome:'sun',register:'auth',signin:'auth',verify:'verify',pair:'scan',success:'ok',dash:'dash'} as Record<S,string>)[s]
  useEffect(()=>{document.documentElement.dataset.scene=scene},[scene])
  useEffect(()=>{
    if(s==='dash')localStorage.setItem(SESSION_KEY,JSON.stringify(user))
    else if(s==='welcome')localStorage.removeItem(SESSION_KEY)
    window.neuron?.sceneChanged(s)
  },[s,user])
  return(<MotionConfig reducedMotion="user">
    <SolarBackground/>
    <AnimatePresence mode="wait">
      {s==='welcome'&&<Welcome key="w" go={setS}/>}
      {s==='register'&&<Register key="r" go={setS} setUser={setUser}/>}
      {s==='signin'&&<SignIn key="i" go={setS} setUser={setUser}/>}
      {s==='verify'&&<Verify key="v" go={setS} email={user.email}/>}
      {s==='pair'&&<Pair key="p" go={setS}/>}
      {s==='success'&&<Success key="s" go={setS}/>}
      {s==='dash'&&<Dashboard key="d" go={setS} user={user}/>}
    </AnimatePresence>
    {DEV&&<div className="dev"><span>PROTOTYPE NAV</span>{JUMP.map(([k,l])=><button key={k} className={s===k?'on':''} onClick={()=>setS(k)}>{l}</button>)}</div>}
  </MotionConfig>)}
