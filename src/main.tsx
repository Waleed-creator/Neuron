import './lib/visibility' // must stay first: wraps requestAnimationFrame before animation libraries load
import './lib/idle' // pauses the home's looping animations when nobody uses NEURON
import {createRoot} from 'react-dom/client'
import App from './App'
import './styles.css'
createRoot(document.getElementById('root')!).render(<App/>)
