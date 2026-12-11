import {core} from '../../lib/core'
import {cap,timeOf,useCore,Problem} from './common'
import type {HomeActions} from '../modules'

export default function ActivityPanel({actions}:{actions:HomeActions}){
  const [answer]=useCore(core.activity,actions)
  if(!answer)return null
  if(!answer.ok)return <Problem text={answer.message}/>
  if(!answer.entries.length)return <p className="sub">Nothing has happened yet.</p>
  return(<>
    <h3 className="ph">Latest first</h3>
    <ul className="list">{answer.entries.map(e=>
      <li key={e.id}><b>{cap(e.action)}{e.detail&&<em> · {e.detail}</em>}</b><span>{e.actor} · {timeOf(e.at)}</span></li>)}</ul>
  </>)}
