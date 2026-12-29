const fs=require('fs'),path=require('path'),Module=require('module'),ts=require('typescript'),sharp=require('sharp')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const file=path.resolve('src/main/scan/engine.ts'),m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file))
let source=fs.readFileSync(file,'utf8').replace("numeric ? '0123456789.,' : ''", "numeric==='model' ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_. ' : numeric ? '0123456789.,' : ''")+'\nexport {readText,labelCrop};'
m._compile(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file)
;(async()=>{try{
 const folder=path.resolve(process.env.OCR_PROFILE_OUTPUT||'../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/precision-ocr-2.4.1'),profile=JSON.parse(fs.readFileSync(path.join(folder,'profile.json'),'utf8')),rows=[]
 await m.exports.recognizeLabel(fs.readFileSync('../docs/ocr/samples/two-sided/pair-00/side-2.jpg'),'front')
 for(const id of ['00','04']){
  const crop=fs.readFileSync(path.join(folder,`pair-${id}-crop.png`)),meta=await sharp(crop).metadata(),p=profile.find(r=>r.id===id),parts=p.trace[0].words.filter(w=>id==='00'?w.text.startsWith('M8'):w.text==='S101'||w.text==='BLK')
  const pad=15,left=Math.max(0,Math.min(...parts.map(w=>w.bbox.x0))-pad),top=Math.max(0,Math.min(...parts.map(w=>w.bbox.y0))-pad),width=Math.min(meta.width-left,Math.max(...parts.map(w=>w.bbox.x1))+pad-left),height=Math.min(meta.height-top,Math.max(...parts.map(w=>w.bbox.y1))+pad-top)
  const region=await sharp(crop).extract({left,top,width,height}).resize({width:900}).extend({left:24,right:24,top:24,bottom:24,background:'#fff'}).png().toBuffer();fs.writeFileSync(path.join(folder,`model-${id}.png`),region)
  for(const treatment of ['original','normalize','threshold'])for(const mode of ['7','13'])for(const alphabet of [false,'model']){
   let s=sharp(region);if(treatment==='normalize')s=s.normalize();if(treatment==='threshold')s=s.normalize().threshold(145)
   const t=performance.now(),read=await m.exports.readText(await s.png().toBuffer(),mode,alphabet);rows.push({id,treatment,mode,alphabet,text:read.text,confidence:read.confidence,ms:Math.round(performance.now()-t)});console.log(JSON.stringify(rows.at(-1)))
  }
 }
 fs.writeFileSync(path.join(folder,'model-probe.json'),JSON.stringify(rows,null,2))
}finally{await m.exports.closeOcr()}})().catch(e=>{console.error(e);process.exitCode=1})
