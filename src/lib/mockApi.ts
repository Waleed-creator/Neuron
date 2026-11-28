// ─────────────────────────────────────────────────────────────────────────────
// MOCK API — every function below is an integration seam.
// Replace each body with a real call to ASP.NET Core (Firebase ID token in the
// Authorization header). UI code never changes; only this file does.
// ─────────────────────────────────────────────────────────────────────────────
export type PairState='waiting'|'scanned'|'identified'|'pending'|'biometric'|'securing'|'connected'|'expired'
export const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))
let checks=0
let ch={id:'',state:'waiting' as PairState,exp:0,t:0}
const A='abcdefghjkmnpqrstuvwxyz23456789'
const isExpired=()=>{
  if(ch.state==='connected'||ch.state==='expired')return ch.state==='expired'
  if(Date.now()>=ch.exp)ch.state='expired'
  return ch.state==='expired'
}
export const api={
  async register(_n:string,_e:string,_p:string){await sleep(1100)},                       // POST /auth/register → Firebase createUser + sendEmailVerification
  async signIn(_e:string,p:string){await sleep(1000);if(p.toLowerCase()==='wrong')throw new Error('Incorrect email or password. 4 attempts remaining.')}, // Firebase signIn → POST /auth/session
  async checkEmailVerified(){await sleep(900);return ++checks>=2},                         // GET /auth/me (backend reads email_verified claim)
  async resendVerification(){await sleep(500)},                                            // POST /auth/verification/resend
  async createChallenge(){await sleep(300);ch={id:Array.from({length:16},()=>A[Math.floor(Math.random()*A.length)]).join(''),state:'waiting',exp:Date.now()+120000,t:0};return{id:ch.id,expiresAt:ch.exp}}, // POST /pairing/challenges (one-time, 120s, nonce)
  pairStatus():PairState{if(isExpired())return ch.state;if(ch.state==='securing'&&Date.now()-ch.t>1200)ch.state='connected';return ch.state}, // GET /pairing/challenges/{id} (or SignalR push)
  mobile:{ // these run inside the Flutter app in production
    scan(){if(isExpired()||ch.state!=='waiting')return false;ch.state='scanned';return true}, // POST /pairing/scan
    identify(){if(!isExpired()&&ch.state==='scanned')ch.state='identified'},                    // device identity registered
    review(){if(!isExpired()&&ch.state==='identified')ch.state='pending'},
    startBiometric(){if(!isExpired()&&ch.state==='pending')ch.state='biometric'},
    approve(){if(!isExpired()&&ch.state==='biometric'){ch.state='securing';ch.t=Date.now()}},   // POST /pairing/approve {signature over nonce, device key}
    reject(){if(!isExpired()&&['pending','identified','scanned','biometric'].includes(ch.state))ch.state='waiting'},
  },
}
