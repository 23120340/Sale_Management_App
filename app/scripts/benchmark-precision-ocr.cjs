// Controlled pipeline comparison: identical normalized pixels for old/new OCR.
// Derived stress photos are development evidence, never independent shop samples.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),sharp=require('sharp'),crypto=require('node:crypto')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const root=path.resolve(__dirname,'..'),samples=path.resolve(root,'../docs/ocr/samples'),out=path.resolve(process.env.OCR_PRECISION_OUTPUT||path.join(root,'../../Outputs/ocr-precision-benchmark'))
fs.mkdirSync(out,{recursive:true})
const expected=JSON.parse(fs.readFileSync(path.join(samples,'expected-labels.json'),'utf8')).labels,pairs=JSON.parse(fs.readFileSync(path.join(samples,'two-sided-manifest.json'),'utf8')).pairs
const {normalizeLabelImage}=require('../src/main/scan/normalizeImage.ts'),{mergeLabelSides,labelCompanyKey,labelBrandKey,productBarcode,scanText}=require('../src/shared/scan.ts')
const key=s=>scanText(s).replace(/ /g,''),hash=b=>crypto.createHash('sha256').update(b).digest('hex')
function engine(file){
 const filename=path.join(root,'src/main/scan/engine.ts'),m=new Module(filename,module);m.filename=filename;m.paths=Module._nodeModulePaths(path.dirname(filename))
 let src=fs.readFileSync(file,'utf8').replace('async function readText(', 'let diagnosticPasses=0;\nasync function readText(').replace('  await ocr!.setParameters({ tessedit_pageseg_mode: mode,','  diagnosticPasses++;\n  await ocr!.setParameters({ tessedit_pageseg_mode: mode,')+'\nexport function passes():number{return diagnosticPasses}\n'
 m._compile(ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return m.exports
}
function evaluation(rows){return expected.map(e=>{
 const sides=rows.filter(r=>r.id===e.id),f=mergeLabelSides(sides.map(r=>r.fields)),barcode=f.barcodes.filter(productBarcode).map(b=>b.text),codes=[...barcode,...f.modelCodes]
 const matches=code=>key(code)===key(e.model)||e.brand&&key(code)===labelBrandKey(e.brand)+key(e.model)
 return {id:e.id,price:f.labelPrice,priceCorrect:f.labelPrice===e.price,priceIncorrect:f.labelPrice!==null&&f.labelPrice!==e.price,companyCorrect:f.companies.some(v=>labelCompanyKey(v)===labelCompanyKey(e.company)),brandCorrect:e.brand===null?null:f.brands.some(v=>labelBrandKey(v)===labelBrandKey(e.brand)),modelDetected:e.model===null?null:codes.some(matches),preferredModelCorrect:e.model===null?null:codes.length?!!matches(codes[0]):false,outputCodes:codes,incorrectModelCandidates:e.model===null?[]:f.modelCodes.filter(v=>!matches(v)),elapsedMs:sides.reduce((n,r)=>n+r.ms,0),passes:sides.reduce((n,r)=>n+r.passes,0)}
})}
async function main(){
 const inputs=[]
 for(const pair of pairs)for(const [index,p] of pair.photos.entries()){
  const original=fs.readFileSync(path.join(samples,p.path))
  for(const variation of process.env.OCR_PRECISION_STRESS==='1'?['original','dim-tilt','jpeg-small']:['original']){
   let image=original
   if(variation==='dim-tilt')image=await sharp(original).rotate(3.5,{background:'#292929'}).modulate({brightness:.72}).jpeg({quality:82}).toBuffer()
   if(variation==='jpeg-small')image=await sharp(original).resize({width:960,height:960,fit:'inside',withoutEnlargement:true}).jpeg({quality:72}).toBuffer()
   image=Buffer.from(await normalizeLabelImage(image),'base64');inputs.push({id:pair.id,side:index+1,variation,image})
  }
 }
 const baseline=process.env.OCR_PRECISION_BASELINE||path.join(root,'src/main/scan/engine.ts'),current=path.join(root,'src/main/scan/engine.ts'),repeats=Number(process.env.OCR_PRECISION_REPEATS||'1')
 const report={developmentSet:true,independentBenchmark:false,identicalNormalizedInputs:true,baselineSha256:hash(fs.readFileSync(baseline)),currentSha256:hash(fs.readFileSync(current)),inputs:inputs.map(({image,...r})=>({...r,bytes:image.length,sha256:hash(image)})),runs:[]}
 for(let repeat=0;repeat<repeats;repeat++)for(const variant of repeat%2?['current','baseline']:['baseline','current']){
  const ocr=engine(variant==='baseline'?baseline:current),rows=[]
  try{for(const input of inputs){
   const front=input.id==='pair-07'?1:2,mode=input.side===front?'front':'back',before=ocr.passes(),start=performance.now(),read=await ocr.recognizeLabel(input.image,mode)
   rows.push({id:input.id,side:input.side,variation:input.variation,ms:Math.round(performance.now()-start),passes:ocr.passes()-before,fields:read.fields})
   console.log(repeat,variant,input.variation,input.id,input.side,rows.at(-1).ms,JSON.stringify(read.fields.modelCodes))
  }}finally{await ocr.closeOcr()}
  const run={repeat,variant,rows,evaluation:Object.fromEntries([...new Set(inputs.map(i=>i.variation))].map(v=>[v,evaluation(rows.filter(r=>r.variation===v))]))}
  report.runs.push(run);fs.writeFileSync(path.join(out,'precision-comparison.json'),JSON.stringify(report,null,2)+'\n')
 }
 for(const run of report.runs)for(const [variation,rows] of Object.entries(run.evaluation))console.log(JSON.stringify({repeat:run.repeat,variant:run.variant,variation,priceCorrect:rows.filter(x=>x.priceCorrect).length,priceIncorrect:rows.filter(x=>x.priceIncorrect).length,companyCorrect:rows.filter(x=>x.companyCorrect).length,models:rows.filter(x=>x.modelDetected).length,preferredModels:rows.filter(x=>x.preferredModelCorrect).length,incorrectModelCandidates:rows.reduce((n,r)=>n+r.incorrectModelCandidates.length,0),ms:rows.reduce((n,r)=>n+r.elapsedMs,0)}))
}
main().catch(e=>{console.error(e);process.exitCode=1})
