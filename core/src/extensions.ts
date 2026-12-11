import {readdir,readFile} from 'node:fs/promises'
import path from 'node:path'
import {dataDir} from './config'
import {mergeCatalog} from '../../shared/extensions'

export async function extensionCatalog(dir=path.join(dataDir(),'extensions')) {
  const entries = await readdir(dir,{withFileTypes:true}).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==='ENOENT')return []
    throw error
  })
  const tools:unknown[]=[]
  for(const entry of entries){
    if(!entry.isFile() || !entry.name.endsWith('.json'))continue
    try {
      const descriptor=JSON.parse(await readFile(path.join(dir,entry.name),'utf8'))
      if(entry.name===descriptor?.id+'.json')tools.push(descriptor)
    } catch(error) {
      if(!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code!=='ENOENT')throw error
    }
  }
  return {extensions:mergeCatalog(tools)}
}
