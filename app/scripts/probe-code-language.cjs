const fs=require('fs'),path=require('path'),Module=require('module'),ts=require('typescript'),sharp=require('sharp')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const file=path.resolve('src/main/scan/engine.ts'),m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file))
m._compile(ts.transpileModule(fs.readFileSync(file,'utf8')+'\nexport {readText,ocr};',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file)
;(async()=>{try{
 const folder=path.resolve('../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/precision-ocr-2.4.1/lossless'),rows=[]
 await m.exports.recognizeLabel(fs.readFileSync('../docs/ocr/samples/two-sided/pair-00/side-2.jpg'),'front')
 for(const lang of ['eng','eng+vie']){
  const t=performance.now();await m.exports.ocr.reinitialize(lang,1,{load_system_dawg:'0',load_freq_dawg:'0'});console.log('initialize',lang,performance.now()-t)
  await m.exports.ocr.setParameters({user_defined_dpi:'300'})
  for(const width of [350,600,900])for(const treatment of ['original','threshold','sharpen']){
   let p=sharp(fs.readFileSync(path.join(folder,'model-00.png'))).resize({width});if(treatment==='threshold')p=p.normalize().threshold(145);if(treatment==='sharpen')p=p.sharpen({sigma:1})
   const r=await m.exports.readText(await p.png().toBuffer(),'7');rows.push({lang,width,treatment,text:r.text,confidence:r.confidence});console.log(JSON.stringify(rows.at(-1)))
  }
 }
 fs.writeFileSync(path.join(folder,'language-probe.json'),JSON.stringify(rows,null,2))
}finally{await m.exports.closeOcr()}})().catch(e=>{console.error(e);process.exitCode=1})
