import {useState,ReactNode} from 'react'
import {motion,AnimatePresence,HTMLMotionProps,Variants} from 'framer-motion'

export const ease=[.2,.8,.2,1] as const
export const stagger:Variants={hidden:{},show:{transition:{staggerChildren:.07,delayChildren:.2}}}
// Opacity and a small move only: blur is costly on the GPU and made screen changes stutter.
export const rise:Variants={hidden:{opacity:0,y:10},show:{opacity:1,y:0,transition:{duration:.4,ease}}}

export const Screen=({children,cls=''}:{children:ReactNode;cls?:string})=>(
  <motion.main className={'screen '+cls}
    initial={{opacity:0,y:8}}
    animate={{opacity:1,y:0,transition:{duration:.35,ease}}}
    exit={{opacity:0,transition:{duration:.25}}}>{children}</motion.main>)
export const Stack=({children,className=''}:{children:ReactNode;className?:string})=>(
  <motion.div className={className} variants={stagger} initial="hidden" animate="show">{children}</motion.div>)
export const Rise=(p:HTMLMotionProps<'div'>)=><motion.div variants={rise} {...p}/>

/* ───────── Icons ───────── */
const P:Record<string,string>={
  shield:'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',gear:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  power:'M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0',eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeoff:'M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.6 6.7C3.7 8.6 2 12 2 12s4 6 10 6c1.5 0 2.8-.4 4-.9',
  search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  lock:'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v2',
  close:'M6 6l12 12M18 6L6 18',server:'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',pulse:'M3 12h4l3-7 4 14 3-7h4',phone:'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18.5h2',key:'M14.5 9.5a4 4 0 1 0-1.7 3.3L19 19M16.5 16.5l2-2M18 18l1.5-1.5'}
export const Icon=({n,s=20}:{n:string;s?:number})=>(
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={P[n]}/></svg>)

/* ───────── NEURON logo: the robot from the app icon, drawn as a hologram ───────── */
// Lines in the hologram colour (CSS `color` of .logo), a faint glass face, a lit visor with
// dark eyes: the same robot as the app icon, made for the dark theme.
const VOID='#070B12'
export function NeuronLogo({size=120}:{size?:number}){
  return(
  <svg className="logo" width={size} height={size*.8} viewBox="0 0 130 104" fill="none" role="img" aria-label="NEURON">
    <g stroke="currentColor" strokeWidth="4" strokeLinecap="round"><path d="M47 22V12M83 22V12"/></g>
    <circle cx="47" cy="8.5" r="5" fill="currentColor" fillOpacity=".15" stroke="currentColor" strokeWidth="3"/>
    <circle cx="83" cy="8.5" r="5" fill="currentColor" fillOpacity=".15" stroke="currentColor" strokeWidth="3"/>
    <rect x="5" y="46" width="22" height="26" rx="11" fill="currentColor" fillOpacity=".1" stroke="currentColor" strokeWidth="5"/>
    <rect x="103" y="46" width="22" height="26" rx="11" fill="currentColor" fillOpacity=".1" stroke="currentColor" strokeWidth="5"/>
    <rect x="17" y="21" width="96" height="78" rx="39" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="6"/>
    <rect x="33" y="40" width="64" height="38" rx="19" fill="currentColor"/>
    <circle cx="53" cy="54" r="5" fill={VOID}/><circle cx="77" cy="54" r="5" fill={VOID}/>
    <g stroke={VOID} strokeWidth="2.6" strokeLinecap="round"><path d="M55 73v-4M59.4 73v-7M63.8 73v-10M68.2 73v-6M72.6 73v-8M77 73v-4"/></g>
  </svg>)}
export const Logo=NeuronLogo


/* ───────── Glass card ───────── */
export function Glass({children,className='',...p}:Omit<HTMLMotionProps<'div'>,'children'>&{children:ReactNode}){
  return <motion.div {...p} className={'glass '+className}>{children}</motion.div>}

/* ───────── Magnetic button ───────── */
type BP=Omit<HTMLMotionProps<'button'>,'children'>&{children:ReactNode;v?:'p'|'g';loading?:boolean;full?:boolean}
export function Btn({children,v='p',loading,full,className='',...p}:BP){
  return(
  <motion.button {...p} className={`btn ${v} ${full?'full':''} ${className}`} whileHover={{scale:1.03}} whileTap={{scale:.96}} disabled={loading||p.disabled}>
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
export function Strength({v}:{v:string}){
  const s=score(v),col=['#F87171','#F87171','#FBBF24','#38D5F0','#34D399'][s]
  return <div className="str">{[0,1,2,3].map(i=><motion.i key={i} animate={{background:i<s?col:'rgba(140,175,220,.14)',boxShadow:i<s?`0 0 8px ${col}66`:'0 0 0 rgba(0,0,0,0)'}}/>)}<span style={{color:col}}>{['','Weak','Fair','Good','Strong'][s]}</span></div>}

export function Check({on,set,children,error}:{on:boolean;set:(b:boolean)=>void;children:ReactNode;error?:string}){
  return(<motion.div variants={rise}>
    <div className="chk" role="checkbox" aria-checked={on} tabIndex={0} onClick={()=>set(!on)} onKeyDown={e=>(e.key===' '||e.key==='Enter')&&(e.preventDefault(),set(!on))}>
      <motion.span className="box" animate={{background:on?'#38D5F0':'rgba(0,0,0,0)',borderColor:on?'#38D5F0':'#8C9AB0',boxShadow:on?'0 0 12px rgba(56,213,240,.5)':'0 0 0 rgba(0,0,0,0)'}}>
        <svg viewBox="0 0 12 12"><motion.path d="M2 6.5l3 3 5-6" fill="none" stroke="#04121A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" animate={{pathLength:on?1:0}} transition={{duration:.25}}/></svg>
      </motion.span><span>{children}</span></div>
    <AnimatePresence>{error&&<motion.p className="ferr" initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}}>{error}</motion.p>}</AnimatePresence>
  </motion.div>)}


export function AuthLayout({children}:{children:ReactNode}){
  return(<Screen>
    <div className="auth">
      <NeuronLogo size={76}/>
      {children}
    </div>
  </Screen>)}

export const AuthInput=Field
export const PasswordStrength=Strength
export const PrimaryButton=Btn
export const SecondaryButton=(p:BP)=><Btn v="g" {...p}/>
