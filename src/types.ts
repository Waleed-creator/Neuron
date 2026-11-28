export type S='welcome'|'register'|'signin'|'verify'|'pair'|'success'|'dash'
export type Go=(s:S)=>void
export type User={name:string;email:string}
