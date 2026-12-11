// A declarative extension can display only these values from the signed-in Hub.
// New versions may change the layout and fields without shipping executable code.
import bundled from '../neuron/assets/tools/catalog.json'

export const fieldLabels = {lastBackup:'Last backup',backupsKept:'Backups kept',version:'Hub version',schema:'Database schema',uptime:'Running for'}
export type FieldId = keyof typeof fieldLabels
export interface Extension {
  format:1; id:string; name:string; description:string; category:string; featured?:boolean; version:number; fields:FieldId[]
}
export function validExtension(value:unknown):value is Extension {
  if(!value || typeof value!=='object')return false
  const e=value as Extension
  return e.format===1 && typeof e.id==='string' && /^[a-z][a-z0-9-]{0,63}$/.test(e.id) &&
    [e.name,e.category,e.description].every(s=>typeof s==='string' && s.trim().length>0 && s.length<=250) &&
    (e.featured===undefined || typeof e.featured==='boolean') &&
    Number.isSafeInteger(e.version) && e.version>0 && Array.isArray(e.fields) && e.fields.length>0 &&
    e.fields.length<=5 && new Set(e.fields).size===e.fields.length && e.fields.every(f=>Object.prototype.hasOwnProperty.call(fieldLabels,f))
}
export const starterCatalog=bundled.filter(validExtension) as Extension[]
export function mergeCatalog(entries:unknown[]):Extension[] {
  const tools=new Map(starterCatalog.map(e=>[e.id,e]))
  for(const e of entries)if(validExtension(e) && e.version>(tools.get(e.id)?.version??0))tools.set(e.id,e)
  return [...tools.values()]
}
