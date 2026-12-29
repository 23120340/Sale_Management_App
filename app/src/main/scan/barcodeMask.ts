type Point={x:number;y:number}
interface LocatedBarcode {isValid:boolean;format:string;position:{topLeft:Point;topRight:Point;bottomRight:Point;bottomLeft:Point}}
/** Erase only the decoded QR interior, retaining all surrounding printed text. */
export function barcodeMask(width:number,height:number,barcodes:LocatedBarcode[]):Buffer|null{
  const polygons:string[]=[]
  for(const b of barcodes.slice(0,4)){
    if(!b.isValid||b.format!=='QRCode')continue
    const points=[b.position.topLeft,b.position.topRight,b.position.bottomRight,b.position.bottomLeft]
    if(points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.y<0||p.x>width||p.y>height))continue
    const cx=points.reduce((n,p)=>n+p.x,0)/4,cy=points.reduce((n,p)=>n+p.y,0)/4
    const area=Math.abs(points.reduce((n,p,i)=>{const next=points[(i+1)%4];return n+p.x*next.y-next.x*p.y},0))/2
    if(area<100)continue
    const inset=points.map(p=>{const length=Math.hypot(p.x-cx,p.y-cy),factor=Math.max(0,1-3/length);return `${(cx+(p.x-cx)*factor).toFixed(2)},${(cy+(p.y-cy)*factor).toFixed(2)}`})
    polygons.push(`<polygon points="${inset.join(' ')}" fill="white"/>`)
  }
  return polygons.length?Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${polygons.join('')}</svg>`):null
}
