/* Capture routing and retries: isolated handlers, no camera hardware or customer database. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),{randomUUID}=require('node:crypto')
const root=path.resolve(__dirname,'..'),cache=new Map()
function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const module={exports:{}};cache.set(file,module)
 const req=name=>{if(name.startsWith('.')){const p=path.resolve(path.dirname(file),name);return load(fs.existsSync(p+'.ts')?p+'.ts':path.join(p,'index.ts'))}return require(name)}
 new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(req,module,module.exports);return module.exports}
const {CameraCaptureInbox}=load(path.join(root,'src/main/camera/captures.ts'))
const images=[Buffer.alloc(100,1),Buffer.alloc(100,2)]
let passed=0
async function check(name,fn){await fn();passed++;console.log('PASS '+name)}
function fixture(){
 const jobs=new Map(),handlers=new Map(),uploads=[];let running=true,scope='shop-a',normalize=async frame=>frame.toString('base64'),failOnce=false
 const upload=async p=>{uploads.push(p);const old=[...jobs.values()].find(j=>j.captureIds[0]===p.captureIds[0]);if(old)return {id:old.id}
  const id=randomUUID();jobs.set(id,{id,draftId:p.draftId,captureIds:p.captureIds,status:'processing',fields:null})
  if(failOnce){failOnce=false;throw Error('lost response after durable upload')}return {id}}
 handlers.set('scan:upload',upload);handlers.set('scan:list',async draft=>[...jobs.values()].filter(j=>j.draftId===draft));handlers.set('settings:draftScope',()=>scope)
 const inbox=new CameraCaptureInbox({running:()=>running,normalize:frame=>normalize(frame),handler:name=>handlers.get(name)})
 const draft=randomUUID(),context=async(value={})=>inbox.setContext({ownerId:1,alive:()=>true,draftId:draft,twoSides:true,enabled:true,...value})
 return {inbox,jobs,handlers,uploads,context,draft,setScope:v=>scope=v,stop:()=>running=false,setNormalize:fn=>normalize=fn,fail:()=>failOnce=true}
}
const request=contextId=>{const id=randomUUID();return {id,captureIds:[id,randomUUID()],contextId,clientId:'phone-a'}}
;(async()=>{
 await check('paired camera receives photos only after Windows enables a real draft',async()=>{
  const f=fixture(),r=request(randomUUID());await assert.rejects(()=>f.inbox.photos(images,r));await assert.rejects(()=>f.context({twoSides:'yes'}))
  const c=await f.context();assert((await f.inbox.state('phone-a')).ready);assert(c.contextId)
 })
 await check('two sides create one job using stable photo IDs and acknowledge the saved job',async()=>{
  const f=fixture(),r=request((await f.context()).contextId),result=await f.inbox.photos(images,r)
  assert.equal(result.id,r.id);assert(f.jobs.has(result.jobId));assert.equal(f.jobs.size,1);assert.deepEqual(f.uploads[0].captureIds,r.captureIds);assert.equal(f.uploads[0].draftId,f.draft)
 })
 await check('concurrent retries of the exact request invoke upload once',async()=>{
  const f=fixture(),r=request((await f.context()).contextId)
  const results=await Promise.all(Array.from({length:10},()=>f.inbox.photos(images,r)))
  assert(results.every(x=>x.jobId===results[0].jobId));assert.equal(f.uploads.length,1)
 })
 await check('changed bytes, changed side IDs and another phone cannot reuse a saved request',async()=>{
  const f=fixture(),r=request((await f.context()).contextId);await f.inbox.photos(images,r)
  await assert.rejects(()=>f.inbox.photos([images[0],Buffer.alloc(100,3)],r))
  await assert.rejects(()=>f.inbox.photos(images,{...r,captureIds:[r.id,randomUUID()]}))
  await assert.rejects(()=>f.inbox.photos(images,{...r,clientId:'phone-b'}));assert.equal(f.jobs.size,1)
 })
 await check('a second physical label with identical photos remains a separate one-unit job',async()=>{
  const f=fixture(),c=(await f.context()).contextId;await f.inbox.photos(images,request(c));await f.inbox.photos(images,request(c));assert.equal(f.jobs.size,2)
 })
 await check('failed acknowledgement after a committed upload retries the same database photo IDs',async()=>{
  const f=fixture(),r=request((await f.context()).contextId);f.fail();await assert.rejects(()=>f.inbox.photos(images,r));assert.equal(f.jobs.size,1)
  const saved=await f.inbox.photos(images,r);assert(f.jobs.has(saved.jobId));assert.equal(f.jobs.size,1);assert.deepEqual(f.uploads[0],f.uploads[1])
 })
 await check('checkout/disabled draft rejects new photos without changing their destination',async()=>{
  const f=fixture(),r=request((await f.context()).contextId);await f.context({enabled:false});await assert.rejects(()=>f.inbox.photos(images,r));assert.equal(f.jobs.size,0)
 })
 await check('a different draft rejects old unsent photos; a completed retry returns its original receipt',async()=>{
  const f=fixture(),c=(await f.context()).contextId,a=request(c),unsent=request(c),saved=await f.inbox.photos(images,a)
  await f.context({draftId:randomUUID()});await assert.rejects(()=>f.inbox.photos(images,unsent));assert.deepEqual(await f.inbox.photos(images,a),saved);assert.equal(f.jobs.size,1)
 })
 await check('switching draft while normalizing never inserts into either draft',async()=>{
  const f=fixture();let release
  f.setNormalize(()=>new Promise(resolve=>{release=()=>resolve('normalized')}))
  const c=await f.context({twoSides:false}),p=request(c.contextId);p.captureIds=[p.id]
  const work=f.inbox.photos([images[0]],p);while(!release)await new Promise(resolve=>setImmediate(resolve))
  await f.context({draftId:randomUUID(),twoSides:false});release();await assert.rejects(()=>work);assert.equal(f.jobs.size,0)
 })
 await check('data scope changes and replaced handlers invalidate the current camera context',async()=>{
  const f=fixture(),r=request((await f.context()).contextId);f.setScope('shop-b');await assert.rejects(()=>f.inbox.photos(images,r));assert.equal((await f.inbox.state('phone-a')).ready,false)
  f.setScope('shop-a');f.handlers.set('scan:upload',async()=>({id:randomUUID()}));await assert.rejects(()=>f.inbox.photos(images,r));assert.equal(f.jobs.size,0)
 })
 await check('each phone sees only the result for the precise capture it requests',async()=>{
  const f=fixture(),c=(await f.context()).contextId,a=request(c),b=request(c),ar=await f.inbox.photos(images,a),br=await f.inbox.photos(images,b)
  f.jobs.get(ar.jobId).status='ready';f.jobs.get(ar.jobId).fields={companies:['Company A'],brands:['Brand A'],materials:['Nhựa'],labelPrice:480000,modelCodes:['ABC-01'],barcodes:[]}
  f.jobs.get(br.jobId).status='ready';f.jobs.get(br.jobId).fields={companies:['Company B'],brands:['Brand B'],materials:['Kim loại'],labelPrice:625000,modelCodes:['ABC-02'],barcodes:[]}
  const first=(await f.inbox.state('phone-a',a.id)).result,second=(await f.inbox.state('phone-a',b.id)).result
  assert.equal(first.id,a.id);assert.equal(first.company,'Company A');assert.equal(first.brand,'Brand A');assert.equal(first.material,'Nhựa');assert(first.price.includes('480.000'));assert.equal(second.company,'Company B')
  assert.equal((await f.inbox.state('phone-b',a.id)).result,null)
 })
 await check('one-side/two-side changes require a fresh capture context',async()=>{
  const f=fixture(),r=request((await f.context()).contextId);await f.context({twoSides:false});await assert.rejects(()=>f.inbox.photos(images,r));assert.equal(f.jobs.size,0)
 })
 await check('camera stop during preparation prevents any upload',async()=>{
  const f=fixture(),c=(await f.context({twoSides:false})).contextId,r=request(c);r.captureIds=[r.id];let release
  f.setNormalize(()=>new Promise(resolve=>{release=()=>resolve('normalized')}));const work=f.inbox.photos([images[0]],r)
  while(!release)await new Promise(resolve=>setImmediate(resolve));f.stop();release();await assert.rejects(()=>work);assert.equal(f.jobs.size,0)
 })
 console.log(JSON.stringify({suite:'camera-captures',passed}))
})().catch(error=>{console.error(error);process.exitCode=1})
