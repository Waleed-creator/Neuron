import {useEffect,useState,ReactNode} from 'react'
import {T} from '../tokens'
import {motion,AnimatePresence,useMotionValue,useSpring,useMotionTemplate,HTMLMotionProps,Variants} from 'framer-motion'

export const ease=[.2,.8,.2,1] as const
export const stagger:Variants={hidden:{},show:{transition:{staggerChildren:.07,delayChildren:.2}}}
export const rise:Variants={hidden:{opacity:0,y:20,filter:'blur(8px)'},show:{opacity:1,y:0,filter:'blur(0px)',transition:{duration:.7,ease}}}

export const Screen=({children,cls=''}:{children:ReactNode;cls?:string})=>(
  <motion.main className={'screen '+cls}
    initial={{opacity:0,y:28,scale:.97,filter:'blur(14px)'}}
    animate={{opacity:1,y:0,scale:1,filter:'blur(0px)',transition:{duration:.7,ease}}}
    exit={{opacity:0,y:-18,scale:1.03,filter:'blur(14px)',transition:{duration:.4}}}>{children}</motion.main>)
export const Stack=({children,className=''}:{children:ReactNode;className?:string})=>(
  <motion.div className={className} variants={stagger} initial="hidden" animate="show">{children}</motion.div>)
export const Rise=(p:HTMLMotionProps<'div'>)=><motion.div variants={rise} {...p}/>

/* ───────── Icons ───────── */
const P:Record<string,string>={
  home:'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',chat:'M4 5h16v11H9l-5 4z',grid:'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  shield:'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',gear:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  power:'M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0',eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeoff:'M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.6 6.7C3.7 8.6 2 12 2 12s4 6 10 6c1.5 0 2.8-.4 4-.9',
  search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',phone:'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2'}
export const Icon=({n,s=20}:{n:string;s?:number})=>(
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={P[n]}/></svg>)

/* ───────── NEURON logo: hex frame, electric N, solar node ───────── */
export function NeuronLogo({size=120}:{size?:number}){
  return(
  <svg className="logo" width={size} height={size} viewBox="0 0 120 120" fill="none">
    <g className="spin" style={{['--d' as any]:'60s'}}><circle cx="60" cy="60" r="57" stroke={T.graphite} strokeOpacity=".25" strokeDasharray="1.5 6"/><circle cx="60" cy="3" r="3" fill={T.amber}/></g>
    <motion.path d="M60 7L105 33V87L60 113L15 87V33Z" stroke={T.graphite} strokeOpacity=".55" strokeWidth="1.5" strokeLinejoin="round" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:1.3,ease}}/>
    <motion.path d="M39 83V37L81 83V37" stroke={T.graphite} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:1.2,delay:.35,ease}}/>
    <motion.circle cx="81" cy="37" r="6.5" fill={T.amber} initial={{scale:0}} animate={{scale:[0,1.5,1]}} transition={{delay:1.3,duration:.6}} style={{transformOrigin:'81px 37px'}}/>
    <motion.circle cx="81" cy="37" r="6.5" stroke={T.amber} strokeWidth="1.5" initial={{scale:1,opacity:.8}} animate={{scale:[1,2.6],opacity:[.8,0]}} transition={{delay:1.6,duration:2,repeat:Infinity}} style={{transformOrigin:'81px 37px'}}/>
    <motion.circle cx="39" cy="83" r="4.5" fill={T.cyan} initial={{scale:0}} animate={{scale:[0,1.4,1]}} transition={{delay:1.45,duration:.5}} style={{transformOrigin:'39px 83px'}}/>
  </svg>)}
export const Logo=NeuronLogo

/* ───────── ElectricSignal / SystemStatus / CardHead ───────── */
export function ElectricSignal({w=180,h=36,color=T.cyan}:{w?:number;h?:number;color?:string}){
  const d=`M0 18 H24 L30 18 L36 4 L44 32 L50 18 H${w*.46} L${w*.46+8} 18 L${w*.46+14} 8 L${w*.46+22} 28 L${w*.46+28} 18 H${w}`
  return(<svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none"><path d={d} stroke={T.graphite} strokeOpacity=".16" strokeWidth="1.5"/>
    <motion.path d={d} stroke={color} strokeWidth="2" strokeLinecap="round" initial={{pathLength:.25,pathOffset:0}} animate={{pathOffset:[0,.75]}} transition={{duration:2.2,repeat:Infinity,ease:'linear'}}/></svg>)}
export const SystemStatus=({items}:{items:[string,string,('ok'|'a'|'n')?][]})=>(
  <div className="sysrow">{items.map(([k,v,t='ok'])=><div key={k}><span className={'sd '+(t==='ok'?'':t)}/>{k}<b>{v}</b></div>)}</div>)
export const CardHead=({l,r}:{l:string;r?:string})=><div className="cardhd"><span className="sd a"/><span>{l}</span>{r&&<em>{r}</em>}</div>

/* ───────── Decrypt text reveal ───────── */
const G='01ABCDEF#$%&<>/\\[]{}=+*'
export function Decrypt({text,delay=0,className}:{text:string;delay?:number;className?:string}){
  const [s,setS]=useState(text.replace(/\S/g,'·'))
  useEffect(()=>{let f=0,iv:any;const t=setTimeout(()=>{iv=setInterval(()=>{f++;setS(text.split('').map((c,i)=>c===' '?' ':i<f/1.6?c:G[Math.floor(Math.random()*G.length)]).join(''));if(f>text.length*1.6+2){clearInterval(iv);setS(text)}},28)},delay);return()=>{clearTimeout(t);clearInterval(iv)}},[text,delay])
  return <span className={className} aria-label={text} style={{position:'relative',display:'inline-block',verticalAlign:'top'}}><span style={{visibility:'hidden'}} aria-hidden>{text}</span><span aria-hidden style={{position:'absolute',left:0,top:0,right:0}}>{s}</span></span>}

/* ───────── Glass card: 3D tilt + cursor spotlight + lit edge ───────── */
export function Glass({children,className='',tilt=5,...p}:Omit<HTMLMotionProps<'div'>,'children'>&{children:ReactNode;tilt?:number}){
  const mx=useMotionValue(-400),my=useMotionValue(-400),rx=useSpring(0,{stiffness:140,damping:18}),ry=useSpring(0,{stiffness:140,damping:18})
  const glow=useMotionTemplate`radial-gradient(380px circle at ${mx}px ${my}px, rgba(255,159,28,.10), transparent 65%)`
  const edge=useMotionTemplate`radial-gradient(260px circle at ${mx}px ${my}px, #151B28, rgba(255,159,28,.85) 45%, rgba(244,119,56,.4) 70%, transparent 85%)`
  return(
  <motion.div {...p} className={'glass '+className} style={{rotateX:rx,rotateY:ry,transformPerspective:1200,...(p.style||{})}}
    onMouseMove={e=>{const b=e.currentTarget.getBoundingClientRect(),X=e.clientX-b.left,Y=e.clientY-b.top;mx.set(X);my.set(Y);ry.set((X/b.width-.5)*tilt);rx.set(-(Y/b.height-.5)*tilt)}}
    onMouseLeave={()=>{rx.set(0);ry.set(0);mx.set(-400);my.set(-400)}}>
    <motion.i className="glass-glow" style={{background:glow}}/><motion.i className="glass-edge" style={{background:edge}}/>
    {children}
  </motion.div>)}

/* ───────── Magnetic button ───────── */
type BP=Omit<HTMLMotionProps<'button'>,'children'>&{children:ReactNode;v?:'p'|'g';loading?:boolean;full?:boolean}
export function Btn({children,v='p',loading,full,className='',...p}:BP){
  const x=useSpring(0,{stiffness:220,damping:16}),y=useSpring(0,{stiffness:220,damping:16})
  return(
  <motion.button {...p} className={`btn ${v} ${full?'full':''} ${className}`} style={{x,y}} whileHover={{scale:1.03}} whileTap={{scale:.96}} disabled={loading||p.disabled}
    onMouseMove={e=>{const b=e.currentTarget.getBoundingClientRect();x.set((e.clientX-b.left-b.width/2)*.16);y.set((e.clientY-b.top-b.height/2)*.28)}}
    onMouseLeave={()=>{x.set(0);y.set(0)}}>
    <span className="sheen"/>
    <AnimatePresence mode="wait" initial={false}>
      {loading?<motion.i key="s" className="spinner" initial={{opacity:0,scale:.4}} animate={{opacity:1,scale:1}} exit={{opacity:0}}/>:<motion.span key="t" className="bt" initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-6}}>{children}</motion.span>}
    </AnimatePresence>
  </motion.button>)}

/* ───────── Floating-label field (sanitises paste, built-in show/hide) ───────── */
export function Field({label,value,onChange,type='text',error,auto}:{label:string;value:string;onChange:(v:string)=>void;type?:string;error?:string;auto?:string}){
  const [show,setShow]=useState(false),[f,setF]=useState(false),up=f||value!=='',pw=type==='password'
  const paste=(e:React.ClipboardEvent<HTMLInputElement>)=>{e.preventDefault();let v=e.clipboardData.getData('text');v=pw?v.replace(/[\r\n]+/g,''):type==='email'?v.replace(/\s+/g,''):v.replace(/\s+/g,' ').trim()
    const el=e.currentTarget;onChange(value.slice(0,el.selectionStart??value.length)+v+value.slice(el.selectionEnd??value.length))}
  return(
  <motion.div variants={rise}>
    <motion.div className={'field'+(f?' f':'')+(error?' bad':'')} animate={error?{x:[0,-9,9,-6,6,0]}:{x:0}} transition={{duration:.4}}>
      <input value={value} type={pw&&show?'text':type} onChange={e=>onChange(e.target.value)} onFocus={()=>setF(true)} onBlur={()=>setF(false)} onPaste={paste} spellCheck={false} autoCapitalize="off" autoComplete={auto}/>
      <motion.label animate={{y:up?-11:0,scale:up?.76:1}} transition={{duration:.2}}>{label}</motion.label>
      {pw&&<button type="button" className="eye" aria-label="Show or hide password" onClick={()=>setShow(!show)}><Icon n={show?'eyeoff':'eye'} s={18}/></button>}
      <motion.span className="fline" animate={{scaleX:f?1:0}} transition={{duration:.35,ease}}/>
    </motion.div>
    <AnimatePresence>{error&&<motion.p className="ferr" initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}}>{error}</motion.p>}</AnimatePresence>
  </motion.div>)}

export const score=(v:string)=>[v.length>=10,/\d/.test(v),/[^\w\s]/.test(v),/[a-z]/.test(v)&&/[A-Z]/.test(v)].filter(Boolean).length
export const pwValid=(v:string)=>v.length>=10&&/\d/.test(v)&&/[^\w\s]/.test(v)
export function Strength({v}:{v:string}){
  const s=score(v),col=['#DB4455','#DB4455','#E5A000','#202735','#159B69'][s]
  return <div className="str">{[0,1,2,3].map(i=><motion.i key={i} animate={{background:i<s?col:'rgba(130,170,255,.14)',boxShadow:i<s?`0 0 8px ${col}66`:'0 0 0 rgba(0,0,0,0)'}}/>)}<span style={{color:col}}>{['','Weak','Fair','Good','Strong'][s]}</span></div>}

export function Check({on,set,children,error}:{on:boolean;set:(b:boolean)=>void;children:ReactNode;error?:string}){
  return(<motion.div variants={rise}>
    <div className="chk" role="checkbox" aria-checked={on} tabIndex={0} onClick={()=>set(!on)} onKeyDown={e=>(e.key===' '||e.key==='Enter')&&(e.preventDefault(),set(!on))}>
      <motion.span className="box" animate={{background:on?'#151B28':'rgba(0,0,0,0)',borderColor:on?'#151B28':'#667085',boxShadow:on?'0 0 12px rgba(255,159,28,.5)':'0 0 0 rgba(0,0,0,0)'}}>
        <svg viewBox="0 0 12 12"><motion.path d="M2 6.5l3 3 5-6" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" animate={{pathLength:on?1:0}} transition={{duration:.25}}/></svg>
      </motion.span><span>{children}</span></div>
    <AnimatePresence>{error&&<motion.p className="ferr" initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}}>{error}</motion.p>}</AnimatePresence>
  </motion.div>)}

export const Chip=({tone='n',children}:{tone?:'n'|'a'|'ok'|'er';children:ReactNode})=><span className={'chip '+tone}><i/>{children}</span>

/* ───────── Trust chain illustration (Desktop → API → Phone) ───────── */
export function TrustChain(){
  const N=[{y:40,t:'MASTER',s:'Electron desktop'},{y:190,t:'NEURON API',s:'ASP.NET Core · Firebase'},{y:340,t:'SLAVE',s:'Flutter · biometric key'}]
  return(
  <svg className="chain" viewBox="0 0 320 400" fill="none">
    <defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={T.graphite}/><stop offset="1" stopColor={T.amber}/></linearGradient></defs>
    <line x1="160" y1="94" x2="160" y2="188" stroke="url(#lg)" strokeOpacity=".6" strokeDasharray="3 6" className="dash"/>
    <line x1="160" y1="244" x2="160" y2="338" stroke="url(#lg)" strokeOpacity=".6" strokeDasharray="3 6" className="dash"/>
    {[92,242].map((y,i)=><motion.circle key={i} cx="160" r="4" fill={i?T.amber:T.cyan} animate={{cy:[y,y+96],opacity:[0,1,1,0]}} transition={{duration:1.8,repeat:Infinity,delay:i*.9,ease:'easeInOut'}}/>)}
    {N.map((n,i)=>(
      <motion.g key={i} initial={{opacity:0,y:16}} animate={{opacity:1,y:0}} transition={{delay:.5+i*.2,duration:.7,ease}}>
        <rect x="40" y={n.y} width="240" height="54" rx="12" fill="#fff" stroke={T.graphite} strokeOpacity=".16"/>
        <circle cx="68" cy={n.y+27} r="6" fill={i===1?T.violet:T.graphite}><animate attributeName="opacity" values="1;.35;1" dur="2.4s" begin={`${i*.5}s`} repeatCount="indefinite"/></circle>
        <text x="90" y={n.y+24} fill={T.graphite} fontSize="11" fontFamily="IBM Plex Mono,monospace" letterSpacing="2">{n.t}</text>
        <text x="90" y={n.y+41} fill={T.tech} fontSize="11" fontFamily="Manrope,sans-serif">{n.s}</text>
      </motion.g>))}
  </svg>)}

export function AuthLayout({eyebrow,title,text,children}:{eyebrow:string;title:string;text:string;children:ReactNode}){
  return(<Screen>
    <div className="auth">
      <div className="hero">
        <motion.div className="eyebrow" initial={{opacity:0,x:-14}} animate={{opacity:1,x:0}} transition={{delay:.2}}>{eyebrow}</motion.div>
        <h2><Decrypt text={title} delay={250}/></h2>
        <motion.p className="sub" initial={{opacity:0}} animate={{opacity:1}} transition={{delay:.8}}>{text}</motion.p>
        <TrustChain/>
      </div>
      {children}
    </div>
  </Screen>)}

export const AuthInput=Field
export const PasswordStrength=Strength
export const PrimaryButton=Btn
export const SecondaryButton=(p:BP)=><Btn v="g" {...p}/>
