const fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file)
const {recognizeLabel,closeOcr}=require('../src/main/scan/engine.ts')
const {mergeLabelSides}=require('../src/shared/scan.ts')
async function main(){
  const samples=path.resolve(__dirname,'../../docs/ocr/samples')
  const out=process.env.OCR_BENCHMARK_OUTPUT?path.resolve(process.env.OCR_BENCHMARK_OUTPUT):path.resolve(__dirname,'../../../Outputs/SaleManagementApp-ocr-2026-10-25')
  fs.mkdirSync(out,{recursive:true})
  const rows=[]
  try{
    for(const name of fs.readdirSync(samples).filter(n=>/\.jpg$/i.test(n))){
      const start=Date.now(),result=await recognizeLabel(fs.readFileSync(path.join(samples,name)))
      rows.push({file:name,elapsedMs:Date.now()-start,engine:result.engine,...result.fields})
      console.log(JSON.stringify(rows.at(-1)))
    }
    const manifest=JSON.parse(fs.readFileSync(path.join(samples,'two-sided-manifest.json'),'utf8'))
    for(const pair of manifest.pairs){
      const sides=[],start=Date.now()
      for(const photo of pair.photos){const result=await recognizeLabel(fs.readFileSync(path.join(samples,photo.path)));sides.push(result);fs.writeFileSync(path.join(out,pair.id+'-side-'+sides.length+'.jpg'),result.image)}
      const fields=mergeLabelSides(sides.map(r=>r.fields))
      rows.push({file:pair.id,quantity:1,elapsedMs:Date.now()-start,...fields})
      console.log(JSON.stringify({file:pair.id,quantity:1,modelCodes:fields.modelCodes,companies:fields.companies,brands:fields.brands,labelPrice:fields.labelPrice,barcodes:fields.barcodes}))
    }
  }finally{await closeOcr()}
  fs.writeFileSync(path.join(out,'sample-recognition.json'),JSON.stringify({llm:false,rows},null,2)+'\n')
  const expected=JSON.parse(fs.readFileSync(path.join(samples,'expected-labels.json'),'utf8')).labels
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toUpperCase().replace(/[^A-Z0-9]/g,'')
  const evaluation=expected.map(answer=>{
    const actual=rows.find(r=>r.file===answer.id)
    return {id:answer.id,expectedPrice:answer.price,readPrice:actual.labelPrice,
      priceStatus:actual.labelPrice==null?'missing':actual.labelPrice===answer.price?'correct':'incorrect',
      expectedCompany:answer.company,readCompanies:actual.companies,companyDetected:actual.companies.some(v=>normalize(v)===normalize(answer.company)),
      expectedModel:answer.model,readModels:[...actual.modelCodes,...actual.barcodes.map(b=>b.text)],
      modelDetected:answer.model===null?null:[...actual.modelCodes,...actual.barcodes.map(b=>b.text)].some(v=>normalize(v).includes(normalize(answer.model))),elapsedMs:actual.elapsedMs}
  })
  const report={developmentSet:true,independentBenchmark:false,pairs:evaluation.length,sides:evaluation.length*2,
    pricesCorrect:evaluation.filter(v=>v.priceStatus==='correct').length,pricesMissing:evaluation.filter(v=>v.priceStatus==='missing').length,pricesIncorrect:evaluation.filter(v=>v.priceStatus==='incorrect').length,
    companiesDetected:evaluation.filter(v=>v.companyDetected).length,modelsDetected:evaluation.filter(v=>v.modelDetected===true).length,evaluation}
  fs.writeFileSync(path.join(out,'sample-evaluation.json'),JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify({...report,evaluation:undefined}))
}
main().catch(e=>{console.error(e);process.exitCode=1})
