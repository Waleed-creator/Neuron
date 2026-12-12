import {Suspense,useEffect,useEffectEvent,useMemo,useRef,useState} from 'react'
import {Icon} from '../components/ui'
import {core,type User} from '../lib/core'
import {MODULES,type HomeActions,type Module} from './modules'
import {extensionModule,loadLibrary,type Library} from './library'
import {mergeCatalog,starterCatalog} from '../../shared/extensions'
import {version} from '../../package.json'
import Palette from './Palette'
import './master.css'

const pages=['My Tools','Explore','Manage','About'] as const
type Page=typeof pages[number]
const navIcons=['layers','search','gear','info']
const accountTools=MODULES.filter(m=>!m.description)

export default function MasterWindow({user,actions,initial,close,prepared,inactive=false}:{user:User;actions:HomeActions;initial:string;close:()=>void;prepared:boolean;inactive?:boolean}){
  const [page,setPage]=useState<Page>('My Tools'),[activeId,setActive]=useState(initial)
  const [category,setCategory]=useState('All'),[account,setAccount]=useState(false),[palette,setPalette]=useState(initial==='search')
  const [catalogQuery,setCatalogQuery]=useState('')
  const [catalog,setCatalog]=useState(starterCatalog),[refresh,setRefresh]=useState(0),[catalogNote,setCatalogNote]=useState('')
  const storageKey='neuron.library.'+user.id
  const [library,setLibrary]=useState(()=>loadLibrary(storageKey)),[problem,setProblem]=useState('')
  const commands=useMemo(()=>[...MODULES,...library.installed.filter(e=>e.enabled).map(extensionModule)],[library.installed])
  const tools=commands.filter(m=>m.description),active=commands.find(m=>m.id===activeId)
  const Feature=active?.panel
  const accountRef=useRef<HTMLDivElement>(null),focusBack=useRef<HTMLElement|null>(null),heading=useRef<HTMLHeadingElement>(null)
  const save=(next:Library)=>{
    try{localStorage.setItem(storageKey,JSON.stringify(next));setLibrary(next);setProblem('')}
    catch{setProblem('Could not save this change on this computer.')}
  }
  const choose=(m:Module)=>{setAccount(false);setPalette(false);if(m.run)m.run(actions);else setActive(m.id)}
  const navigate=(next:Page)=>{setPage(next);setActive('');setAccount(false)}
  const openSearch=()=>{if(!palette){focusBack.current=document.activeElement as HTMLElement;setPalette(true)}}
  const closeSearch=()=>{setPalette(false);focusBack.current?.focus()}
  const onKey=useEffectEvent((e:KeyboardEvent)=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openSearch();return}
    if(palette)return
    if(e.key==='Escape'){
      if(e.defaultPrevented)return
      if(account){setAccount(false);accountRef.current?.querySelector('button')?.focus()}
      else if(active){navigate('My Tools')}
      else close()
      e.preventDefault()
    }
    if(e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey){
      const binding=library.installed.find(i=>i.enabled && i.shortcut && e.code==='Digit'+i.shortcut)
      if(binding){e.preventDefault();setActive('extension/'+binding.tool.id)}
    }
  })
  useEffect(()=>{if(prepared||inactive)return;const key=(e:KeyboardEvent)=>onKey(e);addEventListener('keydown',key);return()=>removeEventListener('keydown',key)},[prepared,inactive])
  useEffect(()=>{if(!prepared&&!inactive)heading.current?.focus({preventScroll:true})},[prepared,inactive,activeId,page])
  useEffect(()=>{
    if(!account)return
    const outside=(e:PointerEvent)=>{if(!accountRef.current?.contains(e.target as Node))setAccount(false)}
    addEventListener('pointerdown',outside);return()=>removeEventListener('pointerdown',outside)
  },[account])
  const expired=useEffectEvent(()=>actions.signedOut())
  useEffect(()=>{
    if(page!=='Explore'&&page!=='Manage')return
    let live=true
    core.extensions().then(result=>{
      if(!live)return
      if(result.ok){
        const next=mergeCatalog(result.extensions)
        setCatalog(next);setCatalogNote('')
        setCategory(current=>current==='Featured'||next.some(tool=>tool.category===current)?current:'All')
      }
      else if(result.error==='signed_out')expired()
      else setCatalogNote('Hub catalog unavailable. Showing the last available catalog.')
    }).catch(()=>{if(live)setCatalogNote('Hub catalog unavailable. Showing the last available catalog.')})
    return()=>{live=false}
  },[page,refresh])
  const pin=(id:string)=>save({...library,pins:library.pins.includes(id)?library.pins.filter(p=>p!==id):[...library.pins,id]})
  function toolRow(m:Module,featured=false){
    const pinned=library.pins.includes(m.id)
    return <div className={'tool-row'+(featured?' featured-tool':'')} key={m.id}>
      <button className="tool-link" onClick={()=>choose(m)}><Icon n={m.icon} s={featured?38:24}/><span><b>{m.label}</b><small>{m.description}</small>{featured&&<em>Open {m.label}</em>}</span>{featured&&m.id==='devices'&&<span className="device-drawing" aria-hidden="true"><i/><i/></span>}</button>
      <button className="icon-btn pin-tool" aria-label={(pinned?'Unpin ':'Pin ')+m.label} aria-pressed={pinned} onClick={()=>pin(m.id)}><Icon n="pin" s={16}/></button>
    </div>
  }
  const other=tools.filter(m=>!library.pins.includes(m.id))
  const installed=library.installed
  const updates=installed.filter(i=>catalog.some(e=>e.id===i.tool.id&&e.version>i.tool.version)).length
  const matches=catalog.filter(tool=>(category==='All'||(category==='Featured'?tool.featured:tool.category===category)) &&
    [tool.name,tool.description,tool.category].join(' ').toLowerCase().includes(catalogQuery.trim().toLowerCase()))
  return <section className={'master-layout '+(prepared?'master-prepared':'master')} inert={prepared||inactive} aria-hidden={prepared||inactive||undefined} aria-label="Master Window">
    <header className="master-bar"><span className="master-brand">NEURON</span>
      <button className="tool-search" aria-label="Search tools and actions" onClick={openSearch}><Icon n="search" s={16}/><span>Search tools and actions</span><kbd>Ctrl K</kbd></button>
      <div className="account-menu" ref={accountRef}><button className="icon-btn" aria-label="Account menu" aria-expanded={account} onClick={()=>setAccount(!account)}><Icon n="person"/></button>
        {account&&<div className="account-list">{accountTools.map(m=><button key={m.id} onClick={()=>choose(m)}><Icon n={m.icon} s={16}/>{m.label}</button>)}</div>}
      </div>
      <button className="icon-btn" aria-label="Minimize Master Window" onClick={()=>window.neuron?.master('minimize')}><Icon n="minimize" s={16}/></button>
      <button className="icon-btn" aria-label="Maximize or restore Master Window" onClick={()=>window.neuron?.master('maximize')}><Icon n="maximize" s={14}/></button>
      <button className="icon-btn" aria-label="Close Master Window" onClick={close}><Icon n="close" s={18}/></button>
    </header>
    <nav className="master-nav" aria-label="Library">{pages.map((name,i)=><button key={name} aria-label={name} title={name} aria-current={page===name&&!active?'page':undefined} onClick={()=>navigate(name)}><Icon n={navIcons[i]} s={20}/><span>{name}</span>{name==='Manage'&&updates>0&&<small>{updates}</small>}</button>)}</nav>
    <div className="master-scroll" key={activeId+'-'+page}><div className="work-area">
      {active&&<button className="tool-back" onClick={()=>navigate('My Tools')}><Icon n="back" s={14}/> My Tools</button>}
      <h2 ref={heading} tabIndex={-1}>{active?.label??page}</h2>
      {problem&&<p className="alert" role="alert">{problem}</p>}
      {active&&Feature? <div className="pbody" key={active.id}><Suspense fallback={<p role="status">Opening {active.label}…</p>}><Feature user={user} actions={actions}/></Suspense></div>
      :page==='My Tools'?<>
        {tools.some(m=>library.pins.includes(m.id))&&<><h3>Pinned</h3>{library.pins.map(id=>{const m=tools.find(m=>m.id===id);return m&&toolRow(m,true)})}</>}
        {other.length>0&&<><h3>Tools</h3>{other.map(m=>toolRow(m))}</>}
      </>:page==='About'?<div className="info-card"><b>NEURON</b><p>Desktop · Version {version}</p></div>
      :<>
        {catalogNote&&<p role="status">{catalogNote}</p>}
        {page==='Explore'?<>
          <input type="search" className="catalog-search" aria-label="Search extensions" placeholder="Search extensions" value={catalogQuery} onChange={e=>setCatalogQuery(e.target.value)}/>
          <div className="category-tabs">{[...new Set(['All','Featured',...catalog.map(e=>e.category)])].map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</div>
          {!matches.length&&<p role="status">No matching extensions.</p>}
          {matches.map(tool=>{
            const found=installed.find(e=>e.tool.id===tool.id)
            return <article className="info-card" key={tool.id}>{tool.featured&&category==='All'&&<small>Featured</small>}<h3>{tool.name}</h3><p>{tool.description}</p><small>{tool.category} · Desktop &amp; mobile · v{tool.version}</small>
              {found?<button onClick={()=>navigate('Manage')}>Manage extension</button>:<button onClick={()=>save({...library,installed:[...installed,{tool,enabled:true,shortcut:''}]})}>Install &amp; Enable</button>}</article>
          })}
        </>:<>
          <button className="tool-back" onClick={()=>setRefresh(n=>n+1)}>Check for updates</button>
          {!installed.length&&<div className="info-card"><p>No extensions installed.</p><button onClick={()=>navigate('Explore')}>Explore extensions</button></div>}
          {installed.map(item=>{
            const {tool}=item,newer=catalog.find(e=>e.id===tool.id&&e.version>tool.version)
            const change=(patch:Partial<typeof item>)=>save({...library,installed:installed.map(e=>e===item?{...e,...patch}:e)})
            return <article className="info-card" key={tool.id}><h3>{tool.name}</h3><small>v{tool.version} · {item.enabled?'Enabled':'Disabled'}</small><div className="tool-actions">
              {newer&&<button onClick={()=>change({tool:newer})}>Update to v{newer.version}</button>}
              <button onClick={()=>change({enabled:!item.enabled})}>{item.enabled?'Disable':'Enable'}</button>
              <label>Shortcut <select aria-label={'Shortcut for '+tool.name} value={item.shortcut} onChange={e=>change({shortcut:e.target.value})}><option value="">None</option>{Array.from({length:9},(_,i)=>String(i+1)).map(key=><option key={key} value={key} disabled={installed.some(e=>e!==item&&e.shortcut===key)}>Alt + Shift + {key}</option>)}</select></label>
              <button onClick={()=>save({pins:library.pins.filter(id=>id!=='extension/'+tool.id),installed:installed.filter(e=>e!==item)})}>Uninstall</button>
            </div></article>
          })}
        </>}
      </>}
    </div></div>
    {palette&&<Palette modules={commands} choose={choose} close={closeSearch}/>}
  </section>
}
