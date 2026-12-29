/* Synthetic pixels only: no customer data or network needed. */
const fs=require('node:fs'),ts=require('typescript'),sharp=require('sharp'),assert=require('node:assert/strict')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const {assertVisibleLabelImage}=require('../src/main/scan/imageQuality.ts')
const {normalizeLabelImage}=require('../src/main/scan/normalizeImage.ts')
;(async()=>{
 let passed=0
 const image=background=>sharp({create:{width:640,height:480,channels:3,background}}).jpeg().toBuffer()
 for(const background of ['#000000','#070708']){
  await assert.rejects(assertVisibleLabelImage(await image(background)),/đen/);passed++
 }
 const transparent=await sharp({create:{width:640,height:480,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer()
 await assert.rejects(assertVisibleLabelImage(transparent),/đen/);passed++
 const label=await sharp({create:{width:640,height:480,channels:3,background:'#070708'}})
  .composite([{input:await sharp({create:{width:180,height:100,channels:3,background:'#dddddd'}}).png().toBuffer(),left:230,top:190}]).jpeg().toBuffer()
 await assertVisibleLabelImage(label);passed++
 await assertVisibleLabelImage(await image('#dddddd'));passed++
 await assert.rejects(assertVisibleLabelImage(Buffer.from('not an image')));passed++
 await assert.rejects(assertVisibleLabelImage(label,100));passed++
 assert(Buffer.from(await normalizeLabelImage(label),'base64').equals(label));passed++
 await assert.rejects(normalizeLabelImage(await image('#000000')),/đen/);passed++
 const oriented=await sharp({create:{width:640,height:480,channels:3,background:'#dddddd'}}).withMetadata({orientation:6}).jpeg().toBuffer()
 const rotated=await sharp(Buffer.from(await normalizeLabelImage(oriented),'base64')).metadata();assert.equal(rotated.width,480);assert.equal(rotated.height,640);passed++
 const large=await sharp({create:{width:2400,height:1800,channels:3,background:'#dddddd'}}).jpeg().toBuffer()
 const bounded=Buffer.from(await normalizeLabelImage(large),'base64'),meta=await sharp(bounded).metadata();assert(meta.width<=2000&&meta.height<=2000&&bounded.length<=480*1024);passed++
 console.log(JSON.stringify({suite:'scan-images',passed}))
})().catch(error=>{console.error(error);process.exitCode=1})
