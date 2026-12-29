import { useEffect, useRef, useState } from 'react'

interface Envelope<T> { version: 1; savedAt: number; value: T }
const PREFIX='sale-draft-v1:'
const MAX_AGE=7*24*60*60*1000
export function useFormDraft<T>(kind: string,value: T,dirty: boolean,apply: (value:T)=>void|Promise<void>): {
  pending: Envelope<T>|null; savedAt: number|null; error: string; restoring: boolean
  resume: ()=>Promise<void>; discard: ()=>void; clear: ()=>void
} {
  const [key,setKey]=useState(''),[pending,setPending]=useState<Envelope<T>|null>(null)
  const [savedAt,setSavedAt]=useState<number|null>(null),[error,setError]=useState(''),[restoring,setRestoring]=useState(false)
  const latest=useRef({value,dirty}),blocked=useRef(false),previous=useRef('')
  const clearedRequest=useRef<string|null>(null)
  const [offline,setOffline]=useState<''|'none'|'old'>('')
  latest.current={value,dirty}
  const currentRequest=(value as {requestKey?:unknown})?.requestKey
  // A new document may become dirty before React ever commits an empty form.
  // Release the previous document's save block by identity, not by an empty-render race.
  if(clearedRequest.current!==null&&typeof currentRequest==='string'&&currentRequest!==clearedRequest.current){blocked.current=false;clearedRequest.current=null}
  useEffect(()=>{
    let cancelled=false,timer:ReturnType<typeof setTimeout>|undefined
    const open=():void=>{window.api.settings.draftScope().then(scope=>{
      if(cancelled)return
      const storageKey=PREFIX+scope+':'+kind
      // Expire local customer data and discard drafts belonging to a replaced DB.
      for(const item of Object.keys(localStorage).filter(x=>x.startsWith(PREFIX))) {
        try {const old=JSON.parse(localStorage.getItem(item)||'null');if(!item.startsWith(PREFIX+scope+':') || !old?.savedAt || Date.now()-old.savedAt>MAX_AGE)localStorage.removeItem(item)}
        catch{localStorage.removeItem(item)}
      }
      const raw=localStorage.getItem(storageKey)
      if(raw){const draft=JSON.parse(raw) as Envelope<T>;if(draft?.version===1 && draft.value && draft.savedAt<=Date.now()+60000){setPending(draft);blocked.current=true}else localStorage.removeItem(storageKey)}
      setKey(storageKey)
    }).catch(()=>{
      if(cancelled)return
      setOffline(Object.keys(localStorage).some(x=>x.startsWith(PREFIX)&&x.endsWith(':'+kind))?'old':'none')
      // Máy chủ mở lại thì tự nối tiếp, người bán không phải rời trang.
      timer=setTimeout(open,5000)
    })}
    open()
    return()=>{cancelled=true;clearTimeout(timer)}
  },[kind])
  useEffect(()=>{
    if(!key)return
    const save=():void=>{
      if(blocked.current || !latest.current.dirty)return
      const content=JSON.stringify(latest.current.value)
      if(content===previous.current)return
      try {
        if(content.length>1500000)throw Error('draft too large')
        const stamp=Date.now();localStorage.setItem(key,JSON.stringify({version:1,savedAt:stamp,value:latest.current.value}))
        previous.current=content;setSavedAt(stamp);setError('')
      }catch{setError('Không lưu được nháp. Hãy hoàn tất hoặc sao chép nội dung trước khi đóng ứng dụng.')}
    }
    const timer=setTimeout(save,250)
    window.addEventListener('pagehide',save)
    return()=>{clearTimeout(timer);window.removeEventListener('pagehide',save);save()}
  },[key,value,dirty])
  const clear=():void=>{blocked.current=true;const identity=(latest.current.value as {requestKey?:unknown})?.requestKey;clearedRequest.current=typeof identity==='string'?identity:null;try{if(key)localStorage.removeItem(key)}catch{setError('Không xóa được bản nháp trên máy. Chứng từ đã lưu giữ cùng mã yêu cầu để tránh tạo lặp.')}setPending(null);setSavedAt(null);previous.current=''}
  useEffect(()=>{if(!dirty && !pending){blocked.current=false;if(key)localStorage.removeItem(key);previous.current='';setSavedAt(null)}},[dirty,pending,key])
  const discard=():void=>{clear();blocked.current=false;clearedRequest.current=null}
  const resume=async():Promise<void>=>{
    if(!pending || restoring)return
    setRestoring(true)
    try{await apply(pending.value);setPending(null);blocked.current=false;previous.current='';setError('')}
    catch{setError('Bản nháp chưa khôi phục được. Bạn có thể thử lại hoặc bỏ bản nháp.');blocked.current=true}
    finally{setRestoring(false)}
  }
  const waiting=key||!offline?'':dirty?'Chưa lưu nháp được vì mất kết nối. Đừng đóng trang này.':offline==='old'?'Bản nháp cũ vẫn còn. Có kết nối lại sẽ mở được.':''
  return {pending,savedAt,error:error||waiting,restoring,resume,discard,clear}
}
