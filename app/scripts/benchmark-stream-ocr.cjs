// Development fixtures only; never opens the shop database. Compare identical
// normalized pixels, and report per-frame work as well as elapsed wall time.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),Module=require('node:module'),sharp=require('sharp'),assert=require('node:assert/strict')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const root=path.resolve(__dirname,'..'),samples=path.resolve(root,'../docs/ocr/samples'),out=path.resolve(process.env.OCR_STREAM_OUTPUT||path.join(root,'../../Outputs/ocr-stream-benchmark'))
fs.mkdirSync(out,{recursive:true})
const expected=JSON.parse(fs.readFileSync(path.join(samples,'expected-labels.json'),'utf8')).labels
const pairs=JSON.parse(fs.readFileSync(path.join(samples,'two-sided-manifest.json'),'utf8')).pairs
const {mergeLabelSides,labelCompanyKey,scanText}=require('../src/shared/scan.ts')
const {normalizeLabelImage}=require('../src/main/scan/normalizeImage.ts')
function loadEngine(file){
 const filename=path.join(root,'src/main/scan/engine.ts'),m=new Module(filename,module);m.filename=filename;m.paths=Module._nodeModulePaths(path.dirname(filename))
 let src=fs.readFileSync(file,'utf8').replace('async function readText(', 'let diagnosticPasses=0;\nasync function readText(').replace('  await ocr!.setParameters({ tessedit_pageseg_mode: mode,','  diagnosticPasses++;\n  await ocr!.setParameters({ tessedit_pageseg_mode: mode,')
 src+='\nexport function passes():number{return diagnosticPasses}\n'
 m._compile(ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return m.exports
}
async function main(){
 const inputs=[]
 for(const pair of pairs)for(const photo of pair.photos){const original=fs.readFileSync(path.join(samples,photo.path)),image=await sharp(original).rotate().resize({width:2000,height:2000,fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer();inputs.push({id:pair.id,side:inputs.filter(x=>x.id===pair.id).length+1,image,streamImage:Buffer.from(await normalizeLabelImage(original),'base64')})}
 const recent=process.env.OCR_RECENT_DIRECTORY
 if(recent)for(const n of ['00','01','02'])for(const [i,suffix] of ['original_image','back_original'].entries()){const original=fs.readFileSync(path.join(recent,`recent-${n}-${suffix}.jpg`)),image=await sharp(original).rotate().resize({width:2000,height:2000,fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer();inputs.push({id:'recent-'+n,side:i+1,image,streamImage:Buffer.from(await normalizeLabelImage(original),'base64')})}
 const results={developmentSet:true,independentBenchmark:false,normalization:{baseline:'EXIF / longest edge 2000 / JPEG85',stream:'actual normalizeLabelImage: preserve usable JPEG; otherwise 2000/94 then bounded fallback'},baseline:[],stream:[],full:[]}
 for(const variant of ['baseline','stream','full']){
  const engine=loadEngine(variant==='baseline'?(process.env.OCR_BASELINE_ENGINE||path.join(root,'src/main/scan/engine.ts')):path.join(root,'src/main/scan/engine.ts'))
  try{for(const input of inputs){
   // The supplied pairs store the price face second, except pair-07. Recent
   // shop examples store it first. Face order is fixture truth, not OCR output.
   const front=input.id.startsWith('recent-')||input.id==='pair-07'?1:2,mode=variant!=='stream'?'full':input.side===front?'front':'back'
   const start=performance.now(),passes=engine.passes(),read=await engine.recognizeLabel(variant==='baseline'?input.image:input.streamImage,mode)
   const row={id:input.id,side:input.side,mode,elapsedMs:Math.round(performance.now()-start),ocrPasses:engine.passes()-passes,fields:read.fields}
   results[variant].push(row);console.log(variant,input.id,input.side,row.elapsedMs,row.ocrPasses,read.fields.labelPrice)
  }}finally{await engine.closeOcr()}
 }
 for(const variant of ['baseline','stream','full'])results[variant+'Evaluation']=expected.map(e=>{
  const sides=results[variant].filter(r=>r.id===e.id),f=mergeLabelSides(sides.map(r=>r.fields));return {id:e.id,price:f.labelPrice,priceCorrect:f.labelPrice===e.price,companyCorrect:f.companies.some(v=>labelCompanyKey(v)===labelCompanyKey(e.company)),modelCorrect:e.model===null?null:[...f.modelCodes,...f.barcodes.map(b=>b.text)].some(v=>scanText(v).replace(/ /g,'').includes(scanText(e.model).replace(/ /g,''))),elapsedMs:sides.reduce((n,r)=>n+r.elapsedMs,0),ocrPasses:sides.reduce((n,r)=>n+r.ocrPasses,0)}
 })
 for(const variant of ['stream','full']){
  assert(results[variant+'Evaluation'].every(r=>r.priceCorrect&&r.companyCorrect),variant+' must preserve company and price on every development pair')
  assert.equal(results[variant].find(r=>r.id==='pair-05'&&r.side===1).fields.labelPrice,null,'address is not money')
  if(recent)assert.equal(results[variant].find(r=>r.id==='recent-02'&&r.side===1).fields.labelPrice,665000,'dropped leading price digit must recover from pixels')
 }
 const {StableLabelScan}=require('../src/shared/liveScan.ts'),{randomUUID}=require('node:crypto')
 results.stabilityReplay=pairs.map(pair=>{
  const rows=results.stream.filter(r=>r.id===pair.id),front=pair.id==='pair-07'?1:2,s=new StableLabelScan()
  for(const side of [front,front===1?2:1])for(let n=0;n<3&&s.phase===(side===front?'front':'back');n++)s.offer({proofId:randomUUID(),fields:rows.find(r=>r.side===side).fields,engine:'fixture-replay',candidates:[]},randomUUID())
  assert.equal(s.phase,'complete',pair.id+' two-face controller replay');s.release();return {id:pair.id,complete:true,note:'replay of recognized facts, not independent camera frames'}
 })
 results.assertionsPassed=true
 fs.writeFileSync(path.join(out,'stream-comparison.json'),JSON.stringify(results,null,2)+'\n')
 console.log(JSON.stringify(Object.fromEntries(['baseline','stream','full'].map(v=>[v,{ms:results[v].reduce((n,r)=>n+r.elapsedMs,0),passes:results[v].reduce((n,r)=>n+r.ocrPasses,0),evaluation:results[v+'Evaluation']}]))))
}
main().catch(e=>{console.error(e);process.exitCode=1})
