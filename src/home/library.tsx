import {useEffect,useState} from 'react'
import {core,type SystemStatus} from '../lib/core'
import {fieldLabels,validExtension,type Extension,type FieldId} from '../../shared/extensions'
import type {Module,HomeActions} from './modules'

export interface Installed {tool:Extension;enabled:boolean;shortcut:string}
export interface Library {pins:string[];installed:Installed[]}
export function loadLibrary(key:string):Library{
  try {
    const data=JSON.parse(localStorage.getItem(key)??'null')
    if(Array.isArray(data?.pins)&&Array.isArray(data?.installed))return {
      pins:data.pins.filter((p:unknown)=>typeof p==='string'),
      installed:data.installed.filter((e:Installed)=>validExtension(e?.tool)&&typeof e.enabled==='boolean'&&typeof e.shortcut==='string')
    }
  } catch { /* Missing or unreadable preferences start with the built-in tools. */ }
  return {pins:['devices'],installed:[]}
}

function fieldValue(field:FieldId,system:SystemStatus){
  const b=system.backups
  switch(field){
    case 'version':return system.version
    case 'schema':return String(system.schemaVersion)
    case 'uptime':return Math.floor(system.uptimeSeconds/60)+' min'
    case 'backupsKept':return b.listingUnavailable?'Unavailable':String(b.count)
    case 'lastBackup':return b.listingUnavailable?'Unavailable':b.latestAt?new Date(b.latestAt).toLocaleString():'None yet'
  }
}
function ExtensionPage({tool,actions}:{tool:Extension;actions:HomeActions}){
  const [status,setStatus]=useState<SystemStatus|null>(null),[problem,setProblem]=useState('')
  useEffect(()=>{
    let live=true
    core.system().then(answer=>{
      if(!live)return
      if(answer.ok)setStatus(answer)
      else if(answer.error==='signed_out')actions.signedOut()
      else setProblem(answer.message)
    }).catch(()=>{if(live)setProblem('Could not reach the Hub.')})
    return ()=>{live=false}
  },[actions])
  return problem?<p role="alert">{problem}</p>:status?<dl className="tool-values">{tool.fields.map(field=>
    <div key={field}><dt>{fieldLabels[field]}</dt><dd>{fieldValue(field,status)}</dd></div>)}</dl>:<p role="status">Reading Hub status…</p>
}
export function extensionModule({tool}:Installed):Module {
  return {id:'extension/'+tool.id,label:tool.name,icon:'layers',keywords:tool.description+' '+tool.category,
    description:tool.description,panel:props=><ExtensionPage tool={tool} actions={props.actions}/>}
}
