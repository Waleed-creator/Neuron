import {useEffect,useMemo,useState} from 'react'
import {AnimatePresence,motion} from 'framer-motion'
import {Screen,Glass,Rise,Stack,Btn,Chip,Icon,ease} from '../components/ui'
import {Go} from '../types'
import {api,sleep,PairState} from '../lib/mockApi'

const N=29
function makeQR(id:string){let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0
  const r=()=>(h=(h*1664525+1013904223)>>>0)/4294967296,out:{x:number;y:number;d:number}[]=[]
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){if((x<8&&y<8)||(x>=N-8&&y<8)||(x<8&&y>=N-8))continue;if(r()>.5)out.push({x,y,d:Math.hypot(x-14,y-14)})}
  return out}
const Finder=({x,y}:{x:number;y:number})=><g><rect x={x+.5} y={y+.5} width="6" height="6" fill="none" stroke="#202735" strokeWidth="1"/><rect x={x+2} y={y+2} width="3" height="3" fill="#202735"/></g>
function QR({id}:{id:string}){
  const cells=useMemo(()=>makeQR(id),[id])
  return(<svg viewBox={`0 0 ${N} ${N}`} shapeRendering="crispEdges">
    <Finder x={0} y={0}/><Finder x={N-7} y={0}/><Finder x={0} y={N-7}/>
    {cells.map(c=><motion.rect key={id+c.x+'-'+c.y} x={c.x} y={c.y} width="1.02" height="1.02" fill="#202735" initial={{opacity:0,scale:0}} animate={{opacity:1,scale:1}} transition={{delay:c.d*.022,duration:.35}} style={{transformOrigin:`${c.x+.5}px ${c.y+.5}px`}}/>)}
  </svg>)}

const STEPS:{k:PairState;t:string}[]=[{k:'waiting',t:'WAITING FOR MOBILE'},{k:'scanned',t:'QR SCANNED'},{k:'identified',t:'DEVICE IDENTIFIED'},{k:'pending',t:'APPROVAL PENDING'},{k:'biometric',t:'BIOMETRIC APPROVAL'},{k:'securing',t:'SECURE CONNECTION'},{k:'connected',t:'PAIRING COMPLETE'}]

/* ───────── Mobile slave simulator (in production this is the Flutter app) ───────── */
type Stage='scan'|'cam'|'review'|'bio'|'scanning'|'done'
function Phone({onClose}:{onClose:()=>void}){
  const [s,setS]=useState<Stage>('scan'),[err,setErr]=useState('')
  const scan=async()=>{setErr('');setS('cam');await sleep(1400);if(!api.mobile.scan()){setS('scan');setErr('QR expired or already used');return}await sleep(600);api.mobile.identify();await sleep(600);api.mobile.review();setS('review')}
  const bio=async()=>{api.mobile.startBiometric();setS('scanning');await sleep(1800);api.mobile.approve();setS('done')}
  const v={initial:{opacity:0,y:14,filter:'blur(6px)'},animate:{opacity:1,y:0,filter:'blur(0px)'},exit:{opacity:0,y:-10,filter:'blur(6px)'},transition:{duration:.35}}
  return(<motion.div className="phone" initial={{opacity:0,x:60,rotate:4}} animate={{opacity:1,x:0,rotate:0}} exit={{opacity:0,x:60}} transition={{duration:.6,ease}}>
    <div className="nt"/>
    <div className="body"><AnimatePresence mode="wait">
      {s==='scan'&&<motion.div key="scan" {...v} style={{display:'flex',flexDirection:'column',alignItems:'center',width:'100%'}}>
        <div className="eyebrow" style={{marginTop:6}}>NEURON Mobile</div><p className="sub" style={{marginTop:0,fontSize:13}}>Scan the QR shown on your desktop</p>
        <div className="cam">{[['top','left'],['top','right'],['bottom','left'],['bottom','right']].map(([a,b])=><i key={a+b} className="c" style={{[a]:10,[b]:10,borderWidth:2,borderStyle:'solid',borderColor:'var(--c2)',borderTopWidth:a==='top'?2:0,borderBottomWidth:a==='bottom'?2:0,borderLeftWidth:b==='left'?2:0,borderRightWidth:b==='right'?2:0} as any}/>)}</div>
        {err&&<p className="ferr" style={{marginBottom:8}}>{err}</p>}
        <Btn full onClick={scan}>Scan desktop QR</Btn></motion.div>}
      {s==='cam'&&<motion.div key="cam" {...v} style={{display:'flex',flexDirection:'column',alignItems:'center'}}>
        <div className="eyebrow" style={{marginTop:6}}>Scanning…</div>
        <div className="cam" style={{width:230,height:230}}><motion.i style={{position:'absolute',left:0,right:0,height:2,background:'var(--c2)',boxShadow:'0 0 16px var(--c2)'}} animate={{top:[8,218,8]}} transition={{duration:1.4,repeat:Infinity,ease:'easeInOut'}}/></div></motion.div>}
      {s==='review'&&<motion.div key="rev" {...v} style={{display:'flex',flexDirection:'column',alignItems:'center',width:'100%',height:'100%'}}>
        <div className="eyebrow" style={{marginTop:6}}>Pairing request</div><h1 style={{fontSize:19}}>Approve this desktop?</h1>
        <div className="kv"><span>ACCOUNT <b>w***@mail.com</b></span><span>DEVICE <b>NEURON-DESKTOP-01</b></span><span>OS <b>Windows 11</b></span><span>CHALLENGE <b>one-time</b></span></div>
        <div style={{display:'flex',gap:10,width:'100%',marginTop:'auto'}}><Btn v="g" style={{flex:1,padding:0}} onClick={()=>{api.mobile.reject();setS('scan')}}>Reject</Btn><Btn style={{flex:1,padding:0}} onClick={()=>setS('bio')}>Approve</Btn></div></motion.div>}
      {(s==='bio'||s==='scanning')&&<motion.div key="bio" {...v} style={{display:'flex',flexDirection:'column',alignItems:'center'}}>
        <div className="eyebrow" style={{marginTop:6}}>Biometric required</div><p className="sub" style={{marginTop:0,fontSize:13}}>Touch the sensor to sign the challenge</p>
        <div className={'fp'+(s==='scanning'?' go':'')} onClick={s==='bio'?bio:undefined}>
          {s==='scanning'&&<motion.i style={{position:'absolute',left:14,right:14,height:2,background:'var(--c2)',boxShadow:'0 0 14px var(--c2)'}} animate={{top:[16,106,16]}} transition={{duration:1,repeat:Infinity,ease:'easeInOut'}}/>}
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
            {['M12 3a8 8 0 0 0-8 8v2M20 13v-2a8 8 0 0 0-5-7.4','M8 20c.5-1.5 1-3 1-5v-4a3 3 0 0 1 6 0v3c0 3 .5 4.5 1.5 6','M12 11v4c0 2.5-.5 4.5-1.5 6M5 14c0 2-.4 3.6-1 5'].map((d,i)=><motion.path key={i} d={d} initial={{pathLength:1}} animate={s==='scanning'?{pathLength:[0,1],opacity:[.3,1]}:{pathLength:1,opacity:.9}} transition={{duration:1,delay:i*.2,repeat:s==='scanning'?Infinity:0}}/>)}</svg></div>
        <p className="mono" style={{fontSize:11,color:'var(--mu)'}}>{s==='scanning'?'Scanning · signing challenge…':'Tap sensor to simulate'}</p></motion.div>}
      {s==='done'&&<motion.div key="done" {...v} style={{display:'flex',flexDirection:'column',alignItems:'center',marginTop:56}}>
        <svg width="96" height="96" viewBox="0 0 120 120" fill="none" stroke="#159B69" strokeWidth="4" strokeLinecap="round"><motion.circle cx="60" cy="60" r="54" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:.7}}/><motion.path d="M36 62l16 16 32-34" initial={{pathLength:0}} animate={{pathLength:1}} transition={{delay:.6,duration:.4}}/></svg>
        <h1 style={{fontSize:19,marginTop:18}}>Challenge signed</h1><p className="sub" style={{fontSize:12}}>Backend is verifying…</p>
        <button className="lnk" style={{marginTop:14}} onClick={onClose}>Close simulator</button></motion.div>}
    </AnimatePresence></div>
  </motion.div>)}

export default function Pair({go}:{go:Go}){
  const [ch,setCh]=useState<{id:string;exp:number}|null>(null),[left,setLeft]=useState(120),[st,setSt]=useState<PairState>('waiting'),[phone,setPhone]=useState(false),[pairError,setPairError]=useState(''),[creating,setCreating]=useState(false)
  const gen=async()=>{
    setCh(null);setLeft(120);setSt('waiting');setPairError('');setCreating(true)
    try{const c=await api.createChallenge();setCh({id:c.id,exp:c.expiresAt})}
    catch(err){setPairError(err instanceof Error?err.message:'Could not create a pairing challenge. Please try again.')}
    finally{setCreating(false)}
  }
  useEffect(()=>{gen()},[])
  useEffect(()=>{if(!ch)return;const t=setInterval(()=>{setLeft(Math.max(0,Math.ceil((ch.exp-Date.now())/1000)));setSt(api.pairStatus())},250);return()=>clearInterval(t)},[ch])
  useEffect(()=>{if(st==='connected'){dispatchEvent(new CustomEvent('neuron:burst',{detail:{x:innerWidth/2,y:innerHeight/2}}));const t=setTimeout(()=>go('success'),1700);return()=>clearTimeout(t)}},[st])
  const idx=Math.max(0,STEPS.findIndex(x=>x.k===st)),exp=st==='expired',mm=String(Math.floor(left/60)).padStart(2,'0'),ss=String(left%60).padStart(2,'0')
  return(<Screen>
    <div className={'pair'+(phone?' with':'')}>
      <Stack>
        <Rise className="eyebrow">Step 03 · Secure device pairing</Rise>
        <Rise><h1 style={{fontSize:'clamp(28px,3vw,40px)',letterSpacing:'-.02em'}}>Link your security companion</h1></Rise>
        <Rise><p className="sub" style={{maxWidth:400}}>This code is single-use and short-lived. It carries only a random challenge ID — never a password or token.</p></Rise>
        <Rise className="howto"><span><b>01</b>Install NEURON Mobile App</span><span><b>02</b>Open the app</span><span><b>03</b>Scan this QR code</span></Rise>
        <Rise className="sts">{STEPS.map((s,i)=><div key={s.k} className={i<idx?'done':i===idx&&!exp?'on':''}>
          {i===idx&&!exp&&<motion.span layoutId="hl" className="hl" transition={{type:'spring',stiffness:300,damping:30}}/>}
          <span className="n">{i<idx?'✓':i+1}</span>{s.t}</div>)}</Rise>
        <Rise style={{marginTop:18,display:'flex',gap:10,flexWrap:'wrap'}}><Btn v="g" onClick={()=>setPhone(p=>!p)}><Icon n="phone" s={16}/>&nbsp;{phone?'Hide':'Open'} mobile simulator</Btn><Btn v="g" loading={creating} onClick={gen}>Regenerate QR</Btn><Btn v="g" onClick={()=>go('signin')}>Cancel pairing</Btn></Rise>
      </Stack>
      <motion.div initial={{opacity:0,scale:.85,rotateY:-25}} animate={{opacity:1,scale:1,rotateY:0}} transition={{delay:.4,duration:.9,ease}} style={{perspective:1000}}>
        <div className="qrwrap"><span className="mock">MOCK QR</span>
          <div className="qrin">{ch&&<QR id={ch.id}/>}
            {ch&&!exp&&st==='waiting'&&<motion.div className="beam" animate={{top:['-14%','100%']}} transition={{duration:2.4,repeat:Infinity,ease:'easeInOut'}}/>}
            <AnimatePresence>{(exp||(st!=='waiting')||pairError||creating)&&<motion.div className="qrx" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}>
              {creating?<><span>CREATING CHALLENGE</span><div className="spinner" style={{borderColor:'rgba(255,255,255,.2)',borderTopColor:'var(--c2)'}}/></>:exp?<><span style={{color:'var(--er)'}}>QR EXPIRED</span><Btn onClick={gen}>Regenerate</Btn></>:pairError?<><span style={{color:'var(--er)'}}>{pairError}</span><Btn onClick={gen}>Retry</Btn></>:<><span style={{color:st==='connected'?'var(--ok)':'var(--c2)'}}>{STEPS[idx].t}</span><div className="spinner" style={{borderColor:'rgba(255,255,255,.2)',borderTopColor:'var(--c2)'}}/></>}
            </motion.div>}</AnimatePresence></div></div>
        <div className="cd"><svg width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="14" fill="none" stroke="rgba(130,170,255,.2)" strokeWidth="3"/><motion.circle cx="17" cy="17" r="14" fill="none" stroke={left<20?'#DB4455':'#00BFEA'} strokeWidth="3" strokeLinecap="round" transform="rotate(-90 17 17)" animate={{pathLength:left/120}} transition={{duration:.3}}/></svg><span style={{color:left<20?'var(--er)':'var(--tx)'}}>{exp?'Expired':`${mm}:${ss}`}</span></div>
      </motion.div>
      <AnimatePresence>{phone&&<Phone onClose={()=>setPhone(false)}/>}</AnimatePresence>
    </div>
  </Screen>)}
