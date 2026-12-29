import sharp from 'sharp'
import { assertVisibleLabelImage } from './imageQuality'

/** Preserve usable JPEG pixels; recompressing every phone frame blurs small type. */
export async function normalizeLabelImage(input:Buffer,maxPixels=20000000):Promise<string>{
  const options={limitInputPixels:maxPixels,failOn:'warning' as const}
  const metadata=await sharp(input,options).metadata()
  if(!['jpeg','png'].includes(metadata.format??''))throw Error('Chọn ảnh JPEG hoặc PNG')
  await assertVisibleLabelImage(input,maxPixels)
  if(metadata.format==='jpeg'&&(!metadata.orientation||metadata.orientation===1)&&
      metadata.width!<=2000&&metadata.height!<=2000&&input.length<=480*1024)return input.toString('base64')
  for(const [side,quality] of [[2000,94],[2000,85],[1600,85],[1280,80]] as const){
    const image=await sharp(input,options).rotate().resize({width:side,height:side,fit:'inside',withoutEnlargement:true}).jpeg({quality}).toBuffer()
    if(image.length<=480*1024)return image.toString('base64')
  }
  throw Error('Ảnh quá nhiều chi tiết. Cắt sát một tem rồi chọn lại')
}
