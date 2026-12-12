import {readdir,readFile} from 'node:fs/promises'
import path from 'node:path'
import type {FastifyBaseLogger} from 'fastify'
import {dataDir} from './config'
import {mergeCatalog} from '../../shared/extensions'

export async function extensionCatalog(dir=path.join(dataDir(),'extensions'), log?:FastifyBaseLogger) {
  const entries = await readdir(dir,{withFileTypes:true}).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==='ENOENT')return []
    throw error
  })
  const tools:unknown[]=[]
  for(const entry of entries){
    if(!entry.isFile() || !entry.name.endsWith('.json'))continue
    // An individual file can be replaced or become unreadable mid-refresh.
    // Keep the bundled version and still load updates for the other tools.
    const contents=await readFile(path.join(dir,entry.name),'utf8').catch((error:NodeJS.ErrnoException)=>{
      if(error.code!=='ENOENT')log?.warn({file:entry.name,code:error.code},'skipping unreadable extension')
      return null
    })
    if(contents===null)continue
    try {
      const descriptor=JSON.parse(contents)
      if(entry.name===descriptor?.id+'.json')tools.push(descriptor)
    } catch(error) {
      if(!(error instanceof SyntaxError))throw error
    }
  }
  return {extensions:mergeCatalog(tools)}
}
