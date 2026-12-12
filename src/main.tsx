import './lib/visibility' // must stay first: wraps requestAnimationFrame before animation libraries load
import './lib/idle' // pauses the home's looping animations when nobody uses NEURON
import {createRoot} from 'react-dom/client'
import App from './App'
import NativeMaster from './home/NativeMaster'
import {startTheme} from './lib/theme'
import './styles.css'
startTheme()
// NEURON comes up softly on the plain start-up picture once its window is on screen (main.js);
// with no word from the main process (a test's window, a browser) it comes up anyway.
const appear=()=>document.documentElement.classList.add('neuron-shown')
window.neuron?.onShown(appear)
setTimeout(appear,window.neuron?1500:0)
const toolWindow=window.neuron?.surface==='master'
if(toolWindow){document.documentElement.classList.add('native-master','neuron-shown')}
createRoot(document.getElementById('root')!).render(toolWindow?<NativeMaster/>:<App/>)
