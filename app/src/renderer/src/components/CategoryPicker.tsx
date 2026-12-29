import { useEffect, useId, useState } from 'react'
import { normalizeOpticalType, opticalKey } from '../../../shared/opticalTypes'

export default function CategoryPicker({ categories, value, onChange }: { categories: CategoryRow[]; value: string; onChange: (id: string) => void }): JSX.Element {
  const listId = useId()
  const [text,setText] = useState(''), [message,setMessage] = useState('')
  useEffect(() => { if (value) setText(categories.find(c => String(c.id)===value)?.name ?? '') },[value,categories])
  function commit(): void {
    const normalized = normalizeOpticalType(text)
    const matches = categories.filter(c => opticalKey(c.name)===opticalKey(normalized))
    if (matches.length===1) {
      onChange(String(matches[0].id));setText(matches[0].name)
      setMessage(text.trim()===matches[0].name ? '' : `Đã hiểu “${text.trim()}” là ${matches[0].name}`)
    } else { onChange('');setMessage(text.trim() ? 'Chưa xác định được loại kính. Hãy chọn một loại trong gợi ý.' : '') }
  }
  return <div>
    <input className="input" aria-label="Loại kính" list={listId} value={text} placeholder="Gõ loại kính hoặc chọn gợi ý"
      onChange={e => { setText(e.target.value);setMessage('');onChange('') }} onBlur={commit} onKeyDown={e => { if (e.key==='Enter') { e.preventDefault();commit() } }} />
    <datalist id={listId}>{categories.map(c => <option key={c.id} value={c.name} />)}</datalist>
    <p role="status" className="mt-1 text-sm text-slate-300">{message || 'Gõ không dấu cũng được, ví dụ gong nhua.'}</p>
  </div>
}
