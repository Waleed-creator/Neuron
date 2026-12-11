import {afterEach,describe,expect,it,vi} from 'vitest'
import {isSoftwareRenderer} from './webgl'

describe('isSoftwareRenderer',()=>{
  it('knows the processor renderers',()=>{
    for(const name of [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'ANGLE (Mesa, llvmpipe (LLVM 17.0.6, 256 bits), OpenGL 4.5)',
      'softpipe',
    ])expect(isSoftwareRenderer(name)).toBe(true)
  })
  it('lets graphics cards through',()=>{
    for(const name of [
      'ANGLE (AMD, AMD Radeon R7 200 Series (radeonsi, oland, ACO), OpenGL 4.6)',
      'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
      'ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1060/PCIe/SSE2, OpenGL 4.5.0)',
    ])expect(isSoftwareRenderer(name)).toBe(false)
  })
})

// A page whose WebGL reports this renderer, or has no WebGL (null). hardwareWebGL keeps its
// answer, so each case loads the module afresh.
async function pageWith(renderer:string|null){
  vi.resetModules()
  const lost=vi.fn()
  const gl=renderer===null?null:{
    RENDERER:1,
    getExtension:(name:string)=>name==='WEBGL_debug_renderer_info'?{UNMASKED_RENDERER_WEBGL:2}:{loseContext:lost},
    getParameter:(p:number)=>p===2?renderer:'WebKit WebGL',
  }
  vi.stubGlobal('document',{createElement:()=>({getContext:()=>gl})})
  const {hardwareWebGL}=await import('./webgl')
  return{hardware:hardwareWebGL(),lost}
}

describe('hardwareWebGL',()=>{
  afterEach(()=>vi.unstubAllGlobals())
  it('is false without WebGL',async()=>{
    expect((await pageWith(null)).hardware).toBe(false)
  })
  it('reads the real renderer and lets its context go',async()=>{
    const card=await pageWith('ANGLE (AMD, AMD Radeon R7 200 Series (radeonsi, oland, ACO), OpenGL 4.6)')
    expect(card.hardware).toBe(true)
    expect(card.lost).toHaveBeenCalledOnce()
    expect((await pageWith('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')).hardware).toBe(false)
  })
})
