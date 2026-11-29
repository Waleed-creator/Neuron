import {useState} from 'react'
import {AnimatePresence,motion} from 'framer-motion'
import {AuthLayout,Glass,Stack,Rise,Field,Btn,Check,Strength} from '../components/ui'
import {Go} from '../types'
import {core,cleanUsername,PASSWORD_MIN,USERNAME,User} from '../lib/core'

type Errors=Record<string,string>
const usernameError=(v:string)=>USERNAME.test(cleanUsername(v))?'':'3 to 32 characters: letters, digits, dots, dashes or underscores'
const passwordError=(v:string)=>v.length>=PASSWORD_MIN?'':`At least ${PASSWORD_MIN} characters`
const only=(e:Errors)=>Object.fromEntries(Object.entries(e).filter(([,v])=>v))

const Alert=({text}:{text:string})=>(
  <AnimatePresence>{text&&<motion.div className="alert" role="alert" initial={{opacity:0,height:0}} animate={{opacity:1,height:'auto'}} exit={{opacity:0,height:0}}>{text}</motion.div>}</AnimatePresence>)

function Card({title,sub,children,onSubmit}:{title:string;sub:string;children:React.ReactNode;onSubmit?:(e:React.FormEvent)=>void}){
  const inner=<Stack>
    <Rise><h1>{title}</h1><p className="sub" style={{marginTop:6,fontSize:14}}>{sub}</p></Rise>
    <div className="stack">{children}</div>
  </Stack>
  return(<AuthLayout><Glass className="formcard pad">{onSubmit?<form onSubmit={onSubmit} noValidate>{inner}</form>:inner}</Glass></AuthLayout>)}

// First run: the household's owner.
export function Setup({go,done}:{go:Go;done:(user:User,recoveryKey:string)=>void}){
  const [f,setF]=useState({n:'',u:'',p:'',c:''}),[er,setEr]=useState<Errors>({}),[ld,setLd]=useState(false),[fail,setFail]=useState('')
  const set=(k:keyof typeof f)=>(v:string)=>{setF(s=>({...s,[k]:v}));setEr(e=>({...e,[k]:''}))}
  const submit=async(ev:React.FormEvent)=>{ev.preventDefault();setFail('')
    const e=only({n:f.n.trim()?'':'Enter your name',u:usernameError(f.u),p:passwordError(f.p),c:f.c===f.p?'':'Passwords do not match'})
    setEr(e);if(Object.keys(e).length)return
    setLd(true)
    const res=await core.setup({name:f.n.trim(),username:cleanUsername(f.u),password:f.p})
    setLd(false)
    if(res.ok)done(res.user,res.recoveryKey)
    else setFail(res.message)
  }
  return(<Card title="Set up NEURON" sub="You become the owner of NEURON on this computer. Everything stays on this computer." onSubmit={submit}>
    <Field label="Your name" value={f.n} onChange={set('n')} error={er.n} auto="name"/>
    <Field label="Username" value={f.u} onChange={set('u')} error={er.u} auto="username"/>
    <Field label="Password" type="password" value={f.p} onChange={set('p')} error={er.p} auto="new-password"/>
    <AnimatePresence>{f.p&&<motion.div initial={{opacity:0,height:0}} animate={{opacity:1,height:'auto'}} exit={{opacity:0,height:0}}><Strength v={f.p}/></motion.div>}</AnimatePresence>
    <Field label="Confirm password" type="password" value={f.c} onChange={set('c')} error={er.c} auto="new-password"/>
    <Alert text={fail}/>
    <Rise><Btn full loading={ld} type="submit">Create owner account</Btn></Rise>
    <Rise className="rowb" style={{justifyContent:'center'}}><button type="button" className="lnk" onClick={()=>go('welcome')}>Back</button></Rise>
  </Card>)}

export function SignIn({go,done}:{go:Go;done:(user:User)=>void}){
  const [u,setU]=useState(''),[p,setP]=useState(''),[er,setEr]=useState<Errors>({}),[ld,setLd]=useState(false),[fail,setFail]=useState('')
  const submit=async(ev:React.FormEvent)=>{ev.preventDefault();setFail('')
    const e=only({u:u.trim()?'':'Enter your username',p:p?'':'Enter your password'})
    setEr(e);if(Object.keys(e).length)return
    setLd(true)
    const res=await core.login({username:cleanUsername(u),password:p})
    setLd(false)
    if(res.ok)done(res.user)
    else{setFail(res.message);setP('')}
  }
  return(<Card title="Sign in" sub="Sign in to NEURON on this computer." onSubmit={submit}>
    <Field label="Username" value={u} onChange={v=>{setU(v);setEr(e=>({...e,u:''}))}} error={er.u} auto="username"/>
    <Field label="Password" type="password" value={p} onChange={v=>{setP(v);setEr(e=>({...e,p:''}))}} error={er.p} auto="current-password"/>
    <Alert text={fail}/>
    <Rise><Btn full loading={ld} type="submit">Sign in</Btn></Rise>
    <Rise className="rowb" style={{justifyContent:'center'}}><button type="button" className="lnk" onClick={()=>go('recover')}>Forgot password?</button></Rise>
  </Card>)}

// A new password with the recovery key. The key is used up and a new one is shown.
export function Recover({go,done}:{go:Go;done:(user:User,recoveryKey:string)=>void}){
  const [f,setF]=useState({u:'',k:'',p:'',c:''}),[er,setEr]=useState<Errors>({}),[ld,setLd]=useState(false),[fail,setFail]=useState('')
  const set=(k:keyof typeof f)=>(v:string)=>{setF(s=>({...s,[k]:v}));setEr(e=>({...e,[k]:''}))}
  const submit=async(ev:React.FormEvent)=>{ev.preventDefault();setFail('')
    const e=only({u:f.u.trim()?'':'Enter your username',k:f.k.trim()?'':'Enter your recovery key',p:passwordError(f.p),c:f.c===f.p?'':'Passwords do not match'})
    setEr(e);if(Object.keys(e).length)return
    setLd(true)
    const res=await core.recover({username:cleanUsername(f.u),recoveryKey:f.k,newPassword:f.p})
    setLd(false)
    if(res.ok)done(res.user,res.recoveryKey)
    else setFail(res.message)
  }
  return(<Card title="Reset your password" sub="Use the recovery key you saved when NEURON was set up." onSubmit={submit}>
    <Field label="Username" value={f.u} onChange={set('u')} error={er.u} auto="username"/>
    <Field label="Recovery key" value={f.k} onChange={set('k')} error={er.k} auto="off"/>
    <Field label="New password" type="password" value={f.p} onChange={set('p')} error={er.p} auto="new-password"/>
    <Field label="Confirm new password" type="password" value={f.c} onChange={set('c')} error={er.c} auto="new-password"/>
    <Alert text={fail}/>
    <Rise><Btn full loading={ld} type="submit">Reset password</Btn></Rise>
    <Rise className="rowb" style={{justifyContent:'center'}}><button type="button" className="lnk" onClick={()=>go('signin')}>Back to sign in</button></Rise>
  </Card>)}

// Shown once, right after setup, a reset or a new key: the core keeps only a hash of it.
// Continue tells the core the key is saved; until then NEURON asks for a new key at start.
export function RecoveryKey({value,renewed,next}:{value:string;renewed:boolean;next:()=>Promise<string>}){
  const [saved,setSaved]=useState(false),[copied,setCopied]=useState(false),[er,setEr]=useState(''),[ld,setLd]=useState(false),[fail,setFail]=useState('')
  const copy=async()=>{try{await navigator.clipboard.writeText(value);setCopied(true)}catch{setCopied(false)}}
  const go=async()=>{
    if(!saved)return setEr('Save the key first: NEURON cannot show it again')
    setLd(true);setFail('')
    const problem=await next()
    setLd(false);setFail(problem)
  }
  return(<Card title={renewed?'Your new recovery key':'Save your recovery key'}
    sub={renewed?'Your old key no longer works. Keep this one somewhere safe.':'If you forget your password, this key is the only way back in. NEURON shows it only now.'}>
    <Rise><div className="rkey" aria-label="Recovery key">{value}</div></Rise>
    <Rise><Btn full v="g" type="button" onClick={copy}>{copied?'Copied':'Copy key'}</Btn></Rise>
    <Check on={saved} set={v=>{setSaved(v);setEr('')}} error={er}>I have saved my recovery key somewhere safe</Check>
    <Alert text={fail}/>
    <Rise><Btn full type="button" loading={ld} onClick={go}>Continue</Btn></Rise>
  </Card>)}

// A new recovery key for the signed-in user: when the last one was never saved, or from
// Settings. Asks for the password again.
export function NewRecoveryKey({unsaved,done,back,signedOut}:{unsaved:boolean;done:(recoveryKey:string)=>void;back:()=>void;signedOut:()=>void}){
  const [p,setP]=useState(''),[er,setEr]=useState(''),[ld,setLd]=useState(false),[fail,setFail]=useState('')
  const submit=async(ev:React.FormEvent)=>{ev.preventDefault();setFail('')
    if(!p)return setEr('Enter your password')
    setLd(true)
    const res=await core.newRecoveryKey({password:p})
    setLd(false)
    if(res.ok)return done(res.recoveryKey)
    if(res.error==='signed_out')return signedOut()
    setFail(res.message);setP('')
  }
  return(<Card title="Make a new recovery key"
    sub={unsaved?'Your last recovery key was not saved, and without it a forgotten password cannot be reset. Enter your password to make a new one.':'Your current recovery key will stop working. Enter your password to make a new one.'}
    onSubmit={submit}>
    <Field label="Password" type="password" value={p} onChange={v=>{setP(v);setEr('')}} error={er} auto="current-password"/>
    <Alert text={fail}/>
    <Rise><Btn full loading={ld} type="submit">Make a new key</Btn></Rise>
    <Rise className="rowb" style={{justifyContent:'center'}}><button type="button" className="lnk" onClick={back}>{unsaved?'Not now':'Back'}</button></Rise>
  </Card>)}

// The signed-in user's account.
export function Settings({user,newKey,back}:{user:User;newKey:()=>void;back:()=>void}){
  return(<Card title="Settings" sub="Your account on this computer.">
    <Rise><div className="acct"><span>Name</span><b>{user.name}</b><span>Username</span><b>{user.username}</b><span>Role</span><b>{user.role[0].toUpperCase()+user.role.slice(1)}</b></div></Rise>
    <Rise><Btn full v="g" type="button" onClick={newKey}>Make a new recovery key</Btn></Rise>
    <Rise className="rowb" style={{justifyContent:'center'}}><button type="button" className="lnk" onClick={back}>Back</button></Rise>
  </Card>)}
