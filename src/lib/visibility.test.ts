import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'

// visibility.ts wraps the page's frame clock as soon as it loads, so every test hands it a
// fake browser first: a clock moved by hand, a frame queue and the preload's bridge.
function fakeBrowser(){
  let now=1000
  const frames:FrameRequestCallback[]=[]
  let report=(_state:'visible'|'hidden')=>{}
  vi.stubGlobal('performance',{now:()=>now})
  vi.stubGlobal('window',{
    requestAnimationFrame:(cb:FrameRequestCallback)=>frames.push(cb),
    cancelAnimationFrame:()=>{},
    neuron:{onVisibility:(cb:typeof report)=>{report=cb;return()=>{}},sceneChanged(){}},
  })
  vi.stubGlobal('document',{documentElement:{classList:{toggle(){}}},getAnimations:()=>[]})
  return{
    // Moves the clock and lets the browser draw one frame.
    frame(ms:number){now+=ms;frames.splice(0).forEach(cb=>cb(now))},
    setVisibility:(state:'visible'|'hidden')=>report(state),
  }
}

describe('visibility',()=>{
  let browser:ReturnType<typeof fakeBrowser>
  beforeEach(async()=>{
    vi.resetModules()
    browser=fakeBrowser()
    await import('./visibility')
  })
  afterEach(()=>vi.unstubAllGlobals())

  it('runs no frame while NEURON is hidden, then resumes on the browser\'s own clock',()=>{
    const callback=vi.fn()
    window.requestAnimationFrame(callback)
    browser.setVisibility('hidden')
    browser.frame(5000)
    expect(callback).not.toHaveBeenCalled()

    // performance.now() stays the browser's: Web Animations share that clock, and a page
    // clock that stopped while hidden made them skip straight to their end.
    const shownAt=performance.now()
    browser.setVisibility('visible')
    browser.frame(40)
    expect(callback).toHaveBeenCalledTimes(1)
    expect(callback.mock.calls[0][0]).toBe(shownAt+40)
  })

  it('runs script animation at most about 30 frames a second',()=>{
    const callback=vi.fn()
    window.requestAnimationFrame(callback)
    browser.frame(40)
    expect(callback).toHaveBeenCalledTimes(1)

    window.requestAnimationFrame(callback)
    browser.frame(16) // a 60 Hz display frame: too soon
    expect(callback).toHaveBeenCalledTimes(1)
    browser.frame(17) // 33 ms since the last one: due
    expect(callback).toHaveBeenCalledTimes(2)
  })
})
