// After IDLE_MS without input, <html> gets the class neuron-idle and the home's looping
// animations pause (styles.css), so an untouched desktop costs almost nothing. Any input
// starts them again. The background's packets do the same on their own
// (components/SolarBackground.tsx).

const IDLE_MS = 8000
const INPUT = ['pointermove', 'pointerdown', 'keydown', 'wheel']

let timer = 0
let lastWake = 0

function wake() {
  const now = Date.now()
  const idle = document.documentElement.classList.contains('neuron-idle')
  // Pointer moves come in bursts: reset the timer at most twice a second.
  if (!idle && now - lastWake < 500) return
  lastWake = now
  document.documentElement.classList.remove('neuron-idle')
  clearTimeout(timer)
  timer = window.setTimeout(() => document.documentElement.classList.add('neuron-idle'), IDLE_MS)
}

for (const name of INPUT) addEventListener(name, wake, { passive: true })
wake()

export {}
