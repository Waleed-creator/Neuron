import {chmod,mkdtemp,rm,writeFile} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {expect,it} from 'vitest'
import {extensionCatalog} from '../src/extensions'
import {starterCatalog} from '../../shared/extensions'

it.skipIf(process.platform==='win32'||process.getuid?.()===0)('isolates one unreadable extension and recovers on the next refresh',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'neuron-catalog-'))
  try{
    const [tool,other]=starterCatalog
    const file=path.join(dir,tool.id+'.json')
    await writeFile(file,JSON.stringify({...tool,version:2}))
    await writeFile(path.join(dir,other.id+'.json'),JSON.stringify({...other,version:3}))
    await chmod(file,0)
    expect((await extensionCatalog(dir)).extensions).toEqual([tool,{...other,version:3}])
    await chmod(file,0o600)
    expect((await extensionCatalog(dir)).extensions).toEqual([{...tool,version:2},{...other,version:3}])
  } finally { await rm(dir,{recursive:true,force:true}) }
})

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
