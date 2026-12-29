import { useId } from 'react'
import { normalizePrescriptionInput, parsePrescription, RX_FIELDS } from '../../../shared/prescriptions'
import { normalizePowerInput } from '../../../shared/lensPower'

export type RxForm=Record<'sphOd'|'cylOd'|'axisOd'|'addOd'|'sphOs'|'cylOs'|'axisOs'|'addOs'|'pd'|'lensType'|'note',string>
const labels:Record<string,string>={sph:'Cầu (SPH)',cyl:'Loạn (CYL)',axis:'Trục (AX)',add:'ADD'}
export function rxError(value:RxForm):string {try{normalizePrescriptionInput(value);return ''}catch(error){return error instanceof Error?error.message:String(error)}}
export default function RxEditor({value,onChange}:{value:RxForm;onChange:(value:RxForm)=>void}):JSX.Element {
  const id=useId()
  let parsed:ReturnType<typeof parsePrescription>|null=null,parseError=''
  try{parsed=parsePrescription(value.note)}catch(error){parseError=error instanceof Error?error.message:String(error)}
  const fields=RX_FIELDS.filter(field=>parsed?.[field]!=null)
  const fieldError=(key:keyof RxForm):string=>{try{normalizePrescriptionInput({[key]:value[key]});return ''}catch(error){return error instanceof Error?error.message:String(error)}}
  const field=(prefix:'sph'|'cyl'|'axis'|'add',eye:'Od'|'Os'):JSX.Element=>{
    const key=(prefix+eye) as keyof RxForm, label=`${labels[prefix]} mắt ${eye==='Od'?'phải':'trái'}`,error=fieldError(key)
    let interpreted=''
    if(prefix!=='axis' && value[key])try{interpreted=normalizePowerInput(value[key])??''}catch{/* Shown inline. */}
    return <label className="min-w-0 space-y-1" key={key}><span className="block text-sm text-slate-300">{labels[prefix]}</span>
      <input className="input text-center" aria-label={label} aria-invalid={!!error} aria-describedby={`${id}-${key}`} value={value[key]}
        onChange={event=>onChange({...value,[key]:event.target.value})} onBlur={()=>{
          if(!error && interpreted && interpreted!==value[key].trim())onChange({...value,[key]:interpreted,note:[value.note,`[${label}: ${value[key]} → ${interpreted}]`].filter(Boolean).join('\n')})
        }} />
      <span id={`${id}-${key}`} className={`block text-sm ${error?'text-rose-300':'text-slate-400'}`}>{error || (interpreted && interpreted!==value[key] ? `Được hiểu là ${interpreted}`:'')}</span>
    </label>
  }
  return <div className="space-y-3" data-rx-editor>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(16rem,100%),1fr))] gap-3">{(['Od','Os'] as const).map(eye=><fieldset key={eye} className="min-w-0 rounded-xl border border-white/15 p-3"><legend className="px-1 text-sm font-semibold text-white">Mắt {eye==='Od'?'phải (P)':'trái (T)'}</legend>
      <div className="grid grid-cols-2 gap-2">{field('sph',eye)}{field('cyl',eye)}</div>
      <details open={!!(value[('axis'+eye) as keyof RxForm] || value[('add'+eye) as keyof RxForm])}><summary className="min-h-[44px] cursor-pointer py-3 text-sm text-brand-200">Thêm trục / ADD</summary><div className="grid grid-cols-2 gap-2">{field('axis',eye)}{field('add',eye)}</div></details>
    </fieldset>)}</div>
    <label className="block"><span className="label">Khoảng đồng tử (PD)</span><input aria-label="Khoảng đồng tử PD" aria-invalid={!!fieldError('pd')} className="input" placeholder="Ví dụ 62 hoặc 31/31" value={value.pd} onChange={e=>onChange({...value,pd:e.target.value})}/>{fieldError('pd')&&<span className="text-sm text-rose-300">{fieldError('pd')}</span>}</label>
    <details open={!!value.lensType}><summary className="min-h-[44px] cursor-pointer py-3 text-sm text-brand-200">Loại tròng / thông tin thêm</summary><input className="input" aria-label="Loại tròng trong đơn kính" value={value.lensType} onChange={e=>onChange({...value,lensType:e.target.value})}/></details>
    <label className="block"><span className="label">Nguyên văn / ghi chú độ kính</span><textarea className="input min-h-[70px]" maxLength={9000} aria-label="Nguyên văn độ kính" placeholder="Ví dụ P-125 T-250 PD62" value={value.note} onChange={e=>onChange({...value,note:e.target.value})}/></label>
    {parseError&&<p role="alert" className="text-sm text-rose-300">{parseError}</p>}
    {!!value.note && <div className="space-y-2 rounded-xl border border-white/10 p-3 text-sm text-slate-300">
      {!!fields.length && <p>Đọc được từ nguyên văn: {fields.map(key=>`${key.replace('Od',' P').replace('Os',' T')}: ${parsed![key]}`).join(' · ')}</p>}
      {parsed?.warnings.map(warning=><p key={warning} className="text-amber-200">{warning}</p>)}
      {fields.some(key=>!value[key])&&<button type="button" className="btn-ghost" onClick={()=>{const next={...value};for(const key of fields)if(!next[key])next[key]=parsed![key]??'';onChange(next)}}>Điền các ô trống từ nguyên văn</button>}
      <p>Giữ nguyên dấu và nguyên văn. Phần chưa xác định mắt hoặc thông số sẽ để bạn đối chiếu.</p>
    </div>}
  </div>
}
