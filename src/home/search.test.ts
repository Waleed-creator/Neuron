import {describe,expect,it} from 'vitest'
import type {Module} from './modules'
import {search} from './search'

const m=(id:string,label:string,keywords:string):Module=>({id,label,icon:'gear',keywords})
const MODULES=[
  m('settings','Settings','account name username'),
  m('security','Security','recovery key password sessions sign out'),
  m('system','System','core version backups'),
  m('signout','Sign out','log out leave'),
]
const ids=(q:string)=>search(MODULES,q).map(x=>x.id)

describe('command palette search', () => {
  it('lists everything when nothing is typed', () => {
    expect(ids('  ')).toEqual(['settings','security','system','signout'])
  })

  it('matches names and keywords, whatever the case', () => {
    expect(ids('BACK')).toEqual(['system'])
    expect(ids('password')).toEqual(['security'])
  })

  it('needs every word typed', () => {
    expect(ids('recovery key')).toEqual(['security'])
    expect(ids('recovery backups')).toEqual([])
  })

  it('puts names that start with the words first', () => {
    expect(ids('sign out')).toEqual(['signout','security'])
  })
})
