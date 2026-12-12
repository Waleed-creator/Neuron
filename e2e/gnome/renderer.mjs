// Click the visible avatar in the isolated GNOME test renderer, at its actual face coordinates.
import {readFile} from 'node:fs/promises'
import path from 'node:path'
const profile=path.join(process.env.WORK,'cfg','neuron')
const port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]
const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
const action=process.argv[2] ?? 'click'
const inMaster=['explore','close','master-state','light-setting','sign-out'].includes(action)
const page=pages.find(p=>p.type==='page'&&new URL(p.url).pathname.endsWith('/renderer-dist/index.html') && (new URL(p.url).hash==='#master')===inMaster)
if(!page)throw Error('Test page is unavailable')
const socket=new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject})
let next=0
function command(method,params){
  const id=++next;
  return new Promise((resolve,reject)=>{
    const listener=event=>{
      const msg=JSON.parse(event.data)
      if(msg.id!==id)return
      socket.removeEventListener('message',listener)
      if(msg.error)reject(Error(msg.error.message));else resolve(msg.result)
    }
    socket.addEventListener('message',listener)
    socket.send(JSON.stringify({id,method,params}))
  })
}
try {
  const evalPage=async expression=>(await command('Runtime.evaluate',{expression,returnByValue:true})).result.value
  if(action==='explore'||action==='close'){
    const label=action==='explore'?'Explore':'Close Master Window'
    if(!await evalPage(`(() => {const b=document.querySelector('[aria-label="${label}"]'); if(!b)return false;b.click();return true})()`))throw Error('Master control unavailable: '+label)
  }else if(action==='master-state'){
    console.log(await evalPage("document.querySelector('.work-area h2')?.textContent"))
  }else if(action==='light-setting'||action==='sign-out'){
    await evalPage('document.querySelector(".account-menu > button").click()')
    const label=action==='sign-out'?'Sign out':'Settings'
    const select=await evalPage(`(() => {const b=[...document.querySelectorAll('.account-list button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b)return false;b.click();return true})()`)
    if(!select)throw Error('Missing native account action')
    if(action==='light-setting'){
      let found=false
      for(let i=0;i<40&&!found;i++){
        found=await evalPage("(() => {const b=document.querySelector('.theme.light');if(!b)return false;b.click();return true})()")
        if(!found)await new Promise(r=>setTimeout(r,50))
      }
      if(!found)throw Error('Settings unavailable')
    }
  }else if(action==='signed-out'){
    console.log(await evalPage("!document.querySelector('.home') && document.body.innerText.includes('Sign in')"))
  }else if(action==='home-state'){
    console.log(JSON.stringify(await evalPage("(() => {const r=document.querySelector('.desktop-avatar').getBoundingClientRect();return {x:r.x+r.width*.5,y:r.y+r.height*.635,width:r.width,disabled:document.querySelector('.holo').disabled,theme:document.documentElement.dataset.theme}})()")))
  }else{
    const coords=await evalPage("(() => {const b=document.querySelector('.holo');if(!b || b.disabled)return null;const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()")
    if(!coords)throw Error('Home is not ready for input')
    await command('Input.dispatchMouseEvent',{type:'mouseMoved',...coords})
    await command('Input.dispatchMouseEvent',{type:'mousePressed',...coords,button:'left',clickCount:1})
    await command('Input.dispatchMouseEvent',{type:'mouseReleased',...coords,button:'left',clickCount:1})
    console.log('Home after click:',await evalPage("document.querySelector('.home')?.className"))
  }
} finally {socket.close()}
