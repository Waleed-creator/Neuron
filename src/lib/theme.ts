// NEURON's two looks, Light and Dark. Settings offers System (the default: the look the computer's
// light or dark setting asks for, followed as it changes), Light or Dark. This computer keeps the
// choice in NEURON's own profile (localStorage). styles.css holds both looks and <html data-theme>
// picks one; the background and the home's avatar (its Light or Dark materials), which
// draw their own colours, read them again on the 'neuron-theme' event.

export type Look='light'|'dark'
export type Choice='system'|Look
export const CHOICES:Choice[]=['system','light','dark']
const KEY='neuron.theme'

// Anything else saved (nothing yet, or NEURON 1.7's Cyan and Laal) means System.
export const parseChoice=(saved:string|null):Choice=>saved==='light'||saved==='dark'?saved:'system'
export const lookFor=(choice:Choice,systemDark:boolean):Look=>choice==='system'?(systemDark?'dark':'light'):choice

export const savedChoice=()=>parseChoice(localStorage.getItem(KEY))
let media:MediaQueryList|undefined
const system=()=>(media??=matchMedia('(prefers-color-scheme: dark)'))

function show(look:Look){
  window.neuron?.themeChanged(look,savedChoice())
  if(document.documentElement.dataset.theme===look)return
  document.documentElement.dataset.theme=look
  dispatchEvent(new Event('neuron-theme'))
}

// The look is in place before the first frame, so NEURON never starts in the other one. The main
// process hears it too (the window's colour), and System follows the computer from here on.
export function startTheme(){
  const look=lookFor(savedChoice(),system().matches)
  document.documentElement.dataset.theme=look
  window.neuron?.themeChanged(look,savedChoice())
  addEventListener('storage',event=>{
    if(event.key===KEY)show(lookFor(savedChoice(),system().matches))
  })
  system().addEventListener('change',()=>{if(savedChoice()==='system')show(lookFor('system',system().matches))})
}

export function choose(choice:Choice){
  localStorage.setItem(KEY,choice)
  show(lookFor(choice,system().matches))
}

// A colour of the current look, as styles.css writes it ("#38D5F0", "rgba(...)").
export const themeColour=(name:string)=>getComputedStyle(document.documentElement).getPropertyValue(name).trim()
