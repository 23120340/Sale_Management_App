const fs=require('fs'),ts=require('typescript'),assert=require('node:assert/strict'),sharp=require('sharp')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const {modelRegions,confirmedModel,readModel}=require('../src/main/scan/modelRegions.ts'),{barcodeMask}=require('../src/main/scan/barcodeMask.ts'),{parseLabelText}=require('../src/shared/scan.ts')
let passed=0;async function check(name,fn){await fn();passed++;console.log('PASS '+name)}
const word=(text,x=20,confidence=90)=>({text,confidence,bbox:{x0:x,y0:20,x1:x+text.length*12,y1:60}})
;(async()=>{
 await check('model region retains adjacent color and exact letter/digit sequence',()=>{
  const regions=modelRegions([[word('S101'),word('BLK',90)]],[])
  assert.equal(regions.length,1);assert.equal(regions[0].seed,'S101 BLK')
  assert.equal(confirmedModel(regions[0],[{text:'S101_BLK',confidence:86}]),'S101_BLK')
 })
 await check('prices, isolated years, address fragments and material names never seed model recovery',()=>{
  assert.deepEqual(modelRegions([[word('665.000VND'),word('2026',200),word('36/8',300),word('TR-90',400),word('ISO9001',500)]],[]),[])
  for(const value of ['665.000VND','280000 VNĐ','ISO9001','TR-90'])assert.equal(readModel(value),null)
  for(const value of ['XK072026','NK: 10/2025','NSX09-2026','TR-90','ISO9001'])assert.deepEqual(parseLabelText(value).modelCodes,[])
 })
 await check('already readable full models do not trigger redundant crops',()=>{
  assert.deepEqual(modelRegions([[word('BALANCE02'),word('C1',145)]],['BALANCE02 C1']),[])
 })
 await check('model recovery is bounded and repeated layout boxes are deduplicated',()=>{
  const line=[word('AB12345',20,40),word('EF67890',400,40)]
  assert.equal(modelRegions([line,line,[word('ZZ55555',700,40)]],[]).length,2)
 })
 await check('OCR uncertainty never repairs O/0, S/5 or C1/C7 by similarity',()=>{
  const r={words:[word('AB1000-C1')],seed:'AB1000-C1',invalid:false,bbox:word('').bbox}
  for(const text of ['AB1O00-C1','AB1000-C7','AB1000-CS'])assert.equal(confirmedModel(r,[{text,confidence:99}]),null)
 })
 await check('conflicting strong region reads cannot nominate a model',()=>{
  const r={words:[word('AB1000-C1')],seed:'AB1000-C1',invalid:false,bbox:word('').bbox}
  assert.equal(confirmedModel(r,[{text:'AB1000-C1',confidence:90},{text:'AB1000-C7',confidence:90}]),null)
 })
 await check('malformed primary model needs two agreeing focused reads',()=>{
  const r={words:[word('M8§812-CS',20,43)],seed:'M8§812-CS',invalid:true,bbox:word('').bbox}
  assert.equal(confirmedModel(r,[{text:'M8812-C5',confidence:99}]),null)
  assert.equal(confirmedModel(r,[{text:'M8812-C5',confidence:90},{text:'M8812-C5',confidence:83}]),'M8812-C5')
  assert.equal(confirmedModel(r,[{text:'M8812-C5',confidence:40},{text:'M8812-C5',confidence:40}]),null)
 })
 const qr={isValid:true,format:'QRCode',position:{topLeft:{x:20,y:20},topRight:{x:80,y:20},bottomRight:{x:80,y:80},bottomLeft:{x:20,y:80}}}
 await check('QR masking changes decoded interior pixels and preserves text outside the polygon',async()=>{
  const raw=Buffer.alloc(100*100*3,180);for(let y=20;y<80;y++)for(let x=20;x<80;x++)raw.fill(0,(y*100+x)*3,(y*100+x)*3+3)
  const result=await sharp(raw,{raw:{width:100,height:100,channels:3}}).composite([{input:barcodeMask(100,100,[qr])}]).removeAlpha().raw().toBuffer()
  assert.equal(result[(50*100+50)*3],255)
  for(const [x,y] of [[10,50],[85,50],[50,10],[50,85],[20,20]])assert.equal(result[(y*100+x)*3],raw[(y*100+x)*3])
 })
 await check('invalid geometry and non-QR barcodes never erase pixels',()=>{
  assert.equal(barcodeMask(100,100,[{...qr,format:'Code128'}]),null)
  assert.equal(barcodeMask(100,100,[{...qr,isValid:false}]),null)
  assert.equal(barcodeMask(100,100,[{...qr,position:{...qr.position,topLeft:{x:-1,y:20}}}]),null)
  assert.equal(barcodeMask(100,100,[{...qr,position:{...qr.position,topLeft:{x:Infinity,y:20}}}]),null)
 })
 await check('spaces or absent separators are money only with a visible currency unit',()=>{
  for(const text of ['480000 VND','480 000 VNĐ','480000đ','480000₫'])assert.equal(parseLabelText(text).labelPrice,480000)
  assert.equal(parseLabelText('2 250 000 VNĐ').labelPrice,2250000)
  for(const text of ['63, 482, Thiên Lôi','SKU480000','480 000','10/2025'])assert.equal(parseLabelText(text).labelPrice,null)
 })
 console.log(JSON.stringify({suite:'ocr-algorithms',passed}))
})().catch(e=>{console.error(e);process.exitCode=1})
