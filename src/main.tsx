import './lib/visibility' // must stay first: wraps requestAnimationFrame before animation libraries load
import './lib/idle' // pauses the home's looping animations when nobody uses NEURON
import {createRoot} from 'react-dom/client'
import App from './App'
import {savedTheme} from './lib/theme'
import './styles.css'
// The saved theme is in place before the first frame, so NEURON never starts in the other one.
document.documentElement.dataset.theme=savedTheme()
createRoot(document.getElementById('root')!).render(<App/>)
