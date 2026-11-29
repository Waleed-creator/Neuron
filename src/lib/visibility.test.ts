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

describe('visibility clock',()=>{
  let browser:ReturnType<typeof fakeBrowser>
  beforeEach(async()=>{
    vi.resetModules()
    browser=fakeBrowser()
    await import('./visibility')
  })
  afterEach(()=>vi.unstubAllGlobals())

  it('stops time while NEURON is hidden, so animations resume where they stopped',()=>{
    const times:number[]=[]
    const loop=(t:number)=>{times.push(t);window.requestAnimationFrame(loop)}
    window.requestAnimationFrame(loop)
    browser.frame(40);browser.frame(40)
    const beforeHide=performance.now()

    browser.setVisibility('hidden')
    browser.frame(5000)
    expect(performance.now()).toBe(beforeHide)

    browser.setVisibility('visible')
    browser.frame(40)
    const gaps=times.slice(1).map((t,i)=>t-times[i])
    expect(Math.max(...gaps)).toBeLessThanOrEqual(40)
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
