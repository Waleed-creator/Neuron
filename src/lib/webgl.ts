// The home's avatar is drawn with WebGL. On a computer without a graphics card Chromium can use
// (a virtual machine, or a driver it does not trust), WebGL runs on the processor instead, and
// the 3D avatar then takes so much of it that the whole page stutters. There Home keeps the
// avatar's still picture.

// The names Chromium's and Mesa's processor renderers give themselves.
export const isSoftwareRenderer=(name:string)=>/swiftshader|llvmpipe|softpipe|software/i.test(name)

let answer:boolean|undefined
// Whether a graphics card draws WebGL. Asked once: each question makes a WebGL context. Chromium
// refuses a context that would be slow (failIfMajorPerformanceCaveat); the renderer's name
// catches the rest.
export function hardwareWebGL(){
  if(answer===undefined){
    const gl=document.createElement('canvas').getContext('webgl',{failIfMajorPerformanceCaveat:true})
    const info=gl?.getExtension('WEBGL_debug_renderer_info')
    const name=gl?String(gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER)):''
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    answer=!!gl&&!isSoftwareRenderer(name)
  }
  return answer
}
