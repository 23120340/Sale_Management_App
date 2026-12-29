// Exercise the actual local OCR engine on negative monetary examples.
const fs=require('node:fs'),ts=require('typescript'),sharp=require('sharp'),assert=require('node:assert/strict')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const {recognizeLabel,closeOcr}=require('../src/main/scan/engine.ts')
async function image(lines){return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="540"><rect width="1200" height="540" fill="white"/><g fill="black" font-family="Arial" font-size="54">${lines.map((s,i)=>`<text x="80" y="${110+i*120}">${s}</text>`).join('')}</g></svg>`)).jpeg({quality:94}).toBuffer()}
;(async()=>{let passed=0;try{
 for(const mode of ['full','front','back']){
  const conflict=await recognizeLabel(await image(['CONG TY HANADI','350.000 VND','665.000 VND']),mode)
  assert.equal(conflict.fields.labelPrice,null,'two physical prices must never be collapsed into a single chosen price');passed++
  const address=await recognizeLabel(await image(['CONG TY HANADI','Dia chi: 63, 482, Thien Loi','Phu Nhuan']),mode)
  assert.equal(address.fields.labelPrice,null,'address must never become a price');assert.deepEqual(address.fields.materials,[]);passed++
 }
 console.log(JSON.stringify({suite:'ocr-negative-regions',passed,local:true,customerDatabaseUsed:false}))
}finally{await closeOcr()}})().catch(e=>{console.error(e);process.exitCode=1})
