import {describe,expect,it} from 'vitest'
import phoneShader from '../../neuron/shaders/orb.frag?raw'
import {toWebGL} from './Orb'

describe('the desktop orb',()=>{
  it('is the phone shader turned into WebGL 1',()=>{
    const gl=toWebGL(phoneShader)
    expect(gl.startsWith('precision highp float;\n')).toBe(true)
    expect(gl).not.toMatch(/#version|#include|Flutter|out vec4|\bfragColor/)
    expect(gl).toContain('vec2 fc = gl_FragCoord.xy;\n')
    expect(gl).toContain('gl_FragColor = ')
    for(const c of ['Deep','Mid','Light','White','Rim','Shine','Smoke','Wisp'])expect(gl).toContain(`uniform vec3 u${c};`)
  })

  it('reads the shader with Windows line endings too',()=>{
    expect(toWebGL(phoneShader.replace(/\r?\n/g,'\r\n'))).not.toMatch(/#version|Flutter|out vec4|\bfragColor/)
  })
})
