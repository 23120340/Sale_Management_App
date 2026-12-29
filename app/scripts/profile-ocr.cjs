const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),sharp=require('sharp')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const root=path.resolve(__dirname,'..'),out=path.resolve(process.env.OCR_PROFILE_OUTPUT||'../../Outputs/ocr-profile'),file=path.join(root,'src/main/scan/engine.ts')
fs.mkdirSync(out,{recursive:true})
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file))
let source=fs.readFileSync(file,'utf8').replace("try { return (await ocr!.recognize(image, {}, { text: true, blocks: true })).data }","try { const start=performance.now();const page=(await ocr!.recognize(image, {}, { text: true, blocks: true })).data;diagnosticTrace.push({psm:mode,numeric,ms:performance.now()-start,text:page.text,confidence:page.confidence,words:words(page)});return page }")
if(process.env.OCR_PROFILE_MODEL==='fast')source=source.replace('4.0.0_best_int','4.0.0')
if(process.env.OCR_PROFILE_DESKEW==='off')source=source.replace('rotate(-angle,','rotate(0,')
source=source.replace('let primary = await readText(textCrop)','diagnosticImage=textCrop;let primary = await readText(textCrop)')
source='let diagnosticTrace:any[]=[];let diagnosticImage:Buffer;\n'+source+'\nexport {readText,words,labelCrop,diagnosticTrace,diagnosticImage};'
m._compile(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file)
async function main(){const rows=[];try{
 for(const id of (process.env.OCR_PROFILE_IDS||'00,04').split(',')){
  m.exports.diagnosticTrace.length=0
  const input=fs.readFileSync(path.resolve(root,`../docs/ocr/samples/two-sided/pair-${id}/side-2.jpg`)),start=performance.now()
  const result=await m.exports.recognizeLabel(input,'front'),trace=structuredClone(m.exports.diagnosticTrace)
  const crop=await m.exports.labelCrop(input);fs.writeFileSync(path.join(out,`pair-${id}-crop.png`),crop)
  if(m.exports.diagnosticImage)fs.writeFileSync(path.join(out,`pair-${id}-text.png`),m.exports.diagnosticImage)
  rows.push({id,ms:performance.now()-start,fields:result.fields,trace})
  console.log(id,Math.round(rows.at(-1).ms),trace.length,Math.round(trace.reduce((n,r)=>n+r.ms,0)),JSON.stringify(result.fields.modelCodes))
  const primary=trace[0]
  console.log(JSON.stringify(primary.words.filter(w=>/[0-9_-]/.test(w.text)).map(w=>({text:w.text,confidence:w.confidence,bbox:w.bbox}))))
 }
}finally{await m.exports.closeOcr()}
fs.writeFileSync(path.join(out,'profile.json'),JSON.stringify(rows,null,2)+'\n')}
main().catch(e=>{console.error(e);process.exitCode=1})
