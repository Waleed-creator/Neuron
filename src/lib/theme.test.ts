import {describe,expect,it} from 'vitest'
import {lookFor,parseChoice} from './theme'

describe('the theme choice',()=>{
  it('is System unless Light or Dark was chosen, also after NEURON 1.7 (Cyan, Laal)',()=>{
    expect(parseChoice(null)).toBe('system')
    expect(parseChoice('light')).toBe('light')
    expect(parseChoice('dark')).toBe('dark')
    for(const old of ['cyan','laal','','LIGHT'])expect(parseChoice(old)).toBe('system')
  })

  it('System shows what the computer asks for; Light and Dark stay as chosen',()=>{
    expect(lookFor('system',true)).toBe('dark')
    expect(lookFor('system',false)).toBe('light')
    for(const dark of [true,false]){
      expect(lookFor('light',dark)).toBe('light')
      expect(lookFor('dark',dark)).toBe('dark')
    }
  })
})
