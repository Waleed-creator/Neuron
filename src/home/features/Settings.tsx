import {useState} from 'react'
import type {User} from '../../lib/core'
import {Choice,CHOICES,choose,savedChoice} from '../../lib/theme'
import {cap} from './common'

// This computer's look: System follows the computer's light or dark setting (lib/theme.ts).
const THEME_NAMES:Record<Choice,string>={system:'System',light:'Light',dark:'Dark'}

export default function SettingsPanel({user}:{user:User}){
  const [theme,setTheme]=useState(savedChoice)
  const pick=(t:Choice)=>{choose(t);setTheme(t)}
  return(<>
    <h3 className="ph">Account</h3>
    <div className="acct"><span>Name</span><b>{user.name}</b><span>Username</span><b>{user.username}</b><span>Role</span><b>{cap(user.role)}</b></div>
    <h3 className="ph">Theme</h3>
    <div className="themes">
      {CHOICES.map(t=><button key={t} type="button" className={'theme '+t} aria-pressed={theme===t} onClick={()=>pick(t)}><i/>{THEME_NAMES[t]}</button>)}
    </div>
  </>)}
