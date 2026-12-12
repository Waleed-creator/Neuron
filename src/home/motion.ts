// The lip seam on the V3 poster and the front-facing 3D camera share this framing.
export function avatarMouth(stage: HTMLElement) {
  const face = stage.querySelector('.desktop-avatar')!.getBoundingClientRect()
  return {x: (face.left + face.width * .5) / innerWidth,
    y: (face.top + face.height * .635) / innerHeight,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches}
}

export interface Mouth {x:number; y:number; reduced:boolean}
export interface MasterStart {user:import('../lib/core').User; initial:string; mouth:Mouth; shell:boolean}
export interface ReturnPicture {src:string; x:number; y:number; width:number; height:number}

export function reveal(element: HTMLElement, mouth:Mouth) {
  const r = element.getBoundingClientRect()
  const x = Math.max(0,Math.min(r.width,mouth.x * innerWidth-r.left))
  const y = Math.max(0,Math.min(r.height,mouth.y * innerHeight-r.top))
  return element.animate([
    {clipPath:`inset(${y}px ${r.width-x}px ${r.height-y}px ${x}px)`},
    {clipPath:'inset(0px 0px 0px 0px)'},
  ],{duration:mouth.reduced?0:380,easing:'cubic-bezier(.32,0,.2,1)',fill:'backwards'})
}

export function retract(element:HTMLElement, mouth:Mouth) {
  const r=element.getBoundingClientRect()
  const x=mouth.x*innerWidth-r.left, y=mouth.y*innerHeight-r.top
  return element.animate([{transform:'none'},{transform:`translate(${x}px,${y}px) scale(0.001)`}],
    {duration:mouth.reduced?0:360,easing:'cubic-bezier(.42,0,.2,1)',fill:'forwards'})
}
