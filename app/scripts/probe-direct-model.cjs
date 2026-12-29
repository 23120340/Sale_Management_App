const fs=require('fs'),path=require('path'),Module=require('module'),ts=require('typescript'),sharp=require('sharp')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const f=path.resolve('src/main/scan/engine.ts'),m=new Module(f,module);m.filename=f;m.paths=Module._nodeModulePaths(path.dirname(f));m._compile(ts.transpileModule(fs.readFileSync(f,'utf8')+'\nexport {readText,ocr};',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
;(async()=>{try{
 const folder=path.resolve('../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/precision-ocr-2.4.1/lossless'),profile=JSON.parse(fs.readFileSync(path.join(folder,'profile.json'),'utf8')),rows=[]
 await m.exports.recognizeLabel(fs.readFileSync('../docs/ocr/samples/two-sided/pair-00/side-2.jpg'),'front');await m.exports.ocr.setParameters({user_defined_dpi:'300'})
 for(const id of ['00','04']){
  const crop=fs.readFileSync(path.join(folder,`pair-${id}-crop.png`)),parts=profile.find(p=>p.id===id).trace[0].words.filter(w=>id==='00'?w.text.startsWith('M8'):['S101','BLK'].includes(w.text)),pad=15,left=Math.min(...parts.map(w=>w.bbox.x0))-pad,top=Math.min(...parts.map(w=>w.bbox.y0))-pad,width=Math.max(...parts.map(w=>w.bbox.x1))+pad-left,height=Math.max(...parts.map(w=>w.bbox.y1))+pad-top
  for(const target of [450,550,600,650,750])for(const treatment of ['original','bright']){
   let p=sharp(crop).extract({left,top,width,height}).resize({width:target});if(treatment==='bright')p=p.linear(1.25,20)
   const image=await p.extend({left:24,right:24,top:24,bottom:24,background:'#fff'}).png().toBuffer(),r=await m.exports.readText(image,'7');rows.push({id,target,treatment,text:r.text,confidence:r.confidence});console.log(JSON.stringify(rows.at(-1)))
  }
 }
 fs.writeFileSync(path.join(folder,'direct-model.json'),JSON.stringify(rows,null,2))
}finally{await m.exports.closeOcr()}})().catch(e=>{console.error(e);process.exitCode=1})
