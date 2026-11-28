import {useEffect,useState} from 'react'
import {motion} from 'framer-motion'
import {Screen,Glass,CardHead,Stack,Rise,Btn,Chip} from '../components/ui'
import {Go} from '../types'
import {api,sleep} from '../lib/mockApi'
export default function Verify({go,email}:{go:Go;email:string}){
  const [ok,setOk]=useState(false),[ld,setLd]=useState(false),[sending,setSending]=useState(false),[tried,setTried]=useState(false),[cool,setCool]=useState(0),[sent,setSent]=useState(false),[fail,setFail]=useState('')
  useEffect(()=>{if(cool<=0)return;const t=setTimeout(()=>setCool(cool-1),1000);return()=>clearTimeout(t)},[cool])
  const refresh=async()=>{
    setFail('');setLd(true)
    let verified=false
    try{verified=await api.checkEmailVerified();setTried(true)}
    catch(err){setFail(err instanceof Error?err.message:'Could not check verification status. Please try again.')}
    setLd(false)
    if(verified){setOk(true);await sleep(1400);go('pair')}
  }
  const resend=async()=>{
    setFail('');setSending(true)
    try{await api.resendVerification();setCool(30);setSent(true)}
    catch(err){setFail(err instanceof Error?err.message:'Could not resend the verification email. Please try again.')}
    finally{setSending(false)}
  }
  return(<Screen><div className="mid"><Glass><CardHead l="EMAIL VERIFICATION" r="SEC 04"/><Stack>
    <Rise><svg width="110" height="96" viewBox="0 0 110 96" fill="none" stroke="#202735" strokeWidth="2" strokeLinejoin="round" style={{filter:'drop-shadow(0 6px 14px rgba(32,39,53,.2))'}}>
      <rect x="12" y="26" width="86" height="58" rx="10"/>
      <motion.path animate={{d:ok?'M14 28L55 8L96 28':'M14 28L55 58L96 28'}} transition={{duration:.8,ease:[.2,.8,.2,1]}}/>
      <motion.path d="M38 66l12 12 24-26" stroke="#159B69" strokeWidth="3.5" initial={{pathLength:0}} animate={{pathLength:ok?1:0}} transition={{delay:.5,duration:.6}}/></svg></Rise>
    <Rise><h1 style={{marginTop:14}}>{ok?'Email verified':'Verify your email'}</h1></Rise>
    <Rise><p className="sub">We sent a link to <b style={{color:'var(--tx)'}}>{email}</b>. Open it, then refresh. Access stays locked until the backend confirms.</p></Rise>
    <Rise style={{margin:'22px 0 6px'}}><Chip tone={ok?'ok':tried?'er':'a'}>{ok?'VERIFIED · BACKEND CONFIRMED':tried?'NOT VERIFIED YET':'AWAITING VERIFICATION'}</Chip></Rise>
    <Rise style={{display:'grid',gap:10,marginTop:16}}>
      <Btn full loading={ld} disabled={ok} onClick={refresh}>Refresh verification status</Btn>
      <Btn full v="g" disabled={cool>0||ok||sending} onClick={resend}>{sending?'Sending…':cool>0?`Resend in ${cool}s`:sent?'Resend again':'Resend email'}</Btn>
    </Rise>
    {fail&&<Rise><p className="alert" role="alert" style={{marginTop:12}}>{fail}</p></Rise>}
    <Rise><p className="hint" style={{marginTop:18}}>PROTOTYPE · 1ST REFRESH = NOT VERIFIED, 2ND = VERIFIED</p></Rise>
  </Stack></Glass></div></Screen>)}
