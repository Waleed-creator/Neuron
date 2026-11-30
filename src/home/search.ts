import type {Module} from './modules'

// The command palette's search. Every word typed must appear in the module's name or
// keywords; names that start with what was typed come first. Nothing typed: everything.
export function search(modules:Module[],query:string):Module[]{
  const q=query.trim().toLowerCase()
  if(!q)return modules
  const words=q.split(/\s+/)
  const hits=modules.filter(m=>{const text=`${m.label} ${m.keywords}`.toLowerCase();return words.every(w=>text.includes(w))})
  const starts=(m:Module)=>Number(m.label.toLowerCase().startsWith(q))
  return hits.sort((a,b)=>starts(b)-starts(a))
}
