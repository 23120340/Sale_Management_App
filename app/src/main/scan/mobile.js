/* Same-origin, local-only photo capture. No CDN, model, analytics or catalog access. */
'use strict';
const el=id=>document.getElementById(id);
let token='',closed=false,db,queue=[],sending=false;
const fragment=new URLSearchParams(location.hash.slice(1));const code=fragment.get('pair');
history.replaceState(null,'','/');
const request=indexedDB.open('sale-label-upload-v1',1);
request.onupgradeneeded=()=>request.result.createObjectStore('images',{keyPath:'id'});
request.onsuccess=async()=>{
 db=request.result;
 // Pending photos are scoped to an explicit paired session. Never auto-attach old photos.
 try{
  const saved=JSON.parse(sessionStorage.getItem('scan-session')||'null');
  if(code){const r=await fetch('/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});const p=await r.json();if(!r.ok)throw Error(p.error);token=p.token;sessionStorage.setItem('scan-session',JSON.stringify({token,session:p.session}));}
  else if(saved)token=saved.token;else throw Error('Mở lại mã QR trên Windows để ghép quầy');
  el('connection').textContent='Đã kết nối quầy. Có thể chụp liên tiếp.';el('camera').disabled=false;el('files').disabled=false;el('retry').disabled=false;
  const items=await readAll();queue=items.filter(v=>v.token===token&&Date.now()-v.at<8*3600000);
  render();await send();
 }catch(e){el('connection').textContent=e.message;}
};
request.onerror=()=>{el('connection').textContent='Không mở được bộ nhớ ảnh. Cho phép lưu dữ liệu cho trang rồi mở lại.'};
function store(method,value){return new Promise((resolve,reject)=>{const t=db.transaction('images','readwrite');t.objectStore('images')[method](value);t.oncomplete=resolve;t.onerror=()=>reject(Error('Không lưu được ảnh trên điện thoại'))})}
function readAll(){return new Promise((resolve,reject)=>{const q=db.transaction('images').objectStore('images').getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(Error('Không đọc được ảnh chờ'))})}
function render(){el('queue').replaceChildren(...queue.map(item=>{const li=document.createElement('li');li.textContent=item.label||'Ảnh đang chờ gửi';return li}));el('step').textContent=queue.some(v=>v.twoSides&&v.blob&&!v.backBlob)?'Đã giữ mặt đầu. Lật đúng tem này để chụp mặt còn lại.':'Chụp tem của món tiếp theo. Hai mặt chỉ tính một món.';}
async function jpeg(file){
 if(file.size>20*1024*1024)throw Error('Ảnh quá lớn. Chụp lại một tem.');
 const url=URL.createObjectURL(file),image=new Image();
 try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('Không đọc được ảnh. Dùng nút Chụp món tiếp theo để lấy JPEG.'));image.src=url});
  if(image.naturalWidth*image.naturalHeight>40000000)throw Error('Ảnh quá lớn. Giảm độ phân giải camera.');
  const scale=Math.min(1,2400/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.round(image.naturalWidth*scale);canvas.height=Math.round(image.naturalHeight*scale);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
 }finally{URL.revokeObjectURL(url)}
}
async function chosen(event){try{
 for(const file of Array.from(event.target.files||[])){
  if(queue.filter(v=>v.blob).length>=20)throw Error('Đang chờ 20 ảnh; gửi bớt trước khi chụp tiếp.');
  const blob=await jpeg(file);if(!blob)throw Error('Không tạo được ảnh. Chụp lại.');
  const pending=queue.find(v=>v.twoSides&&v.blob&&!v.backBlob);
  if(pending){pending.backBlob=blob;pending.backId=crypto.randomUUID();pending.label='Đủ 2 mặt — một món đang chờ gửi';await store('put',pending);}
  else{const twoSides=el('two').checked,item={id:crypto.randomUUID(),blob,at:Date.now(),token,twoSides,label:twoSides?'Đã giữ mặt đầu — chụp mặt còn lại của cùng tem':'Một món đang chờ gửi'};await store('put',item);queue.push(item);}
  render();
 }void send();
 }catch(e){el('connection').textContent=e.message}finally{event.target.value=''}
}
async function send(){if(sending||closed)return;sending=true;
 try{for(const item of queue.filter(v=>v.blob&&(!v.twoSides||v.backBlob))){
  const sendSide=async(blob,id,backOf)=>{
  const headers={Authorization:'Bearer '+token,'X-Capture-Id':id,'X-Expected-Sides':item.twoSides?'2':'1','Content-Type':'image/jpeg'};if(backOf)headers['X-Back-Of']=backOf;
  const r=await fetch('/captures',{method:'POST',headers,body:blob});const result=await r.json();
  if(!r.ok){if(r.status===401||r.status===410){closed=true;el('camera').disabled=true;el('files').disabled=true;}throw Error(result.error||'Chưa gửi được ảnh')}
  };
  await sendSide(item.blob,item.id);
  if(item.twoSides)await sendSide(item.backBlob,item.backId,item.id);
  await store('delete',item.id);item.blob=null;item.backBlob=null;item.label='Đã nhận '+(item.twoSides?'2 mặt — một món':'1 mặt — một món')+'; chờ xác nhận trên Windows';render();
 }el('connection').textContent='Đã kết nối quầy. Có thể chụp tiếp.';
 }catch(e){el('connection').textContent=(closed?'': 'Ảnh được giữ trên điện thoại. ')+e.message;}
 finally{sending=false}
}
el('camera').onchange=chosen;el('files').onchange=chosen;el('retry').onclick=()=>{void send()};
el('clear').onclick=async()=>{if(!confirm('Bỏ các ảnh chưa gửi trên điện thoại này?'))return;for(const item of queue.filter(v=>v.blob))await store('delete',item.id);queue=queue.filter(v=>!v.blob);render()};
el('recover').onclick=async()=>{
 const old=(await readAll()).filter(v=>v.token!==token);
 if(!old.length){el('connection').textContent='Không có ảnh từ phiên trước';return;}
 if(!confirm('Có '+old.length+' món chưa gửi từ phiên trước. Chỉ chuyển nếu đúng đơn đang mở trên Windows. Ảnh đã nhận cho đơn khác sẽ bị chặn. Chuyển các ảnh này vào phiên hiện tại?'))return;
 for(const item of old){item.token=token;item.at=Date.now();await store('put',item);queue.push(item)}render();void send();
};
addEventListener('online',()=>{void send()});
