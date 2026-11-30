import {useMemo} from 'react'
import {encode} from 'uqr'

// A QR code as SVG: dark squares on white, with four squares of white around them. Phone
// cameras read that the most reliably (light-on-dark codes are not read by every scanner).
export default function QrCode({text,label,size=260}:{text:string;label:string;size?:number}){
  const {n,d}=useMemo(()=>{
    const {data}=encode(text,{ecc:'M',border:4})
    let d=''
    data.forEach((row,y)=>row.forEach((dark,x)=>{if(dark)d+=`M${x} ${y}h1v1h-1z`}))
    return {n:data.length,d}
  },[text])
  return(<svg className="qr" role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges">
    <rect width={n} height={n} fill="#fff"/><path d={d} fill="#070B12"/>
  </svg>)}
