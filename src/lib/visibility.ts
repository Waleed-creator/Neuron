// Pauses every animation on the page while NEURON is completely covered by other
// windows (or the screen is locked), and resumes them the moment it is visible again.
//
// This file must be imported before anything else (see main.tsx): animation libraries
// such as framer-motion keep a reference to requestAnimationFrame when they load, so
// the wrapped version has to be in place first.

type Visibility = 'visible' | 'hidden'

declare global {
  interface Window {
    neuron?: {
      onVisibility(callback: (state: Visibility) => void): () => void
      sceneChanged(scene: string): void
      ready(): void
      onShown(callback: () => void): void
      surface:'home'|'master'|'inline'
      onMasterStart(callback:(data:import('../home/motion').MasterStart|null)=>void):()=>void
      onMasterShown(callback:()=>void):()=>void
      onMasterAction(callback:(action:'return'|'signOut'|'signedOut'|'newRecoveryKey')=>void):()=>void
      onMasterPicture(callback:(picture:import('../home/motion').ReturnPicture)=>void):()=>void
      master(command: 'open'|'close'|'minimize'|'maximize'|'prepare'|'listening'|'painted'|'mouth'|'snapshot'|'reversed'|'picture-ready'|'picture-done'|'signOut'|'signedOut'|'newRecoveryKey', value?:unknown): void
      onMasterClosed(callback: () => void): () => void
      lockScreen(): void
      homeClear(clear: boolean): void
      themeChanged(theme: string, choice: string): void
      core: import('./core').CoreBridge
    }
  }
}

const realRequest = window.requestAnimationFrame.bind(window)

// The page's clock stays the browser's. framer-motion runs opacity and transforms as Web
// Animations on the document's timeline and times them with performance.now(); a clock
// that stopped while NEURON was hidden made them start in the past and skip to their end
// (the command ring's nodes popped in at once instead of coming out of the core). While
// NEURON is hidden nothing runs: frame callbacks wait and CSS and Web Animations are paused,
// so they go on where they stopped.
let paused = false
let nextId = 1
const pending = new Map<number, FrameRequestCallback>()
let tickScheduled = false
let pausedAnimations: Animation[] = []

function scheduleTick() {
  if (tickScheduled || paused || pending.size === 0) return
  tickScheduled = true
  realRequest(tick)
}

function tick(time: number) {
  tickScheduled = false
  if (paused) return
  const callbacks = [...pending.values()]
  pending.clear()
  for (const callback of callbacks) {
    try { callback(time) } catch (error) { console.error(error) }
  }
  scheduleTick()
}

window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
  const id = nextId++
  pending.set(id, callback)
  scheduleTick()
  return id
}

window.cancelAnimationFrame = (id: number): void => {
  pending.delete(id)
}

function setPaused(next: boolean) {
  if (next === paused) return
  paused = next
  document.documentElement.classList.toggle('neuron-paused', next)

  if (next) {
    // CSS animations and Web Animations (framer-motion uses both).
    pausedAnimations = document.getAnimations().filter(a => a.playState === 'running')
    for (const animation of pausedAnimations) animation.pause()
    return
  }

  for (const animation of pausedAnimations) {
    try { animation.play() } catch { /* animation was removed meanwhile */ }
  }
  pausedAnimations = []
  scheduleTick() // frames requested while paused run now
}

window.neuron?.onVisibility(state => setPaused(state === 'hidden'))

export {}
