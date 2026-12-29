import { useEffect, useState } from 'react'
const KEY='sale-display-v1'
export default function DisplayPreferences(): JSX.Element {
  const [value,setValue]=useState(()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}') as {large?:boolean;spacious?:boolean}}catch{return {large:false,spacious:false}}})
  useEffect(()=>{
    document.documentElement.dataset.largeText=String(!!value.large)
    document.documentElement.dataset.spacious=String(!!value.spacious)
    try{localStorage.setItem(KEY,JSON.stringify(value))}catch{/* Display choices still work for this session. */}
  },[value])
  return <div className="flex flex-wrap gap-2" aria-label="Hiển thị trên máy này">
    <button type="button" className="btn-ghost min-h-[44px]" aria-pressed={!!value.large} onClick={()=>setValue({...value,large:!value.large})}>Aa · {value.large?'Chữ thường':'Chữ lớn'}</button>
    <button type="button" className="btn-ghost min-h-[44px]" aria-pressed={!!value.spacious} onClick={()=>setValue({...value,spacious:!value.spacious})}>{value.spacious?'Bảng gọn':'Bảng thoáng'}</button>
  </div>
}
