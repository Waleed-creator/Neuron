import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {expect,it} from 'vitest'
import {extensionCatalog} from '../src/extensions'
import {starterCatalog} from '../../shared/extensions'

it('accepts a compatible tool update without replacing its neighbours or loading arbitrary code',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'neuron-catalog-'))
  try{
    const [tool,other]=starterCatalog
    const publish=(data:unknown)=>writeFile(path.join(dir,tool.id+'.json'),JSON.stringify(data))
    await publish({...tool,version:2,fields:['lastBackup']})
    expect((await extensionCatalog(dir)).extensions).toEqual([{...tool,version:2,fields:['lastBackup']},other])
    for(const invalid of [{fields:['password']},{format:2},{version:-1}]){
      await publish({...tool,version:3,...invalid})
      expect((await extensionCatalog(dir)).extensions).toEqual(starterCatalog)
    }
    await writeFile(path.join(dir,tool.id+'.json'),'{')
    expect((await extensionCatalog(dir)).extensions).toEqual(starterCatalog)
  } finally { await rm(dir,{recursive:true,force:true}) }
})
