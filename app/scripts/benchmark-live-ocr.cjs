// Exercise real OCR + LiveScanner, front first, independent request IDs, cold
// model per item, phase recovery, proofs and commit. No business DB or network.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),sharp=require('sharp'),{randomUUID,createHash}=require('node:crypto')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const root=path.resolve(__dirname,'..'),samples=path.resolve(root,'../docs/ocr/samples'),out=path.resolve(process.env.OCR_LIVE_OUTPUT||'../../Outputs/ocr-live-benchmark')
fs.mkdirSync(out,{recursive:true});const hash=b=>createHash('sha256').update(b).digest('hex')
const {normalizeLabelImage}=require('../src/main/scan/normalizeImage.ts'),shared=require('../src/shared/scan.ts'),expected=JSON.parse(fs.readFileSync(path.join(samples,'expected-labels.json'),'utf8')).labels
const manifest=JSON.parse(fs.readFileSync(path.join(samples,'two-sided-manifest.json'),'utf8')),baseline=process.env.OCR_LIVE_BASELINE
function load(filename,source,overrides={}){
 const m=new Module(filename,module);m.filename=filename;m.paths=Module._nodeModulePaths(path.dirname(filename));const original=m.require.bind(m)
 m.require=id=>overrides[path.resolve(path.dirname(filename),id)]??original(id)
 m._compile(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);return m.exports
}
function pipeline(variant){
 const overrides={},scanFile=path.join(root,'src/shared/scan.ts'),stableFile=path.join(root,'src/shared/liveScan.ts')
 if(variant==='baseline'){
  overrides[scanFile.slice(0,-3)]=load(scanFile,fs.readFileSync(path.join(baseline,'shared-scan-before.ts'),'utf8'))
  overrides[stableFile.slice(0,-3)]=load(stableFile,fs.readFileSync(path.join(baseline,'stable-scan-before.ts'),'utf8'),overrides)
 }
 const file=path.join(root,'src/main/scan/engine.ts'),source=fs.readFileSync(variant==='baseline'?path.join(baseline,'engine-before.ts'):file,'utf8')
 const engine=load(file,source,overrides),controllerFile=path.join(root,'src/main/camera/liveScanner.ts'),{LiveScanner}=load(controllerFile,fs.readFileSync(variant==='baseline'?path.join(baseline,'live-scanner-before.ts'):controllerFile,'utf8'),overrides)
 return {engine,LiveScanner}
}
function evaluate(id,fields){
 const e=expected.find(e=>e.id===id),f=fields??shared.parseLabelText(''),codeKey=s=>shared.scanText(s).replace(/ /g,''),codes=[...f.barcodes.filter(shared.productBarcode).map(b=>b.text),...f.modelCodes]
 const matches=c=>codeKey(c)===codeKey(e.model)||e.brand&&codeKey(c)===shared.labelBrandKey(e.brand)+codeKey(e.model)
 return {price:f.labelPrice,priceCorrect:f.labelPrice===e.price,priceIncorrect:f.labelPrice!==null&&f.labelPrice!==e.price,companyCorrect:f.companies.some(c=>shared.labelCompanyKey(c)===shared.labelCompanyKey(e.company)),modelCorrect:e.model===null?null:codes.some(matches),preferredModelCorrect:e.model===null?null:codes.length?!!matches(codes[0]):false,codes,rawModelCodes:f.modelCodes,incorrectVisibleModels:e.model===null?[]:codes.filter(c=>!matches(c))}
}
async function main(){
 const items=[]
 for(const pair of manifest.pairs.filter(p=>!process.env.OCR_LIVE_PAIRS||process.env.OCR_LIVE_PAIRS.split(',').includes(p.id)))for(const variation of process.env.OCR_LIVE_STRESS==='1'?['original','dim-tilt','jpeg-small']:['original']){
  const images=[]
  for(const photo of pair.photos){let input=fs.readFileSync(path.join(samples,photo.path));if(variation==='dim-tilt')input=await sharp(input).rotate(3.5,{background:'#292929'}).modulate({brightness:.72}).jpeg({quality:82}).toBuffer();if(variation==='jpeg-small')input=await sharp(input).resize({width:960,height:960,fit:'inside',withoutEnlargement:true}).jpeg({quality:72}).toBuffer();images.push(Buffer.from(await normalizeLabelImage(input),'base64'))}
  const front=pair.id==='pair-07'?0:1;items.push({id:pair.id,variation,images:[images[front],images[1-front]]})
 }
 const variants=baseline?['baseline','current']:['current'],repeats=Number(process.env.OCR_LIVE_REPEATS||1),report={developmentSet:true,independentBenchmark:false,coldPerItem:true,frontFirst:true,usesRealController:true,fullPhoneLatency:false,baselineDirectory:baseline??null,currentSources:Object.fromEntries(['src/main/scan/engine.ts','src/main/scan/modelRegions.ts','src/main/scan/barcodeMask.ts','src/shared/scan.ts','src/shared/liveScan.ts'].map(p=>[p,hash(fs.readFileSync(path.join(root,p)))])),runs:[]}
 for(let repeat=0;repeat<repeats;repeat++)for(const variant of repeat%2?[...variants].reverse():variants){
  const {engine,LiveScanner}=pipeline(variant),rows=[]
  try{for(const item of items){
   const readings=new Map(),observations=[],key={},contextId=randomUUID(),scanId=randomUUID(),clientId='benchmark';let fields,commits=0
   const scanner=new LiveScanner({context:async()=>({key,twoSides:true}),read:async(image,_id,mode)=>{
    const start=performance.now(),read=await engine.recognizeLabel(image,mode),proofId=randomUUID();readings.set(proofId,read.fields);observations.push({mode,ms:Math.round(performance.now()-start),fields:read.fields});return {proofId,fields:read.fields,engine:read.engine,candidates:[]}
   },forget:async ids=>ids.forEach(id=>readings.delete(id)),commit:async(_images,request,current)=>{
    if(!current())throw Error('context changed');fields=shared.mergeLabelSides(request.proofIds.map(id=>readings.get(id)));commits++;return {id:request.id,jobId:'benchmark'}
   }})
   await scanner.reset(clientId,contextId,scanId);let phase='front';const start=performance.now()
   for(let attempt=0;attempt<12&&phase!=='complete';attempt++){
    const result=await scanner.scan(item.images[phase==='front'?0:1],{clientId,contextId,scanId,frameId:randomUUID()});phase=result.phase
   }
   const elapsedMs=Math.round(performance.now()-start),evaluation=evaluate(item.id,fields)
   scanner.clear();await engine.closeOcr()
   rows.push({id:item.id,variation:item.variation,inputHashes:item.images.map(hash),phase,commits,proofsReleased:readings.size===0,elapsedMs,evaluation,observations})
   console.log(repeat,variant,item.id,item.variation,phase,elapsedMs,observations.length,JSON.stringify(evaluation))
   report.runs=[...report.runs.filter(r=>!(r.repeat===repeat&&r.variant===variant)),{repeat,variant,rows}];fs.writeFileSync(path.join(out,'live-comparison.json'),JSON.stringify(report,null,2)+'\n')
  }}finally{await engine.closeOcr()}
 }
 for(const run of report.runs)for(const variation of [...new Set(items.map(x=>x.variation))]){
  const rows=run.rows.filter(r=>r.variation===variation);console.log(JSON.stringify({repeat:run.repeat,variant:run.variant,variation,completed:rows.filter(r=>r.phase==='complete').length,prices:rows.filter(r=>r.evaluation.priceCorrect).length,wrongPrices:rows.filter(r=>r.evaluation.priceIncorrect).length,companies:rows.filter(r=>r.evaluation.companyCorrect).length,models:rows.filter(r=>r.evaluation.modelCorrect).length,ms:rows.reduce((n,r)=>n+r.elapsedMs,0)}))
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
