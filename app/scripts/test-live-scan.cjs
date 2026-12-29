const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript'),{randomUUID}=require('node:crypto')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f)
const {StableLabelScan}=require('../src/shared/liveScan.ts'),{parseLabelText}=require('../src/shared/scan.ts'),{LiveScanner}=require('../src/main/camera/liveScanner.ts'),{ScanProofs}=require('../src/main/scan/proofs.ts')
const front=()=>({...parseLabelText('HANADI\n665,000'),priceEvidence:[{value:665000,confidence:80,confirmations:2}]})
const back=()=>parseLabelText('HANADI\nHiệu: DXO\nChất liệu: Kim loại/Nhựa\nbalance02 C1\nHDSD: Đeo kính, tránh nhiệt độ cao.\nXuất xứ: Trung Quốc')
const reading=fields=>({proofId:randomUUID(),fields,engine:'test',candidates:[]})
let passed=0
async function check(name,fn){await fn();passed++;console.log('PASS '+name)}
;(async()=>{
 await check('front requires verified company/price and two distinct agreeing requests',()=>{
  const s=new StableLabelScan(),id=randomUUID();assert.equal(s.offer(reading(parseLabelText('HANADI\n665,000')),id).phase,'front')
  assert.equal(s.offer(reading(front()),id).phase,'front');assert.equal(s.offer(reading(front()),id).phase,'front')
  assert.equal(s.offer(reading(front()),randomUUID()).phase,'back')
 })
 await check('same front, another company and conflicting price cannot become the back',()=>{
  const s=new StableLabelScan();s.offer(reading(front()),randomUUID());s.offer(reading(front()),randomUUID())
  for(let i=0;i<3;i++)assert.equal(s.offer(reading(front()),randomUUID()).phase,'back')
  assert.equal(s.offer(reading({...back(),companies:['Việt Á']}),randomUUID()).phase,'back')
  assert.equal(s.offer(reading({...back(),labelPrice:65000}),randomUUID()).phase,'back')
  assert.equal(s.offer(reading(back()),randomUUID()).phase,'back');assert.equal(s.offer(reading(back()),randomUUID()).phase,'complete')
  s.release();assert.equal(s.front,undefined);assert.equal(s.back,undefined)
 })
 await check('missing optional fields do not block a visibly different stable back',()=>{
  const s=new StableLabelScan();s.offer(reading(front()),randomUUID());s.offer(reading(front()),randomUUID())
  const plain=parseLabelText('HANADI\nHướng dẫn sử dụng: bảo quản kính trong hộp, tránh va đập và nhiệt độ cao')
  assert.equal(s.offer(reading(plain),randomUUID()).phase,'back');assert.equal(s.offer(reading(plain),randomUUID()).phase,'complete')
 })
 await check('an extra OCR pass discovering material on the same primary face cannot masquerade as the back',()=>{
  const f={...front(),rawText:'CONG TY HANADI\n665,000\nHang chinh hang co tem trung ma san pham'}
  const s=new StableLabelScan();s.offer(reading(f),randomUUID());s.offer(reading(f),randomUUID())
  for(let i=0;i<3;i++)assert.equal(s.offer(reading({...f,materials:['Nhựa'],rawText:f.rawText+'\n[Đọc riêng vùng chữ]\nChất liệu: Nhựa'}),randomUUID()).phase,'back')
  assert.equal(s.offer(reading(back()),randomUUID()).phase,'back');assert.equal(s.offer(reading(back()),randomUUID()).phase,'complete')
 })
 await check('one-side mode still needs two stable front readings',()=>{
  const s=new StableLabelScan();assert.equal(s.offer(reading(front()),randomUUID(),false).phase,'front');assert.equal(s.offer(reading(front()),randomUUID(),false).phase,'complete')
 })
 await check('video quality rejects movement, tolerates exposure settling and prefers sharp frames',()=>{
  const q=require('../src/main/scan/frameQuality.js'),width=96,height=72
  const pixels=(shift=0,exposure=0,blur=false)=>{const data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const v=(blur?110:((Math.floor((x+shift)/4)+Math.floor(y/4))%2?170:50))+exposure,i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=v;data[i+3]=255}return q.measure(data,width,height)}
  const still=pixels();assert.equal(q.motion(still,still),0);assert(q.motion(still,pixels(2))>12)
  assert(q.motion(still,pixels(0,20))<1);assert(still.focus>pixels(0,0,true).focus)
  assert.equal(q.motion(null,still),Infinity)
 })
 await check('live reads use their current face and recover with a full pass after two unsuccessful frames',async()=>{
  let phase='front';const modes=[],key={},contextId=randomUUID(),clientId='quality-test',scanId=randomUUID()
  const scanner=new LiveScanner({context:async()=>({key,twoSides:true}),read:async(_image,_context,mode)=>{modes.push(mode);return reading(phase==='front'?parseLabelText('unreadable'):phase==='good-front'?front():back())},forget:async()=>{},commit:async()=>({id:'receipt',jobId:'job'})})
  await scanner.reset(clientId,contextId,scanId)
  const send=()=>scanner.scan(Buffer.alloc(30,phase==='back'?8:7),{clientId,contextId,scanId,frameId:randomUUID()})
  await send();await send();await send();assert.deepEqual(modes,['front','front','front-full'])
  phase='good-front';await send();await send();phase='back';await send();await send()
  assert.deepEqual(modes.slice(-2),['back','back']);assert.equal(scanner.sessions.get(clientId).front,undefined);scanner.clear()
 })
 await check('difficult faces stay in full recovery until consensus; waiting for a flip does not force recovery',async()=>{
  const key={},contextId=randomUUID(),clientId='recovery',scanId=randomUUID(),modes=[];let side='front'
  const scanner=new LiveScanner({context:async()=>({key,twoSides:true}),read:async(_image,_id,mode)=>{
   modes.push(mode);return reading(side==='same-front'?front():mode.endsWith('-full')?(side==='front'?front():back()):parseLabelText('unreadable'))
  },forget:async()=>{},commit:async()=>({id:'receipt',jobId:'job'})})
  await scanner.reset(clientId,contextId,scanId)
  let index=0;const send=()=>scanner.scan(Buffer.alloc(40,++index),{clientId,contextId,scanId,frameId:randomUUID()})
  await send();await send();await send();assert.equal((await send()).phase,'back');assert.deepEqual(modes,['front','front','front-full','front-full'])
  side='same-front';for(let i=0;i<4;i++)assert.equal((await send()).waitingForFlip,true)
  assert.deepEqual(modes.slice(-4),['back','back','back','back'])
  side='back';await send();await send();await send();assert.equal((await send()).phase,'complete');assert.deepEqual(modes.slice(-4),['back','back','back-full','back-full']);scanner.clear()
 })
 await check('front may show price and code while company is printed only on the back',()=>{
  const s=new StableLabelScan(),f={...front(),companies:[],modelCodes:['BALANCE02 C1']}
  assert.equal(s.offer(reading(f),randomUUID()).phase,'front');assert.equal(s.offer(reading(f),randomUUID()).phase,'back')
  assert.equal(s.offer(reading(back()),randomUUID()).phase,'back');assert.equal(s.offer(reading(back()),randomUUID()).phase,'complete')
 })
 await check('readable stable label text can identify the front when its model is uncertain and company is on the back',()=>{
  const f={...front(),companies:[],modelCodes:[],rawText:'MAT KINH THIEN QUANG\nGIA: 350.000 VND\nDESIGN',labelPrice:350000,primaryConfidence:85,priceEvidence:[{value:350000,confidence:90,confirmations:2}]}
  const s=new StableLabelScan();assert.equal(s.offer(reading(f),randomUUID()).phase,'front');assert.equal(s.offer(reading(f),randomUUID()).phase,'back')
  const b=reading({...back(),companies:['JIN YING']});assert.equal(s.offer(b,randomUUID()).phase,'back');assert.equal(s.offer(b,randomUUID()).phase,'complete')
  const weak=new StableLabelScan();for(let i=0;i<4;i++)assert.equal(weak.offer(reading({...f,primaryConfidence:40}),randomUUID()).phase,'front')
  const priceOnly=new StableLabelScan();for(let i=0;i<4;i++)assert.equal(priceOnly.offer(reading({...f,rawText:'350.000 VND'}),randomUUID()).phase,'front')
 })
 await check('proofs bind exact pixels, draft and scope; forgetting frees them immediately',()=>{
  let now=0;const p=new ScanProofs(()=>now),image=Buffer.alloc(50,7),id=p.put('draft','scope',image,front(),'test')
  assert.equal(p.get(id,'draft','scope',image).fields.labelPrice,665000)
  for(const [d,s,b] of [['other','scope',image],['draft','other',image],['draft','scope',Buffer.alloc(50,8)]])assert.throws(()=>p.get(id,d,s,b))
  p.forget([id]);assert.equal(p.size,0);assert.throws(()=>p.get(id,'draft','scope',image))
  const next=p.put('draft','scope',image,front(),'test');now=600001;assert.throws(()=>p.get(next,'draft','scope',image))
 })
 function fixture(){
  const key={},contextId=randomUUID(),clientId='phone',scanId=randomUUID(),proofs=new Set();let mode='front',uploads=0,releaseCalls=0,readHook,commitHook,now=0
  const scanner=new LiveScanner({context:async()=>({key,twoSides:true}),read:async image=>{
   if(readHook)await readHook();const r=reading(mode==='front'?front():back());proofs.add(r.proofId);return r
  },forget:async(ids,_context,finished)=>{ids.forEach(id=>proofs.delete(id));if(finished)releaseCalls++},commit:async(images,r,current)=>{
   if(commitHook)await commitHook();assert(current());assert.equal(images.length,2);assert.equal(r.proofIds.length,2);uploads++;return {id:r.id,jobId:'job'}
  }},()=>now)
  const request=()=>({clientId,contextId,scanId,frameId:randomUUID()})
  return {scanner,proofs,get image(){return Buffer.alloc(60,mode==='front'?7:8)},request,contextId,clientId,scanId,setMode:v=>mode=v,uploads:()=>uploads,releaseCalls:()=>releaseCalls,setReadHook:f=>readHook=f,setCommitHook:f=>commitHook=f,setNow:v=>now=v}
 }
 await check('probes create no cards; completion creates one and releases frames, proofs and intermediate replies',async()=>{
  const f=fixture();await f.scanner.reset(f.clientId,f.contextId,f.scanId)
  await f.scanner.scan(f.image,f.request());assert.equal(f.proofs.size,0)
  await f.scanner.scan(f.image,f.request());assert.equal(f.proofs.size,1);assert.equal(f.uploads(),0)
  for(let i=0;i<5;i++)await f.scanner.scan(f.image,f.request());assert.equal(f.uploads(),0);assert.equal(f.proofs.size,1)
  f.setMode('back');await f.scanner.scan(f.image,f.request());const request=f.request(),result=await f.scanner.scan(f.image,request)
  assert.equal(result.phase,'complete');assert.equal(f.uploads(),1);assert.equal(f.proofs.size,0)
  const session=f.scanner.sessions.get(f.clientId);assert.equal(session.front,undefined);assert.equal(session.back,undefined);assert.equal(session.detector.front,undefined);assert.equal(f.scanner.replies.size,1)
  assert.deepEqual(await f.scanner.scan(f.image,request),result);assert.equal(f.uploads(),1);assert(f.releaseCalls()>0)
  await assert.rejects(()=>f.scanner.scan(Buffer.alloc(60,9),request));f.scanner.clear()
 })
 await check('reset during OCR rejects the late frame and releases its proof without uploading',async()=>{
  const f=fixture();await f.scanner.reset(f.clientId,f.contextId,f.scanId);let resume,entered
  const gate=new Promise(r=>resume=r),started=new Promise(r=>entered=r);f.setReadHook(async()=>{entered();await gate})
  const pending=f.scanner.scan(f.image,f.request());await started;await f.scanner.reset(f.clientId,f.contextId,randomUUID());resume()
  await assert.rejects(()=>pending);assert.equal(f.uploads(),0);assert.equal(f.proofs.size,0);f.scanner.clear()
 })
 await check('inactive unfinished sessions release their retained front after two minutes',async()=>{
  const f=fixture();await f.scanner.reset(f.clientId,f.contextId,f.scanId);await f.scanner.scan(f.image,f.request());await f.scanner.scan(f.image,f.request());assert.equal(f.proofs.size,1)
  f.setNow(120001);f.scanner.prune();assert.equal(f.proofs.size,0);assert.equal(f.scanner.sessions.size,0);assert.equal(f.scanner.replies.size,0);f.scanner.clear()
 })
 await check('200 consecutive items retain no image/proof cache and at most one small final receipt',async()=>{
  const f=fixture()
  for(let i=0;i<200;i++){
   const scanId=randomUUID(),request=()=>({...f.request(),scanId});await f.scanner.reset(f.clientId,f.contextId,scanId)
   f.setMode('front');await f.scanner.scan(f.image,request());await f.scanner.scan(f.image,request())
   f.setMode('back');await f.scanner.scan(f.image,request());const result=await f.scanner.scan(f.image,request())
   assert.equal(f.proofs.size,0);assert.equal(f.scanner.replies.size,1);assert.equal(f.scanner.sessions.get(f.clientId).front,undefined);assert.equal(f.scanner.sessions.get(f.clientId).detector.front,undefined);assert.equal(result.fields,undefined)
  }
  assert.equal(f.uploads(),200);f.scanner.clear()
 })
 await check('manual takeover after completion returns the existing receipt, including a repeated lost-ack retry',async()=>{
  const f=fixture();await f.scanner.reset(f.clientId,f.contextId,f.scanId)
  await f.scanner.scan(f.image,f.request());await f.scanner.scan(f.image,f.request());f.setMode('back');await f.scanner.scan(f.image,f.request());const done=await f.scanner.scan(f.image,f.request())
  assert.deepEqual(await f.scanner.reset(f.clientId,f.contextId,f.scanId,false),done.receipt)
  assert.deepEqual(await f.scanner.reset(f.clientId,f.contextId,f.scanId,false),done.receipt)
  assert.equal(f.uploads(),1);assert.equal(f.proofs.size,0);assert(JSON.stringify([...f.scanner.stoppedReceipts.values()]).length<512)
  f.setNow(120001);f.scanner.prune();assert.equal(f.scanner.stoppedReceipts.size,0);f.scanner.clear()
 })
 await check('manual takeover waits for an in-flight commit and returns its receipt instead of creating a second item',async()=>{
  const f=fixture();await f.scanner.reset(f.clientId,f.contextId,f.scanId)
  await f.scanner.scan(f.image,f.request());await f.scanner.scan(f.image,f.request());f.setMode('back');await f.scanner.scan(f.image,f.request())
  let resume,entered;const gate=new Promise(r=>resume=r),started=new Promise(r=>entered=r);let calls=0
  f.setCommitHook(async()=>{if(++calls===1){entered();await gate}})
  const pending=f.scanner.scan(f.image,f.request());const pendingResult=pending.catch(()=>null);await started
  const takeover=f.scanner.reset(f.clientId,f.contextId,f.scanId,false);resume()
  const receipt=await takeover;assert(receipt?.jobId);await pendingResult;assert.equal(f.uploads(),1);assert.equal(f.proofs.size,0);f.scanner.clear()
 })
 console.log(JSON.stringify({suite:'live-scan',passed}))
})().catch(e=>{console.error(e);process.exitCode=1})
