import {useState} from 'react'
import {AnimatePresence,motion} from 'framer-motion'
import {AuthLayout,CardHead,Glass,Stack,Rise,Field,Btn,Check,Strength,pwValid,score} from '../components/ui'
import {Go,User} from '../types'
import {api} from '../lib/mockApi'
const emailOk=(v:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)

export function Register({go,setUser}:{go:Go;setUser:(u:User)=>void}){
  const [f,setF]=useState({n:'',e:'',p:'',c:'',t:false}),[er,setEr]=useState<Record<string,string>>({}),[ld,setLd]=useState(false),[fail,setFail]=useState('')
  const set=(k:string)=>(v:any)=>{setF(s=>({...s,[k]:v}));if(er[k])setEr(e=>({...e,[k]:''}))}
  const submit=async(ev:React.FormEvent)=>{ev.preventDefault()
    setFail('')
    const e:Record<string,string>={}
    if(f.n.trim().length<2)e.n='Enter your full name'
    if(!emailOk(f.e.trim()))e.e='Enter a valid email address'
    if(!pwValid(f.p))e.p='Min 10 characters, with a number and a symbol'
    if(!f.c||f.c!==f.p)e.c='Passwords do not match'
    if(!f.t)e.t='Please accept the Terms and Privacy Policy'
    setEr(e);if(Object.keys(e).length)return
    setLd(true)
    try{
      const email=f.e.trim().toLowerCase()
      await api.register(f.n.trim(),email,f.p)
      setLd(false)
      setUser({name:f.n.trim(),email})
      go('verify')
    }catch(err){
      setFail(err instanceof Error?err.message:'Account registration failed. Please try again.')
      setLd(false)
    }
  }
  return(
  <AuthLayout eyebrow="Step 01 · Identity" title="Initialize your identity" text="One account. One master desktop. One approving phone. Nothing unlocks until all three agree.">
    <Glass className="formcard pad"><CardHead l="IDENTITY REGISTRATION" r="SEC 02"/><form onSubmit={submit} noValidate>
      <Stack>
        <Rise><h1>Create account</h1><p className="sub" style={{marginTop:6,fontSize:14}}>It takes less than a minute.</p></Rise>
        <div className="stack">
          <Field label="Full name" value={f.n} onChange={set('n')} error={er.n} auto="name"/>
          <Field label="Email address" type="email" value={f.e} onChange={set('e')} error={er.e} auto="email"/>
          <Field label="Password" type="password" value={f.p} onChange={set('p')} error={er.p} auto="new-password"/>
          <AnimatePresence>{f.p&&<motion.div initial={{opacity:0,height:0}} animate={{opacity:1,height:'auto'}} exit={{opacity:0,height:0}}><Strength v={f.p}/></motion.div>}</AnimatePresence>
          <Field label="Confirm password" type="password" value={f.c} onChange={set('c')} error={er.c} auto="new-password"/>
          <Check on={f.t} set={set('t')} error={er.t}>I agree to the <span className="lnk">Terms</span> &amp; <span className="lnk">Privacy Policy</span></Check>
          <AnimatePresence>{fail&&<motion.div className="alert" initial={{opacity:0,height:0}} animate={{opacity:1,height:'auto'}} exit={{opacity:0,height:0}}>{fail}</motion.div>}</AnimatePresence>
          <Rise><Btn full loading={ld} type="submit">Create account</Btn></Rise>
          <Rise className="rowb" style={{justifyContent:'center',fontSize:13,color:'var(--mu)'}}>Already registered?&nbsp;<button type="button" className="lnk" onClick={()=>go('signin')}>Sign in</button></Rise>
        </div>
      </Stack>
    </form></Glass>
  </AuthLayout>)}

export function SignIn({go,setUser}:{go:Go;setUser:(u:User)=>void}){
  const [e,setE]=useState(''),[p,setP]=useState(''),[tr,setTr]=useState(true),[er,setEr]=useState<Record<string,string>>({}),[ld,setLd]=useState(false),[fail,setFail]=useState('')
  const submit=async(ev:React.FormEvent)=>{ev.preventDefault();setFail('')
    const x:Record<string,string>={};if(!emailOk(e))x.e='Enter a valid email address';if(!p)x.p='Password is required'
    setEr(x);if(Object.keys(x).length)return
    setLd(true)
    try{
      await api.signIn(e,p)
      const email=e.trim().toLowerCase()
      setLd(false);setUser({name:email.split('@')[0],email});go('pair')
    }catch(err){setFail(err instanceof Error?err.message:'Sign in failed. Please try again.');setLd(false)}
  }
  return(
  <AuthLayout eyebrow="Step 01 · Identity" title="Welcome back, commander" text="Authenticate on this desktop, then confirm with your phone. Every session is bound to both.">
    <Glass className="formcard pad"><CardHead l="AUTHENTICATION ENGINE" r="SEC 03"/><form onSubmit={submit} noValidate>
      <Stack>
        <Rise><h1>Sign in</h1><p className="sub" style={{marginTop:6,fontSize:14}}>Use the account you registered with.</p></Rise>
        <div className="stack">
          <Field label="Email address" type="email" value={e} onChange={v=>{setE(v);setEr(x=>({...x,e:''}))}} error={er.e} auto="email"/>
          <Field label="Password" type="password" value={p} onChange={v=>{setP(v);setEr(x=>({...x,p:''}))}} error={er.p} auto="current-password"/>
          <Rise className="rowb"><Check on={tr} set={setTr}>Remember trusted device</Check><button type="button" className="lnk">Forgot password?</button></Rise>
          <AnimatePresence>{fail&&<motion.div className="alert" initial={{opacity:0,height:0}} animate={{opacity:1,height:'auto'}} exit={{opacity:0,height:0}}>{fail}</motion.div>}</AnimatePresence>
          <Rise><Btn full loading={ld} type="submit">Sign in</Btn></Rise>
          <Rise className="rowb" style={{justifyContent:'center',fontSize:13,color:'var(--mu)'}}>New to NEURON?&nbsp;<button type="button" className="lnk" onClick={()=>go('register')}>Create account</button></Rise>
        </div>
      </Stack>
    </form></Glass>
  </AuthLayout>)}
